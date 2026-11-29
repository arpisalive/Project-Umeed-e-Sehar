// Shared backend logic (pure + store-injected, no network calls so every path is tested offline).
import { timingSafeEqual } from "node:crypto";

export const SUMMARY_KEY = "meta/summary";
export const HEALTH_KEY = "meta/health";
export const MAX_BODY_BYTES = 16 * 1024;
export const MAX_AMOUNT = 10_000_000;
export const RECENT_LIMIT = 8;

const MIN_SECRET_LEN = 16;
const EARLIEST_MS = Date.UTC(2020, 0, 1);
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

/**
 * Constant-time secret check. Rejects missing or dangerously short secrets.
 */
export function authOk(provided, secret) {
  if (!secret || !provided) return false;
  const s = String(secret);
  const p = String(provided);
  if (s.length < 1 || p.length < 1) return false;
  const a = Buffer.from(p, "utf8");
  const b = Buffer.from(s, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Stricter secret check for live production endpoints (enforces minimum secret length).
 */
export function authOkStrict(provided, secret) {
  if (!secret || String(secret).length < MIN_SECRET_LEN) return false;
  return authOk(provided, secret);
}

/**
 * Accepts only a clean, successful, incoming credit. Anything else is rejected.
 */
export function validate(p, nowMs = Date.now()) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, reason: "bad_body" };
  if (p.type !== "credit") return { ok: false, reason: "not_credit" };
  if (p.status !== "success") return { ok: false, reason: "not_success" };

  const id = typeof p.txId === "string" ? p.txId.trim() : "";
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return { ok: false, reason: "bad_txid" };

  if (typeof p.amount !== "number" && typeof p.amount !== "string") {
    return { ok: false, reason: "bad_amount" };
  }
  const amount = typeof p.amount === "number" ? p.amount : Number(String(p.amount).trim());
  const cents = Math.round(amount * 100);
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > MAX_AMOUNT ||
    Math.abs(amount * 100 - cents) > 1e-6
  ) {
    return { ok: false, reason: "bad_amount" };
  }

  if (typeof p.receivedAt !== "string" || !p.receivedAt.trim()) {
    return { ok: false, reason: "bad_date" };
  }
  const when = new Date(p.receivedAt);
  const ts = when.getTime();
  if (!Number.isFinite(ts) || ts < EARLIEST_MS || ts > nowMs + MAX_FUTURE_SKEW_MS) {
    return { ok: false, reason: "bad_date" };
  }

  return {
    ok: true,
    tx: {
      id,
      amount: cents / 100,
      receivedAt: when.toISOString(),
    },
  };
}

/**
 * Validates a private Apps Script heartbeat payload (no personal info or secrets allowed).
 */
export function validateHeartbeat(p, nowMs = Date.now()) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, reason: "bad_body" };
  const mode = p.mode === "demo" ? "demo" : "normal";
  const checkedAt = p.checkedAt ? new Date(p.checkedAt) : new Date(nowMs);
  if (!Number.isFinite(checkedAt.getTime())) return { ok: false, reason: "bad_date" };
  const ok = p.ok !== false;
  const rawErr = p.lastError ? String(p.lastError).replace(/[\r\n]+/g, " ").trim().slice(0, 120) : null;
  const nowIso = new Date(nowMs).toISOString();
  return {
    ok: true,
    heartbeat: {
      ok,
      mode,
      lastCheckedAt: checkedAt.toISOString(),
      lastOkAt: ok ? checkedAt.toISOString() : null,
      lastError: ok ? null : rawErr || "check_failed",
      updatedAt: nowIso,
    },
  };
}

export function txSource(id) {
  const s = String(id || "");
  if (s.startsWith("opening-")) return "opening";
  if (s.startsWith("manual-")) return "manual";
  return "automatic";
}

export function emptyAggregate() {
  return {
    version: 1,
    totalCents: 0,
    txCount: 0,
    lastUpdated: null,
    recent: [],
    opening: null,
  };
}

function isValidAggregate(agg) {
  return (
    agg &&
    typeof agg === "object" &&
    agg.version === 1 &&
    Number.isInteger(agg.totalCents) &&
    agg.totalCents >= 0 &&
    Number.isInteger(agg.txCount) &&
    agg.txCount >= 0 &&
    Array.isArray(agg.recent)
  );
}

/**
 * Pure reducer: merges one newly-committed transaction into an aggregate summary object.
 */
export function applyTxToAggregate(agg, tx) {
  const base = isValidAggregate(agg) ? agg : emptyAggregate();
  const cents = Math.round(tx.amount * 100);
  const isOpen = tx.id.startsWith("opening-");
  const lastUpdated =
    !base.lastUpdated || tx.receivedAt.localeCompare(base.lastUpdated) > 0
      ? tx.receivedAt
      : base.lastUpdated;

  let recent = base.recent.slice();
  if (!isOpen) {
    recent.push({ amount: cents / 100, receivedAt: tx.receivedAt });
    recent.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
    recent = recent.slice(0, RECENT_LIMIT);
  }

  let opening = base.opening ? { ...base.opening } : null;
  if (isOpen) {
    const d = tx.receivedAt.slice(0, 10);
    if (!opening) {
      opening = { totalCents: cents, date: d };
    } else {
      opening.totalCents += cents;
      if (d < opening.date) opening.date = d;
    }
  }

  return {
    version: 1,
    totalCents: base.totalCents + cents,
    txCount: base.txCount + 1,
    lastUpdated,
    recent,
    opening,
  };
}

/**
 * Computes an aggregate directly from a full list of transactions (used for rebuilds & tests).
 */
export function buildAggregate(txs) {
  let agg = emptyAggregate();
  for (const tx of txs) {
    if (tx && typeof tx.id === "string" && Number.isFinite(Number(tx.amount)) && typeof tx.receivedAt === "string") {
      agg = applyTxToAggregate(agg, tx);
    }
  }
  return agg;
}

/**
 * Projects internal aggregate + optional health blob into strictly public JSON:
 * amounts, dates, and non-sensitive monitoring status only. Never includes ids, names, or errors.
 */
export function toPublicSummary(agg, health = null, nowMs = Date.now()) {
  const a = isValidAggregate(agg) ? agg : emptyAggregate();
  const out = {
    totalRaised: a.totalCents / 100,
    lastUpdated: a.lastUpdated,
    recent: a.recent.slice(0, RECENT_LIMIT).map((x) => ({
      amount: x.amount,
      date: x.receivedAt.slice(0, 10),
    })),
    opening: a.opening
      ? { amount: a.opening.totalCents / 100, date: a.opening.date }
      : null,
  };
  if (health && typeof health === "object" && typeof health.lastCheckedAt === "string") {
    const checkedMs = new Date(health.lastCheckedAt).getTime();
    const ageSec = Number.isFinite(checkedMs) ? Math.max(0, Math.round((nowMs - checkedMs) / 1000)) : Infinity;
    const staleLimitSec = health.mode === "demo" ? 180 : 900;
    out.monitoring = {
      ok: Boolean(health.ok) && ageSec <= staleLimitSec,
      lastCheckedAt: health.lastCheckedAt,
      mode: health.mode === "demo" ? "demo" : "normal",
    };
  }
  return out;
}

/**
 * Backwards-compatible public summary directly from a transaction array.
 */
export function summarize(txs) {
  return toPublicSummary(buildAggregate(txs));
}

/**
 * Lists and reads all per-transaction blobs, handling Netlify Blobs pagination (> 1,000 keys).
 */
export async function readAll(store) {
  const keys = [];
  if (typeof store.list === "function") {
    const maybeIter = store.list({ prefix: "tx/", paginate: true });
    if (maybeIter && typeof maybeIter[Symbol.asyncIterator] === "function") {
      for await (const page of maybeIter) {
        for (const b of page.blobs || []) {
          if (b && b.key && b.key.startsWith("tx/")) keys.push(b.key);
        }
      }
    } else {
      const page = await maybeIter;
      for (const b of (page && page.blobs) || []) {
        if (b && b.key && b.key.startsWith("tx/")) keys.push(b.key);
      }
    }
  }

  // Batch reads to avoid opening hundreds of sockets at once when transaction history grows.
  const all = [];
  const BATCH = 25;
  for (let i = 0; i < keys.length; i += BATCH) {
    const slice = keys.slice(i, i + BATCH);
    const items = await Promise.all(
      slice.map((k) => store.get(k, { type: "json", consistency: "strong" }))
    );
    for (const item of items) {
      if (item) all.push(item);
    }
  }
  return all;
}

async function readMetaWithEtag(store, key) {
  if (typeof store.getWithMetadata === "function") {
    return await store.getWithMetadata(key, { type: "json", consistency: "strong" });
  }
  const data = await store.get(key, { type: "json", consistency: "strong" });
  return data ? { data, etag: undefined, metadata: {} } : null;
}

/**
 * Rebuilds meta/summary from ground-truth tx/* records using conditional writes to stay race-free.
 */
export async function rebuildSummary(store, { persistEmpty = false } = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const prev = await readMetaWithEtag(store, SUMMARY_KEY);
    const txs = await readAll(store);
    const agg = buildAggregate(txs);

    if (txs.length === 0 && !prev && !persistEmpty) {
      return agg;
    }

    const opts = prev && prev.etag ? { onlyIfMatch: prev.etag } : { onlyIfNew: true };
    const wr = await store.setJSON(SUMMARY_KEY, agg, opts);
    if (!wr || wr.modified !== false) {
      return agg;
    }
  }
  // Final authoritative rebuild after extreme contention.
  const agg = buildAggregate(await readAll(store));
  await store.setJSON(SUMMARY_KEY, agg);
  return agg;
}

/**
 * Atomically records a transaction once (deduped via onlyIfNew) and updates meta/summary via ETag.
 */
export async function record(store, tx) {
  const key = "tx/" + tx.id;
  let writeRes;
  if (typeof store.getWithMetadata === "function") {
    // Store supports conditional writes (Netlify Blobs v8+/v11+ and compliant mocks).
    writeRes = await store.setJSON(key, tx, { onlyIfNew: true });
    if (writeRes && writeRes.modified === false) return "duplicate";
  } else {
    // Fallback for minimal mock stores without conditional write support.
    if (await store.get(key, { type: "json", consistency: "strong" })) return "duplicate";
    writeRes = await store.setJSON(key, tx, { onlyIfNew: true });
    if (writeRes && writeRes.modified === false) return "duplicate";
  }

  // Update aggregate summary using ETag optimistic locking with bounded retries.
  for (let attempt = 0; attempt < 6; attempt++) {
    const cur = await readMetaWithEtag(store, SUMMARY_KEY);
    if (!cur || !isValidAggregate(cur.data)) {
      await rebuildSummary(store, { persistEmpty: true });
      return "recorded";
    }
    const next = applyTxToAggregate(cur.data, tx);
    const opts = cur.etag ? { onlyIfMatch: cur.etag } : undefined;
    const res = await store.setJSON(SUMMARY_KEY, next, opts);
    if (!res || res.modified !== false) {
      return "recorded";
    }
  }

  // Under heavy concurrent contention, rebuild authoritatively from tx/* records.
  await rebuildSummary(store, { persistEmpty: true });
  return "recorded";
}

/**
 * O(1) read path for totals.mjs. Rebuilds aggregate once if missing.
 */
export async function readSummary(store, nowMs = Date.now()) {
  const [sumRes, health] = await Promise.all([
    readMetaWithEtag(store, SUMMARY_KEY),
    store.get(HEALTH_KEY, { type: "json", consistency: "strong" }).catch(() => null),
  ]);

  let agg;
  if (sumRes && isValidAggregate(sumRes.data)) {
    agg = sumRes.data;
  } else {
    agg = await rebuildSummary(store, { persistEmpty: false });
  }
  return toPublicSummary(agg, health, nowMs);
}

/**
 * Stores lightweight monitoring heartbeat while preserving the previous lastOkAt on errors.
 */
export async function recordHeartbeat(store, hb) {
  let lastOkAt = hb.lastOkAt;
  if (!lastOkAt) {
    const prev = await store.get(HEALTH_KEY, { type: "json", consistency: "strong" }).catch(() => null);
    if (prev && typeof prev.lastOkAt === "string") lastOkAt = prev.lastOkAt;
  }
  const saved = { ...hb, lastOkAt };
  await store.setJSON(HEALTH_KEY, saved);
  return saved;
}

/**
 * Defensively formats a CSV cell (prevents spreadsheet formula injection & escapes quotes/commas).
 */
export function csvCell(value) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function formatReconcileCsv(txs) {
  const sorted = [...txs].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  const lines = ["transaction_id,amount,received_at,source"];
  for (const t of sorted) {
    lines.push(
      [csvCell(t.id), csvCell(t.amount), csvCell(t.receivedAt), csvCell(txSource(t.id))].join(",")
    );
  }
  return lines.join("\n");
}
