/**
 * Umeed-e-Sehar: reads NayaPay notification emails in Gmail and reports
 * successful incoming payments to the website. Runs free inside Google.
 */
var CONFIG = {
  INGEST_URL: "https://umeedeseharpakistan.netlify.app/.netlify/functions/ingest",
  // Which emails to look at. Change after you see a real NayaPay email (check the sender).
  GMAIL_QUERY: "from:service@nayapay.com newer_than:2d",
};

/* ------------------------------------------------------------------
   PARSER. Returns {ok:true, tx:{...}} or {ok:false, reason}.
   STRICT ON PURPOSE: if anything is unclear it refuses, so a wrong
   email can never change your total.
   NOTE: patterns below are a first guess. They must be checked against
   a real (redacted) NayaPay email before you go live.
   ------------------------------------------------------------------ */
function parseNayaPay(text, receivedAt) {
  var t = String(text || "").replace(/\s+/g, " ");
  // Never count anything that mentions a failure, refund or reversal.
  if (/(failed|declined|unsuccessful|refund|reversal|reversed|cancelled)/i.test(t))
    return { ok: false, reason: "failed_or_reversal_needs_review" };
  // An incoming credit has the subject "You got Rs. X from ..." and/or an "Amount Received" row.
  var NUM = "([0-9][0-9,]*(?:\\.[0-9]{1,2})?)";
  var a = t.match(new RegExp("Amount Received\\s*(?:Rs\\.?|PKR)\\s*" + NUM, "i"));
  var sj = t.match(new RegExp("^\\s*You got (?:Rs\\.?|PKR)\\s*" + NUM + "\\s+from\\b", "i"));
  if (!a && !sj) return { ok: false, reason: "not_an_incoming_credit" };
  var amount = parseFloat((a || sj)[1].replace(/,/g, ""));
  if (a && sj && parseFloat(sj[1].replace(/,/g, "")) !== amount) return { ok: false, reason: "amount_mismatch" };
  // Transaction ID: a long code of digits (incoming) or letters+digits (other types).
  var id = t.match(/Transaction ID\s*:?\s*([A-Za-z0-9]{10,64})(?: ([0-9]{3,12})(?![A-Za-z0-9]))?/i);
  if (!id || !/[0-9]{4,}/.test(id[1])) return { ok: false, reason: "no_transaction_id" };
  var txId = id[1] + (id[1].length >= 15 && id[2] ? id[2] : "");
  return { ok: true, tx: { txId: txId, amount: amount, type: "credit", status: "success", receivedAt: receivedAt.toISOString() } };
}

/* Gmail's plain-text version can be a stub, so also read the HTML version as text. */
function htmlToText(html) {
  return String(html || "")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
    .replace(/&[a-z0-9#]+;/gi, " ");
}
function emailText(m) {
  return m.getSubject() + " " + m.getPlainBody() + " " + htmlToText(m.getBody());
}

/* Only trust mail that really comes from NayaPay's address (not look-alikes). */
function isNayaPaySender(from) {
  return /(^|<)\s*service@nayapay\.com\s*>?\s*$/i.test(String(from || "").trim());
}

/* ---------------- run once: creates your secret ---------------- */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("INGEST_SECRET");
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
    props.setProperty("INGEST_SECRET", secret);
  }
  console.log("YOUR SECRET (copy into Netlify as INGEST_SECRET): " + secret);
}

/* ---------------- the main job ---------------- */
function checkForDonations() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var secret = props.getProperty("INGEST_SECRET");
    if (!secret) throw new Error("Run setup first.");
    var done = JSON.parse(props.getProperty("DONE_IDS") || "[]");
    var threads = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 50);
    threads.forEach(function (th) {
      th.getMessages().forEach(function (m) {
        var mid = m.getId();
        if (done.indexOf(mid) !== -1) return;
        if (!isNayaPaySender(m.getFrom())) { console.log("Skipped (sender not NayaPay): " + m.getFrom()); done.push(mid); return; }
        var p = parseNayaPay(emailText(m), m.getDate());
        if (!p.ok) {
          if (p.reason === "no_transaction_id" || p.reason === "amount_mismatch") { console.log("NEEDS ATTENTION (" + p.reason + "): " + m.getSubject()); return; }
          console.log("Skipped (" + p.reason + "): " + m.getSubject()); done.push(mid); return;
        }
        var res;
        try {
          res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
            method: "post", contentType: "application/json",
            headers: { "x-ingest-secret": secret },
            payload: JSON.stringify(p.tx), muteHttpExceptions: true,
          });
        } catch (e) { console.log("Network error, will retry: " + e); return; }
        var code = res.getResponseCode();
        if (code === 200) { console.log("Sent: " + res.getContentText()); done.push(mid); }
        else if (code >= 500 || code === 401) console.log("Will retry (" + code + "): " + res.getContentText());
        else { console.log("Rejected (" + code + "): " + res.getContentText()); done.push(mid); }
      });
    });
    props.setProperty("DONE_IDS", JSON.stringify(done.slice(-400)));
  } finally { lock.releaseLock(); }
}

/* Run once after updating this script: lets earlier skipped emails be read again. Safe: the website never counts a transaction twice. */
function resetProcessed() {
  PropertiesService.getScriptProperties().deleteProperty("DONE_IDS");
  console.log("Reset done. Now run checkForDonations.");
}

/* Shows what Gmail gives the script for the newest NayaPay email (for troubleshooting). */
function inspectLatest() {
  var th = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 1)[0];
  if (!th) { console.log("No NayaPay email found in the last 2 days."); return; }
  var ms = th.getMessages(), m = ms[ms.length - 1];
  console.log("FROM: " + m.getFrom());
  console.log("SUBJECT: " + m.getSubject());
  console.log("PLAIN: " + m.getPlainBody().replace(/\s+/g, " ").slice(0, 400));
  console.log("HTMLTEXT: " + htmlToText(m.getBody()).replace(/\s+/g, " ").slice(0, 400));
  console.log("RESULT: " + JSON.stringify(parseNayaPay(emailText(m), m.getDate())));
}

/* ONE-TIME: records the total donated BEFORE automatic tracking began.
   1) Type the amount below  2) Run once.  Running it again is harmless (it says "duplicate"). */
function addOpeningBalance() {
  var AMOUNT = 0;            // <-- type your number here, e.g. 22600 (no commas)
  var DATE = "2026-10-19";   // the day automatic tracking began
  if (!(AMOUNT > 0)) { console.log("Type the amount on the AMOUNT line first (it is 0 now)."); return; }
  var secret = PropertiesService.getScriptProperties().getProperty("INGEST_SECRET");
  var res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
    method: "post", contentType: "application/json", headers: { "x-ingest-secret": secret }, muteHttpExceptions: true,
    payload: JSON.stringify({ txId: "opening-" + DATE, amount: AMOUNT, type: "credit", status: "success", receivedAt: DATE + "T00:00:00Z" }),
  });
  console.log(res.getResponseCode() + " " + res.getContentText());
}

function createTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("checkForDonations").timeBased().everyMinutes(1).create();
}

/* ---------------- test with a pasted email (sends nothing) ---------------- */
function testParseSample() {
  var sample = "PASTE A REDACTED COPY OF A REAL NAYAPAY EMAIL HERE";
  console.log(JSON.stringify(parseNayaPay(sample, new Date())));
}

/* ---------------- SAFE TEST: reads your newest matching email, sends NOTHING ---------------- */
function testLatestEmail() {
  var threads = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 1);
  if (!threads.length) { console.log("No emails found for: " + CONFIG.GMAIL_QUERY); return; }
  var msgs = threads[0].getMessages(), m = msgs[msgs.length - 1];
  console.log("Subject: " + m.getSubject());
  console.log("Result: " + JSON.stringify(parseNayaPay(m.getSubject() + " " + m.getPlainBody(), m.getDate())));
}
