// Pure HTTP handler factories (no @netlify/blobs import so offline tests run with zero dependencies).
import {
  MAX_BODY_BYTES,
  HEALTH_KEY,
  authOkStrict,
  validate,
  validateHeartbeat,
  record,
  recordHeartbeat,
  readAll,
  readSummary,
  rebuildSummary,
  formatReconcileCsv,
} from "./core.mjs";

const json = (obj, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });

const CORS_GET_ONLY = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "Content-Type",
};

export function createIngestHandler(getStoreFn, getSecretFn = () => process.env.INGEST_SECRET) {
  return async (req) => {
    if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

    const secret = getSecretFn();
    if (!authOkStrict(req.headers.get("x-ingest-secret"), secret)) {
      return json({ error: "unauthorized" }, 401);
    }

    const ct = (req.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("application/json")) {
      return json({ error: "unsupported_media_type" }, 415);
    }

    const clHeader = req.headers.get("content-length");
    if (clHeader && Number(clHeader) > MAX_BODY_BYTES) {
      return json({ error: "payload_too_large" }, 413);
    }

    let raw;
    try {
      raw = await req.text();
    } catch {
      return json({ error: "bad_body" }, 400);
    }
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
      return json({ error: "payload_too_large" }, 413);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "bad_json" }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "bad_body" }, 400);
    }

    try {
      // Harmless authenticated health check used by Apps Script preflight() (writes nothing).
      if (body.action === "ping") {
        return json({ ok: true, pong: true, time: new Date().toISOString() });
      }

      const store = getStoreFn();

      // Private monitoring heartbeat reported by Apps Script.
      if (body.action === "heartbeat") {
        const vh = validateHeartbeat(body);
        if (!vh.ok) return json({ error: vh.reason }, 400);
        const saved = await recordHeartbeat(store, vh.heartbeat);
        return json({
          ok: true,
          heartbeat: { ok: saved.ok, mode: saved.mode, lastCheckedAt: saved.lastCheckedAt },
        });
      }

      // Admin-only aggregate rebuild from per-transaction records.
      if (body.action === "rebuild") {
        const agg = await rebuildSummary(store, { persistEmpty: true });
        return json({
          ok: true,
          rebuilt: true,
          txCount: agg.txCount,
          totalRaised: agg.totalCents / 100,
        });
      }

      const v = validate(body);
      if (!v.ok) return json({ error: v.reason }, 400);

      const result = await record(store, v.tx);
      return json({ result });
    } catch (err) {
      console.error("ingest_error:", err && err.name ? err.name : "unknown");
      return json({ error: "internal_error" }, 500);
    }
  };
}

export function createTotalsHandler(getStoreFn) {
  return async (req) => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_GET_ONLY });
    }
    if (req.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405, CORS_GET_ONLY);
    }

    const url = new URL(req.url);
    const isStage = url.searchParams.get("stage") === "1";

    try {
      const data = await readSummary(getStoreFn());
      const headers = {
        ...CORS_GET_ONLY,
        "content-type": "application/json; charset=utf-8",
        "x-content-type-options": "nosniff",
        "netlify-vary": "query=stage",
      };

      if (isStage) {
        // Stage screen: browser never serves stale cache, Netlify Edge shares a 2s cache across 100+ phones.
        headers["cache-control"] = "no-cache";
        headers["netlify-cdn-cache-control"] = "public, max-age=2";
      } else {
        // Normal website: calm 15s cache keeps function invocations tiny even under traffic spikes.
        headers["cache-control"] = "public, max-age=15";
        headers["netlify-cdn-cache-control"] = "public, max-age=15, stale-while-revalidate=30";
      }

      return new Response(JSON.stringify(data), { status: 200, headers });
    } catch (err) {
      console.error("totals_error:", err && err.name ? err.name : "unknown");
      return json({ error: "unavailable" }, 500, CORS_GET_ONLY);
    }
  };
}

export function createReconcileHandler(getStoreFn, getSecretFn = () => process.env.INGEST_SECRET) {
  return async (req) => {
    if (req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

    const url = new URL(req.url);
    const provided = req.headers.get("x-ingest-secret") || url.searchParams.get("key");
    if (!authOkStrict(provided, getSecretFn())) {
      return json({ error: "unauthorized" }, 401);
    }

    try {
      const store = getStoreFn();

      if (url.searchParams.get("format") === "health") {
        const health = await store.get(HEALTH_KEY, { type: "json", consistency: "strong" });
        return json({ health: health || null, serverTime: new Date().toISOString() });
      }

      const txs = await readAll(store);
      const csv = formatReconcileCsv(txs);
      return new Response(csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": 'inline; filename="umeed-e-sehar-reconcile.csv"',
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    } catch (err) {
      console.error("reconcile_error:", err && err.name ? err.name : "unknown");
      return json({ error: "unavailable" }, 500);
    }
  };
}
