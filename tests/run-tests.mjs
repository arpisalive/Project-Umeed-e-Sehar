// Run with:  node tests/run-tests.mjs   (no internet or real money needed)
import fs from "node:fs";
import vm from "node:vm";
import {
  SUMMARY_KEY,
  HEALTH_KEY,
  authOk,
  authOkStrict,
  validate,
  validateHeartbeat,
  record,
  readAll,
  readSummary,
  rebuildSummary,
  recordHeartbeat,
  summarize,
  formatReconcileCsv,
  txSource,
} from "../netlify/functions/lib/core.mjs";
import {
  createIngestHandler,
  createTotalsHandler,
  createReconcileHandler,
} from "../netlify/functions/lib/handlers.mjs";

/**
 * Faithful in-memory Netlify Blobs simulator supporting onlyIfNew, onlyIfMatch, ETags,
 * getWithMetadata, and multi-page async-iterable list({ paginate: true }).
 */
function createMockStore({ pageSize = 2, onBeforeSummaryWrite = null } = {}) {
  const map = new Map();
  let etagSeq = 1;
  let listCalls = 0;
  let txGetCalls = 0;

  return {
    get stats() {
      return { listCalls, txGetCalls, size: map.size };
    },
    resetStats() {
      listCalls = 0;
      txGetCalls = 0;
    },
    async get(k) {
      if (k.startsWith("tx/")) txGetCalls++;
      const entry = map.get(k);
      return entry ? structuredClone(entry.value) : null;
    },
    async getWithMetadata(k) {
      if (k.startsWith("tx/")) txGetCalls++;
      const entry = map.get(k);
      return entry ? { data: structuredClone(entry.value), etag: entry.etag, metadata: {} } : null;
    },
    async setJSON(k, v, opts = {}) {
      if (k === SUMMARY_KEY && typeof onBeforeSummaryWrite === "function") {
        await onBeforeSummaryWrite(map);
      }
      const existing = map.get(k);
      if (opts && opts.onlyIfNew && existing) {
        return { modified: false, etag: existing.etag };
      }
      if (opts && opts.onlyIfMatch) {
        if (!existing || existing.etag !== opts.onlyIfMatch) {
          return { modified: false, etag: existing ? existing.etag : undefined };
        }
      }
      const etag = "e" + etagSeq++;
      map.set(k, { value: structuredClone(v), etag });
      return { modified: true, etag };
    },
    async delete(k) {
      map.delete(k);
    },
    list(opts = {}) {
      listCalls++;
      const prefix = opts.prefix || "";
      const all = [...map.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, entry]) => ({ key, etag: entry.etag }));
      if (opts.paginate) {
        return {
          async *[Symbol.asyncIterator]() {
            for (let i = 0; i < all.length; i += pageSize) {
              yield { blobs: all.slice(i, i + pageSize), directories: [] };
            }
          },
        };
      }
      return Promise.resolve({ blobs: all, directories: [] });
    },
  };
}

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8"), sandbox);
const parse = (t) => sandbox.parseNayaPay(t, new Date("2026-10-01T10:00:00Z"));

let pass = 0, fail = 0;
const check = (name, cond) => {
  cond ? pass++ : fail++;
  console.log((cond ? "PASS " : "FAIL ") + name);
};

// =========================================================================
// 1. BASELINE 36 TESTS (all original guarantees preserved)
// =========================================================================
const store = createMockStore();
const total = async () => (await readSummary(store)).totalRaised;
const send = async (p) => {
  const v = validate(p, Date.UTC(2026, 10, 30));
  return v.ok ? record(store, v.tx) : v.reason;
};

const good = { txId: "TX123456", amount: 5000, type: "credit", status: "success", receivedAt: "2026-10-01T10:00:00Z" };
check("credit increases total once", (await send(good)) === "recorded" && (await total()) === 5000);
check("same notification again does not double count", (await send(good)) === "duplicate" && (await total()) === 5000);
for (let i = 0; i < 5; i++) await send(good);
check("repeated checks stay safe", (await total()) === 5000);
check("outgoing ignored", (await send({ ...good, txId: "OUT0001", type: "debit" })) === "not_credit");
check("failed ignored", (await send({ ...good, txId: "FAIL001", status: "failed" })) === "not_success");
check("malformed ignored", (await send({ amount: "abc" })) !== "recorded" && (await send(null)) === "bad_body");
check("negative amount ignored", (await send({ ...good, txId: "NEG0001", amount: -5 })) === "bad_amount");
check("bad auth rejected", !authOk("wrong", "secret") && !authOk("", "secret") && !authOk("x", undefined) && authOk("secret", "secret"));
check("total unchanged after all bad input", (await total()) === 5000);
await send({ ...good, txId: "TX777777", amount: 2500.5 });
const s = await readSummary(store);
check("second donation adds correctly (7500.5)", s.totalRaised === 7500.5);
check("public data has no transaction ids", JSON.stringify(s).indexOf("TX1") === -1 && s.recent.every((r) => Object.keys(r).join() === "amount,date"));
check("progress % for goal 99999 is 8%", Math.round((s.totalRaised / 99999) * 100) === 8);

const real = "Cha-Ching! Syed Ali Raza JazzCash/Mobilink MFB-0640 18 Oct 2026, 11:25 AM Rs. 60 AMOUNT DETAILS Amount Received Rs. 60 Service Fee (Incl. Tax) Rs. 0 Total Amount Rs. 60 TRANSACTION DETAILS Transaction ID 31792304723967308469\n238064 ADDITIONAL INFORMATION Source Acc. Title Syed Ali Raza Channel Raast View your transactions";
const r = parse(real);
check("parser: real email accepted, amount 60", r.ok === true && r.tx.amount === 60);
check("parser: real email id is the full 26 digits", r.ok && r.tx.txId === "31792304723967308469238064");
check("parser: amount with commas (1,500)", parse(real.replace(/Amount Received Rs\. 60/, "Amount Received Rs. 1,500")).tx.amount === 1500);
check("parser: failed rejected", parse(real + " Transaction failed").ok === false);
check("parser: refund held for review", parse(real + " Refund").ok === false);
check("parser: no Amount Received (e.g. outgoing) rejected", parse(real.replace("Amount Received", "Amount Sent")).ok === false);
check("parser: no transaction id rejected", parse(real.replace(/Transaction ID [0-9\n]+/, "Transaction ID ")).ok === false);
check("parser: junk rejected", parse("Hello, newsletter!").ok === false);
const out = "You sent Rs. 10,000 to Syed Ali Raza AMOUNT DETAILS Amount Sent Rs. 10,000 Service Fee (Incl. Tax) Rs. 0 Total Amount Rs. 10,000 TRANSACTION DETAILS Transaction ID 6ad0c2472f0f1f120286aa48 ADDITIONAL INFORMATION Destination Acc. Title Syed Ali Raza Channel Raast";
check("parser: your real OUTGOING email is ignored", parse(out).ok === false);
const inHex = parse(real.replace(/Transaction ID [0-9\n]+/, "Transaction ID 6ad0c2472f0f1f120286aa48 "));
check("parser: incoming with letters+digits id is accepted in full", inHex.ok && inHex.tx.txId === "6ad0c2472f0f1f120286aa48");
const inPlain = parse(real.replace("31792304723967308469\n238064", "31792304723967308469238064"));
check("parser: unbroken 26-digit id accepted", inPlain.ok && inPlain.tx.txId === "31792304723967308469238064");
check("sender: real NayaPay accepted", sandbox.isNayaPaySender("NayaPay <service@nayapay.com>") && sandbox.isNayaPaySender("service@nayapay.com"));
check("sender: look-alikes rejected", !sandbox.isNayaPaySender("NayaPay <nayapay.fake@gmail.com>") && !sandbox.isNayaPaySender("x <service@nayapay.com.evil.io>") && !sandbox.isNayaPaySender(""));
const subj = "You got Rs. 60 from Sample Donor \ud83c\udf89";
const stubPlain = "View this email in your browser";
const html = "<html><style>.a{color:red}</style><body><table><tr><td>Amount Received</td><td>Rs.&nbsp;60</td></tr><tr><td>Transaction ID</td><td>31792304723967308469238064</td></tr></table></body></html>";
const viaHtml = parse(subj + " " + stubPlain + " " + sandbox.htmlToText(html));
check("parser: stub plain body + HTML table works", viaHtml.ok && viaHtml.tx.amount === 60 && viaHtml.tx.txId === "31792304723967308469238064");
check("parser: subject-only 'You got Rs. 60' has no id so is held, not counted", parse(subj + " hello").ok === false && parse(subj + " hello").reason === "no_transaction_id");
check("parser: outgoing subject + body still ignored", parse("You sent Rs. 10,000 to Sample Amount Sent Rs. 10,000 Transaction ID 6ad0c2472f0f1f120286aa48").ok === false);
check("parser: mismatching amounts held", parse("You got Rs. 60 from X Amount Received Rs. 600 Transaction ID 31792304723967308469238064").reason === "amount_mismatch");
const sub2 = "You got Rs. 600 from Sample Donor \ud83c\udf89";
const body2 = "Cha-Ching! Sample Donor easypaisa Bank-8190 08 Oct 2026, 11:22 AM Rs. 600 AMOUNT DETAILS Amount Received Rs. 600 Service Fee (Incl. Tax) Rs. 0 Total Amount Rs. 600 TRANSACTION DETAILS Transaction ID TMICFBPK081026057046844441 ADDITIONAL INFORMATION Source Bank easypaisa Bank Channel Raast";
const r2 = parse(sub2 + " " + body2);
check("parser: your real Rs. 600 email (letters+digits id) accepted", r2.ok && r2.tx.amount === 600 && r2.tx.txId === "TMICFBPK081026057046844441");
const r3 = parse(sub2 + " " + body2.replace("TMICFBPK081026057046844441", "TMICFBPK081026057046844 441"));
check("parser: same id split across a line still gives the full id", r3.ok && r3.tx.txId === "TMICFBPK081026057046844441");
const withOpen = summarize([{ id: "opening-2026-10-19", amount: 22600, receivedAt: "2026-10-19T00:00:00.000Z" }, { id: "TXA12345", amount: 60, receivedAt: "2026-10-18T06:25:00.000Z" }]);
check("opening amount counts in total (22,660)", withOpen.totalRaised === 22660);
check("opening amount is not listed as a recent donation", withOpen.recent.length === 1 && withOpen.recent[0].amount === 60);
check("opening info exposed for the honest note", withOpen.opening && withOpen.opening.amount === 22600 && withOpen.opening.date === "2026-10-19");
check("no opening entry gives null", summarize([]).opening === null);
check("opening id passes backend validation", validate({ txId: "opening-2026-10-19", amount: 22600, type: "credit", status: "success", receivedAt: "2026-10-19T00:00:00Z" }, Date.UTC(2026, 10, 30)).ok);

// =========================================================================
// 2. NEW SCALABILITY, CONCURRENCY, HARDENING, OBSERVABILITY & PARSER TESTS
// =========================================================================

// O(1) aggregate read verification (totals never lists or reads tx/* once meta/summary exists)
store.resetStats();
const fastSum = await readSummary(store);
check("totals O(1): zero list() and zero tx/* reads when aggregate exists", store.stats.listCalls === 0 && store.stats.txGetCalls === 0 && fastSum.totalRaised === 7500.5);

// Self-healing rebuild when meta/summary is missing (migration / recovery)
await store.delete(SUMMARY_KEY);
store.resetStats();
const healed = await readSummary(store);
check("totals self-heals missing meta/summary from tx/* (paginated)", healed.totalRaised === 7500.5 && store.stats.listCalls === 1);
store.resetStats();
await readSummary(store);
check("totals stays O(1) on subsequent reads after rebuild", store.stats.listCalls === 0 && store.stats.txGetCalls === 0);

// Concurrent writes & ETag contention retry test
let injectedConflict = false;
const raceStore = createMockStore({
  onBeforeSummaryWrite: async (map) => {
    if (!injectedConflict && map.has(SUMMARY_KEY)) {
      injectedConflict = true;
      // Simulate another concurrent writer bumping the ETag before our setJSON lands.
      const cur = map.get(SUMMARY_KEY);
      map.set(SUMMARY_KEY, { value: cur.value, etag: cur.etag + "-raced" });
    }
  },
});
await record(raceStore, { id: "RACE0001", amount: 1000, receivedAt: "2026-11-01T10:00:00.000Z" });
const rRace = await record(raceStore, { id: "RACE0002", amount: 250, receivedAt: "2026-11-01T10:01:00.000Z" });
check("ETag contention retries cleanly and preserves exact sum", injectedConflict && rRace === "recorded" && (await readSummary(raceStore)).totalRaised === 1250);

// Simultaneous duplicate burst (Promise.all with same txId)
const burstStore = createMockStore();
const burstResults = await Promise.all([
  record(burstStore, { id: "BURST9999", amount: 500, receivedAt: "2026-11-01T12:00:00.000Z" }),
  record(burstStore, { id: "BURST9999", amount: 500, receivedAt: "2026-11-01T12:00:00.000Z" }),
  record(burstStore, { id: "BURST9999", amount: 500, receivedAt: "2026-11-01T12:00:00.000Z" }),
]);
check(
  "concurrent duplicate burst records exactly once",
  burstResults.filter((x) => x === "recorded").length === 1 &&
    burstResults.filter((x) => x === "duplicate").length === 2 &&
    (await readSummary(burstStore)).totalRaised === 500
);

// Multi-page pagination (> pageSize)
const bigStore = createMockStore({ pageSize: 2 });
for (let i = 1; i <= 7; i++) {
  await record(bigStore, { id: `PAGE000${i}`, amount: 100 * i, receivedAt: `2026-11-0${i}T10:00:00.000Z` });
}
const allPaged = await readAll(bigStore);
const rebuilt = await rebuildSummary(bigStore);
check("readAll paginates across multiple pages (7 tx = Rs. 2,800)", allPaged.length === 7 && rebuilt.totalCents === 280000);

// Decimal floating-point accuracy (19.99 * 100 float quirk!)
const decCheck = validate({ txId: "DEC1999", amount: 19.99, type: "credit", status: "success", receivedAt: "2026-11-10T10:00:00Z" }, Date.UTC(2026, 10, 30));
const decBad = validate({ txId: "DEC19999", amount: 19.999, type: "credit", status: "success", receivedAt: "2026-11-10T10:00:00Z" }, Date.UTC(2026, 10, 30));
check("decimal paisa amount 19.99 accepted, 19.999 rejected", decCheck.ok && decCheck.tx.amount === 19.99 && !decBad.ok);

// Reject future dates, ancient dates, arrays, oversized amounts, short secrets
check("future date (>24h) rejected", validate({ ...good, receivedAt: "2099-01-01T00:00:00Z" }, Date.UTC(2026, 10, 30)).reason === "bad_date");
check("pre-2020 date rejected", validate({ ...good, receivedAt: "2018-01-01T00:00:00Z" }, Date.UTC(2026, 10, 30)).reason === "bad_date");
check("array body rejected", validate([], Date.UTC(2026, 10, 30)).reason === "bad_body");
check("huge amount >10M rejected", validate({ ...good, amount: 10000001 }, Date.UTC(2026, 10, 30)).reason === "bad_amount");
check("strict auth rejects short secrets (<16 chars)", !authOkStrict("short", "short") && authOkStrict("a1b2c3d4e5f6g7h8", "a1b2c3d4e5f6g7h8"));

// Manual break-glass prefix & reconcile CSV escaping
check("txSource classifies automatic, opening, manual", txSource("TX1") === "automatic" && txSource("opening-2026-11-29") === "opening" && txSource("manual-20261129-ref1") === "manual");
const csv = formatReconcileCsv([
  { id: "opening-2026-11-29", amount: 15000, receivedAt: "2026-11-29T00:00:00.000Z" },
  { id: "manual-20261129-stage1", amount: 500, receivedAt: "2026-11-29T10:00:00.000Z" },
  { id: "=DANGER", amount: 10, receivedAt: "2026-11-29T11:00:00.000Z" },
]);
check("reconcile CSV includes source column & neutralizes formula cells", csv.includes("opening-2026-11-29,15000,2026-11-29T00:00:00.000Z,opening") && csv.includes("manual-20261129-stage1,500,2026-11-29T10:00:00.000Z,manual") && csv.includes("'=DANGER,10,"));

// Heartbeat & public monitoring status
const hbStore = createMockStore();
const nowMs = Date.UTC(2026, 10, 29, 10, 0, 0);
const vh = validateHeartbeat({ ok: true, mode: "demo", checkedAt: "2026-11-29T09:59:30.000Z" }, nowMs);
await recordHeartbeat(hbStore, vh.heartbeat);
const sumFresh = await readSummary(hbStore, nowMs);
const sumStale = await readSummary(hbStore, nowMs + 5 * 60 * 1000);
check("monitoring status fresh in demo mode, stale after 3 min", sumFresh.monitoring && sumFresh.monitoring.ok === true && sumFresh.monitoring.mode === "demo" && sumStale.monitoring.ok === false);

// Error heartbeat never leaks raw lastError into public totals JSON
const vhErr = validateHeartbeat({ ok: false, mode: "normal", checkedAt: "2026-11-29T10:00:00.000Z", lastError: "SECRET_DIAG_MSG" }, nowMs);
await recordHeartbeat(hbStore, vhErr.heartbeat);
const sumErr = await readSummary(hbStore, nowMs);
check("monitoring error flips ok=false without leaking error details publicly", sumErr.monitoring.ok === false && !JSON.stringify(sumErr).includes("SECRET_DIAG_MSG"));

// =========================================================================
// 3. HTTP HANDLER TESTS (ingest, totals, reconcile)
// =========================================================================
const SECRET = "test-secret-0123456789abcdef";
const httpStore = createMockStore();
const ingestHandler = createIngestHandler(() => httpStore, () => SECRET);
const totalsHandler = createTotalsHandler(() => httpStore);
const reconcileHandler = createReconcileHandler(() => httpStore, () => SECRET);

const postIngest = (body, headers = {}) =>
  ingestHandler(
    new Request("https://umeedeseharpakistan.netlify.app/.netlify/functions/ingest", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ingest-secret": SECRET, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );

// Method, auth, content-type, body-size, bad JSON rejections
check("ingest rejects GET with 405", (await ingestHandler(new Request("https://x/.netlify/functions/ingest"))).status === 405);
check("ingest rejects wrong secret with 401", (await postIngest(good, { "x-ingest-secret": "wrong" })).status === 401);
check("ingest rejects non-JSON content-type with 415", (await postIngest(good, { "content-type": "text/plain" })).status === 415);
check("ingest rejects oversized body (>16KB) with 413", (await postIngest("x".repeat(20000))).status === 413);
check("ingest rejects invalid JSON with 400", (await postIngest("{not-json")).status === 400);

// Harmless authenticated ping (writes nothing)
const pingRes = await postIngest({ action: "ping" });
const pingJson = await pingRes.json();
check("ingest ping returns 200 pong and writes zero blobs", pingRes.status === 200 && pingJson.pong === true && httpStore.stats.size === 0);

// Authenticated heartbeat
const hbRes = await postIngest({ action: "heartbeat", ok: true, mode: "normal", checkedAt: new Date().toISOString() });
check("ingest heartbeat returns 200 and stores meta/health", hbRes.status === 200 && (await httpStore.get(HEALTH_KEY)) !== null);

// Authenticated donation ingest + dedupe
const liveTx = { txId: "STAGE20261129A", amount: 500, type: "credit", status: "success", receivedAt: new Date().toISOString() };
const ing1 = await postIngest(liveTx);
const ing2 = await postIngest(liveTx);
check("ingest records donation once and dedupes second call", (await ing1.json()).result === "recorded" && (await ing2.json()).result === "duplicate");

// Totals HTTP headers (normal vs stage caching, CORS, GET-only)
const totNormal = await totalsHandler(new Request("https://umeedeseharpakistan.netlify.app/.netlify/functions/totals"));
const totStage = await totalsHandler(new Request("https://umeedeseharpakistan.netlify.app/.netlify/functions/totals?stage=1"));
const totPost = await totalsHandler(new Request("https://umeedeseharpakistan.netlify.app/.netlify/functions/totals", { method: "POST" }));
const totOpt = await totalsHandler(new Request("https://umeedeseharpakistan.netlify.app/.netlify/functions/totals", { method: "OPTIONS" }));
const totData = await totStage.json();
check("totals GET normal has 15s CDN cache + CORS", totNormal.status === 200 && totNormal.headers.get("access-control-allow-origin") === "*" && totNormal.headers.get("netlify-cdn-cache-control").includes("max-age=15"));
check("totals GET stage=1 has no-cache browser + 2s CDN cache + exact total", totStage.status === 200 && totStage.headers.get("cache-control") === "no-cache" && totStage.headers.get("netlify-cdn-cache-control") === "public, max-age=2" && totData.totalRaised === 500);
check("totals rejects POST (405) and supports OPTIONS (204)", totPost.status === 405 && totOpt.status === 204);

// Reconcile HTTP auth (query & header), CSV, private health
const recUnauth = await reconcileHandler(new Request("https://x/.netlify/functions/reconcile"));
const recPost = await reconcileHandler(new Request("https://x/.netlify/functions/reconcile", { method: "POST" }));
const recQuery = await reconcileHandler(new Request("https://x/.netlify/functions/reconcile?key=" + SECRET));
const recHeader = await reconcileHandler(new Request("https://x/.netlify/functions/reconcile?format=health", { headers: { "x-ingest-secret": SECRET } }));
const recCsv = await recQuery.text();
const recHealth = await recHeader.json();
check("reconcile rejects unauth (401) and POST (405)", recUnauth.status === 401 && recPost.status === 405);
check("reconcile returns no-store CSV with transaction id", recQuery.status === 200 && recQuery.headers.get("cache-control") === "no-store" && recCsv.includes("STAGE20261129A,500,"));
check("reconcile ?format=health works via x-ingest-secret header", recHeader.status === 200 && recHealth.health && recHealth.health.mode === "normal");

// =========================================================================
// 4. HARDENED PARSER & APPS SCRIPT DEMO EXPIRY TESTS
// =========================================================================
// Real Nov 21 SadaPay -> NayaPay Raast email layout (redacted, 32-char wrapped Transaction ID)
const sadaPayWrapped =
  "You got Rs. 10,000 from Sample Donor \ud83c\udf89 Cha-Ching! Sample Donor SadaPay-0000 21 Nov 2026, 04:42 PM Rs. 10,000 " +
  "AMOUNT DETAILS Amount Received Rs. 10,000 Service Fee (Incl. Tax) Rs. 0 Total Amount Rs. 10,000 " +
  "TRANSACTION DETAILS Transaction ID SADAPKKA202611211395\n218949956029 " +
  "ADDITIONAL INFORMATION Source Acc. Title Sample Donor Source Bank SadaPay Channel Raast";
const rSada = parse(sadaPayWrapped);
check("parser: real Nov 21 SadaPay 32-char wrapped ID accepted in full", rSada.ok && rSada.tx.amount === 10000 && rSada.tx.txId === "SADAPKKA202611211395218949956029");

// Even longer 16-digit wrapped second line (beyond old 12-digit cap)
const longWrap = sadaPayWrapped.replace("218949956029", "2189499560291234");
const rLong = parse(longWrap);
check("parser: 36-char wrapped ID (16 digits on line 2) accepted without swallowing ADDITIONAL", rLong.ok && rLong.tx.txId === "SADAPKKA2026112113952189499560291234");

// Real 6-digit IBFT Transaction IDs (18 Dec Rs. 50,000 & 13 Dec Rs. 10,000 format!)
const ibft50k = "You got Rs. 50,000 from Sample Donor Amount Received Rs. 50,000 TRANSACTION DETAILS Transaction ID 482910 ADDITIONAL INFORMATION";
const rIbft1 = sandbox.parseNayaPay(ibft50k, new Date("2026-12-18T07:46:00Z"));
const rIbft2 = sandbox.parseNayaPay(ibft50k, new Date("2026-12-19T07:46:00Z"));
check(
  "parser: 6-digit IBFT Transaction ID accepted and date-qualified without cross-day collision",
  rIbft1.ok &&
    rIbft1.tx.amount === 50000 &&
    rIbft1.tx.txId === "20261218-482910" &&
    rIbft2.ok &&
    rIbft2.tx.txId === "20261219-482910" &&
    validate(rIbft1.tx, Date.UTC(2026, 11, 21)).ok
);

// Header-spoofing sender rejection
check("sender: rejects multi-address spoofing", !sandbox.isNayaPaySender("evil@attacker.com <service@nayapay.com>") && !sandbox.isNayaPaySender("service@nayapay.com, evil@attacker.com"));

// Demo mode auto-expiry logic
check("demo mode auto-expires cleanly when DEMO_UNTIL reached", sandbox.isDemoExpired_(1000, 1000) === true && sandbox.isDemoExpired_(2000, 1000) === false && sandbox.isDemoExpired_(0, 1000) === true);

// =========================================================================
// 5. STATIC SITE INTEGRITY, DEPENDENCY PINNING & SECRET HYGIENE CHECKS
// =========================================================================
const root = new URL("../", import.meta.url);
const pkg = JSON.parse(fs.readFileSync(new URL("package.json", root), "utf8"));
const depVals = Object.values(pkg.dependencies || {});
check("package.json pins exact dependency versions (no ^ or ~)", depVals.length > 0 && depVals.every((v) => /^\d+\.\d+\.\d+$/.test(v)));

const requiredFiles = [
  "index.html",
  "evidence.html",
  "live.html",
  "404.html",
  "robots.txt",
  "sitemap.xml",
  "style.css",
  "script.js",
  "live.js",
  "stage.js",
  "evidence.js",
  "MAINTAINING.md",
  "STAGE-RUNBOOK.md",
];
check("all required site & docs files exist", requiredFiles.every((f) => fs.existsSync(new URL(f, root))));

const htmlFiles = ["index.html", "evidence.html", "live.html", "404.html"];
let allPathsRelativeAndExist = true;
for (const hf of htmlFiles) {
  const htmlText = fs.readFileSync(new URL(hf, root), "utf8");
  const refs = [...htmlText.matchAll(/\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  for (const ref of refs) {
    if (/^(https?:|mailto:|#|tel:)/i.test(ref)) continue;
    if (ref.startsWith("/")) {
      allPathsRelativeAndExist = false;
      console.log(`  BAD ROOT PATH in ${hf}: ${ref}`);
      continue;
    }
    const clean = ref.split(/[?#]/)[0];
    if (clean && !fs.existsSync(new URL(clean, root))) {
      allPathsRelativeAndExist = false;
      console.log(`  MISSING LOCAL FILE in ${hf}: ${clean}`);
    }
  }
}
check("HTML uses relative paths (Finder-safe) and every local asset exists", allPathsRelativeAndExist);

const codeGsText = fs.readFileSync(new URL("apps-script/Code.gs", root), "utf8");
check("Code.gs contains no hardcoded INGEST_SECRET value", !/INGEST_SECRET\s*[:=]\s*["'][A-Za-z0-9_-]{16,}["']/.test(codeGsText));

const indexHtmlText = fs.readFileSync(new URL("index.html", root), "utf8");
check("index.html makes no false direct NayaPay verification claim", !/verified directly with NayaPay/i.test(indexHtmlText));

// Verify every evidence receipt image & document referenced in data/evidence.js exists on disk
const evCtx = { window: {} };
vm.createContext(evCtx);
vm.runInContext(fs.readFileSync(new URL("data/evidence.js", root), "utf8"), evCtx);
const evCols = (evCtx.window.evidenceData && evCtx.window.evidenceData.collections) || [];
let allEvidenceFilesExist = evCols.length >= 8;
for (const c of evCols) {
  for (const ph of c.photos || []) {
    if (!fs.existsSync(new URL(ph.src, root))) { allEvidenceFilesExist = false; console.log("  MISSING PHOTO:", ph.src); }
    if (ph.thumb && !fs.existsSync(new URL(ph.thumb, root))) { allEvidenceFilesExist = false; console.log("  MISSING THUMB:", ph.thumb); }
  }
  for (const doc of c.documents || []) {
    if (!fs.existsSync(new URL(doc.url, root))) { allEvidenceFilesExist = false; console.log("  MISSING DOC:", doc.url); }
  }
}
check("all 8 evidence reports and every receipt photo/thumb/document exist on disk", allEvidenceFilesExist);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
