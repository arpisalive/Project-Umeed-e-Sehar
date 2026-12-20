/**
 * Umeed-e-Sehar: reads NayaPay notification emails in Gmail and reports
 * successful incoming payments to the website. Runs free inside Google.
 *
 * SECURITY: Never paste INGEST_SECRET into this file. It lives only in
 * Project Settings -> Script Properties (created by setup()).
 */
var CONFIG = {
  INGEST_URL: "https://umeedeseharpakistan.netlify.app/.netlify/functions/ingest",
  TOTALS_URL: "https://umeedeseharpakistan.netlify.app/.netlify/functions/totals?stage=1",
  GMAIL_QUERY: "from:service@nayapay.com newer_than:1d",
  GMAIL_QUERY_DEMO: "from:service@nayapay.com newer_than:1h",
  DEMO_DEFAULT_MINUTES: 35,
  DEMO_MAX_MINUTES: 45,
  DEMO_LOOP_MS: 48000,
  DEMO_POLL_MS: 4500,
  HEARTBEAT_NORMAL_MS: 600000, // 10 minutes in normal mode (~144/day)
  HEARTBEAT_DEMO_MS: 60000,    // 1 minute in stage demo mode
  DAILY_QUOTA_MINUTES: 90,     // Consumer Gmail Apps Script daily trigger limit
};

var STOP_WORDS_AFTER_TXID = /^(?:ADDITIONAL|INFORMATION|SOURCE|DESTINATION|CHANNEL|VIEW|YOUR|TRANSACTIONS|AMOUNT|SERVICE|TOTAL|RAAST|IBAN|BANK|ACC|TITLE|DATE|TIME|DO|NOT|REPLY|NAYAPAY|FEE|TAX)$/i;

/* ------------------------------------------------------------------
   PARSER. Returns {ok:true, tx:{...}} or {ok:false, reason}.
   STRICT ON PURPOSE: if anything is unclear it refuses, so a wrong
   email can never change your total.
   ------------------------------------------------------------------ */
function parseNayaPay(text, receivedAt) {
  var t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t) return { ok: false, reason: "empty" };

  // Never count anything that mentions a failure, refund, or reversal.
  if (/(failed|declined|unsuccessful|refund|reversal|reversed|cancelled|canceled)/i.test(t)) {
    return { ok: false, reason: "failed_or_reversal_needs_review" };
  }

  // Explicitly reject outgoing transfer emails.
  if (/\bAmount Sent\b/i.test(t) || /^\s*You sent\s+(?:Rs\.?|PKR)\b/i.test(t)) {
    return { ok: false, reason: "outgoing_transfer" };
  }

  // An incoming credit has subject "You got Rs. X from ..." and/or an "Amount Received" row.
  var NUM = "([0-9][0-9,]*(?:\\.[0-9]{1,2})?)";
  var a = t.match(new RegExp("Amount Received\\s*(?:Rs\\.?|PKR)\\s*" + NUM, "i"));
  var sj = t.match(new RegExp("^\\s*You got (?:Rs\\.?|PKR)\\s*" + NUM + "\\s+from\\b", "i"));
  if (!a && !sj) return { ok: false, reason: "not_an_incoming_credit" };

  var amount = parseFloat((a || sj)[1].replace(/,/g, ""));
  if (!isFinite(amount) || amount <= 0) return { ok: false, reason: "bad_amount" };
  if (a && sj && Math.abs(parseFloat(sj[1].replace(/,/g, "")) - amount) > 1e-6) {
    return { ok: false, reason: "amount_mismatch" };
  }

  // Transaction ID: 6-64 chars — covers 6-digit IBFT/1Link STANs, 21-26 digit Raast IDs,
  // and 32+ char wrapped alphanumeric bank IDs (e.g. SADAPKKA... across two visual lines).
  var id = t.match(/Transaction ID\s*:?\s*([A-Za-z0-9_-]{6,64})(?:\s+([A-Za-z0-9]{2,32}))?/i);
  if (!id) return { ok: false, reason: "no_transaction_id" };

  var part1 = id[1];
  var part2 = id[2] || "";
  var txId = part1;
  if (
    part2 &&
    part1.length >= 12 &&
    !STOP_WORDS_AFTER_TXID.test(part2) &&
    /[0-9]/.test(part2) &&
    part1.length + part2.length <= 64
  ) {
    txId = part1 + part2;
  }

  if (txId.length < 6 || txId.length > 64 || !/[0-9]{4,}/.test(txId)) {
    return { ok: false, reason: "no_transaction_id" };
  }

  var when = receivedAt && typeof receivedAt.getTime === "function" && !isNaN(receivedAt.getTime()) ? receivedAt : new Date();
  // Qualify short 6-9 char IBFT IDs with the UTC date (YYYYMMDD-<id>) so recycled STANs across days never collide.
  if (txId.length < 10) {
    var ymd = when.toISOString().slice(0, 10).replace(/-/g, "");
    txId = ymd + "-" + txId;
  }

  return {
    ok: true,
    tx: {
      txId: txId,
      amount: Math.round(amount * 100) / 100,
      type: "credit",
      status: "success",
      receivedAt: when.toISOString(),
    },
  };
}

/* Gmail's plain-text version can be a stub, so also read the HTML version as text. */
function htmlToText(html) {
  return String(html || "")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&[a-z0-9#]+;/gi, " ");
}

function emailText(m) {
  return m.getSubject() + " " + m.getPlainBody() + " " + htmlToText(m.getBody());
}

/* Only trust mail that really comes from NayaPay's exact address (rejects look-alikes & header tricks). */
function isNayaPaySender(from) {
  var s = String(from || "").trim();
  var ats = s.match(/@/g);
  if (!ats || ats.length !== 1) return false;
  return /(^|<)\s*service@nayapay\.com\s*>?\s*$/i.test(s);
}

/* ---------------- daily runtime tracker (quota awareness) ---------------- */
function trackRuntime_(props, elapsedMs) {
  var day = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
  var prevDay = props.getProperty("RUNTIME_DAY");
  var prevSec = prevDay === day ? Number(props.getProperty("RUNTIME_SEC") || 0) : 0;
  var nextSec = prevSec + Math.max(0.2, elapsedMs / 1000);
  props.setProperty("RUNTIME_DAY", day);
  props.setProperty("RUNTIME_SEC", String(Math.round(nextSec * 10) / 10));
}

function getTodayRuntimeMinutes_(props) {
  var day = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
  if (props.getProperty("RUNTIME_DAY") !== day) return 0;
  return Math.round((Number(props.getProperty("RUNTIME_SEC") || 0) / 60) * 10) / 10;
}

/* ---------------- lightweight private heartbeat ---------------- */
function maybeSendHeartbeat_(props, secret, mode, ok, lastError, force) {
  var now = Date.now();
  var minGap = mode === "demo" ? CONFIG.HEARTBEAT_DEMO_MS : CONFIG.HEARTBEAT_NORMAL_MS;
  var lastSent = Number(props.getProperty("LAST_HEARTBEAT_MS") || 0);
  if (!force && ok && now - lastSent < minGap) return;
  try {
    var res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
      method: "post",
      contentType: "application/json",
      headers: { "x-ingest-secret": secret },
      payload: JSON.stringify({
        action: "heartbeat",
        ok: ok,
        mode: mode,
        checkedAt: new Date(now).toISOString(),
        lastError: ok ? null : String(lastError || "check_failed").slice(0, 120),
      }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() === 200) {
      props.setProperty("LAST_HEARTBEAT_MS", String(now));
    }
  } catch (e) {
    console.log("Heartbeat send skipped (will retry): " + (e && e.message ? e.message : e));
  }
}

/* ---------------- core inbox scan (shared by normal & demo modes) ---------------- */
function scanInboxOnce_(props, secret, query) {
  var done = JSON.parse(props.getProperty("DONE_IDS") || "[]");
  var doneMap = {};
  for (var i = 0; i < done.length; i++) doneMap[done[i]] = true;

  var threads = GmailApp.search(query, 0, 50);
  if (!threads.length) return 0;
  // Batch-fetch all messages in 1 Gmail API call instead of N separate calls (prevents daily quota exhaustion!)
  var messageGroups = GmailApp.getMessagesForThreads(threads);
  var newCount = 0;
  var changedDone = false;

  messageGroups.forEach(function (msgs) {
    msgs.forEach(function (m) {
      var mid = m.getId();
      if (doneMap[mid]) return;

      if (!isNayaPaySender(m.getFrom())) {
        console.log("Skipped (untrusted sender)");
        done.push(mid);
        doneMap[mid] = true;
        changedDone = true;
        return;
      }

      var p = parseNayaPay(emailText(m), m.getDate());
      if (!p.ok) {
        if (p.reason === "no_transaction_id" || p.reason === "amount_mismatch") {
          console.log("NEEDS ATTENTION (" + p.reason + ") on message dated " + m.getDate().toISOString());
          return;
        }
        console.log("Skipped (" + p.reason + ")");
        done.push(mid);
        doneMap[mid] = true;
        changedDone = true;
        return;
      }

      var res;
      try {
        res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
          method: "post",
          contentType: "application/json",
          headers: { "x-ingest-secret": secret },
          payload: JSON.stringify(p.tx),
          muteHttpExceptions: true,
        });
      } catch (e) {
        console.log("Network error, will retry next cycle.");
        return;
      }

      var code = res.getResponseCode();
      if (code === 200) {
        console.log("Recorded Rs. " + p.tx.amount + " -> " + res.getContentText());
        done.push(mid);
        doneMap[mid] = true;
        changedDone = true;
        newCount++;
      } else if (code >= 500 || code === 401 || code === 429) {
        console.log("Temporary error (" + code + "), will retry.");
      } else {
        console.log("Rejected (" + code + "): " + res.getContentText());
        done.push(mid);
        doneMap[mid] = true;
        changedDone = true;
      }
    });
  });

  if (changedDone) {
    props.setProperty("DONE_IDS", JSON.stringify(done.slice(-500)));
  }
  return newCount;
}

/* ---------------- run once: creates INGEST_SECRET if missing ---------------- */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("INGEST_SECRET");
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
    props.setProperty("INGEST_SECRET", secret);
    console.log("Created new INGEST_SECRET in Project Settings -> Script Properties.");
    console.log("Open Project Settings (gear icon) -> Script Properties to copy it into Netlify as INGEST_SECRET.");
  } else {
    console.log("INGEST_SECRET already exists in Project Settings -> Script Properties (not printed here for safety).");
  }
}

/* ---------------- normal 1-minute job ---------------- */
function checkForDonations() {
  var t0 = Date.now();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  var props = PropertiesService.getScriptProperties();
  try {
    var secret = props.getProperty("INGEST_SECRET");
    if (!secret) throw new Error("Run setup() first.");
    scanInboxOnce_(props, secret, CONFIG.GMAIL_QUERY);
    maybeSendHeartbeat_(props, secret, "normal", true, null, false);
  } catch (err) {
    var secret2 = props.getProperty("INGEST_SECRET");
    if (secret2) maybeSendHeartbeat_(props, secret2, "normal", false, err && err.message ? err.message : "error", true);
    throw err;
  } finally {
    trackRuntime_(props, Date.now() - t0);
    lock.releaseLock();
  }
}

/* ---------------- STAGE DEMO MODE (auto-expiring fast polling) ---------------- */
function isDemoExpired_(demoUntilMs, nowMs) {
  return !demoUntilMs || nowMs >= demoUntilMs;
}

/**
 * Turns on Stage Demo Mode: polls Gmail every ~4.5 seconds for ~48 seconds per minute.
 * Auto-expires back to normal mode after `minutes` (default 35, max 45) to protect daily quota.
 */
function startDemoMode(minutes) {
  var mins = Math.max(5, Math.min(CONFIG.DEMO_MAX_MINUTES, Number(minutes) || CONFIG.DEMO_DEFAULT_MINUTES));
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("INGEST_SECRET")) throw new Error("Run setup() first.");
  var until = Date.now() + mins * 60000;
  props.setProperty("DEMO_UNTIL", String(until));

  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("demoPollLoop").timeBased().everyMinutes(1).create();

  maybeSendHeartbeat_(props, props.getProperty("INGEST_SECRET"), "demo", true, null, true);
  console.log("DEMO MODE ON for " + mins + " minutes (auto-stops at " + new Date(until).toISOString() + ").");
  console.log("Run stopDemoMode() anytime after your demo to switch back immediately.");
}

/**
 * Immediately restores normal 1-minute monitoring.
 */
function stopDemoMode() {
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty("DEMO_UNTIL");
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("checkForDonations").timeBased().everyMinutes(1).create();
  var secret = props.getProperty("INGEST_SECRET");
  if (secret) maybeSendHeartbeat_(props, secret, "normal", true, null, true);
  console.log("DEMO MODE OFF. Normal 1-minute trigger (checkForDonations) is active.");
}

/**
 * Trigger handler while in Stage Demo Mode. Never overlaps (protected by LockService).
 */
function demoPollLoop() {
  var t0 = Date.now();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  var props = PropertiesService.getScriptProperties();
  try {
    var until = Number(props.getProperty("DEMO_UNTIL") || 0);
    if (isDemoExpired_(until, Date.now())) {
      stopDemoMode();
      console.log("Demo mode auto-expired; normal monitoring restored.");
      return;
    }

    var secret = props.getProperty("INGEST_SECRET");
    if (!secret) throw new Error("Run setup() first.");

    while (Date.now() - t0 < CONFIG.DEMO_LOOP_MS) {
      if (isDemoExpired_(until, Date.now())) break;
      scanInboxOnce_(props, secret, CONFIG.GMAIL_QUERY_DEMO);
      var remaining = CONFIG.DEMO_LOOP_MS - (Date.now() - t0);
      if (remaining <= CONFIG.DEMO_POLL_MS) break;
      Utilities.sleep(CONFIG.DEMO_POLL_MS);
    }

    maybeSendHeartbeat_(props, secret, "demo", true, null, false);
  } catch (err) {
    var secret2 = props.getProperty("INGEST_SECRET");
    if (secret2) maybeSendHeartbeat_(props, secret2, "demo", false, err && err.message ? err.message : "demo_error", true);
    throw err;
  } finally {
    trackRuntime_(props, Date.now() - t0);
    lock.releaseLock();
  }
}

/* ---------------- PRE-STAGE CHECKLIST (prints PASS/FAIL in plain English) ---------------- */
function preflight() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty("INGEST_SECRET");
  var allPass = true;
  function row(ok, label, detail) {
    if (!ok) allPass = false;
    console.log((ok ? "PASS | " : "FAIL | ") + label + " — " + detail);
  }

  // 1. Secret present (never printed)
  row(Boolean(secret && secret.length >= 16), "Apps Script secret", secret ? "Present (" + secret.length + " chars, hidden)" : "Missing — run setup()");

  // 2. Backend reachable & secret matches Netlify (harmless ping, writes nothing)
  if (secret) {
    try {
      var res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
        method: "post",
        contentType: "application/json",
        headers: { "x-ingest-secret": secret },
        payload: JSON.stringify({ action: "ping" }),
        muteHttpExceptions: true,
      });
      var code = res.getResponseCode();
      row(code === 200, "Backend & secret match", code === 200 ? "Accepted (200 pong, nothing written)" : "HTTP " + code + " — check INGEST_SECRET on Netlify");
    } catch (e) {
      row(false, "Backend & secret match", "Network error reaching Netlify");
    }
  } else {
    row(false, "Backend & secret match", "Skipped (no secret)");
  }

  // 3. Public totals endpoint
  try {
    var tres = UrlFetchApp.fetch(CONFIG.TOTALS_URL, { muteHttpExceptions: true });
    var tcode = tres.getResponseCode();
    var tdata = tcode === 200 ? JSON.parse(tres.getContentText()) : null;
    row(tcode === 200 && tdata && typeof tdata.totalRaised === "number", "Public totals endpoint", tdata ? "OK — live total is Rs. " + tdata.totalRaised : "HTTP " + tcode);
  } catch (e) {
    row(false, "Public totals endpoint", "Could not read totals endpoint");
  }

  // 4. Gmail search permission & query
  try {
    var threads = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 5);
    row(true, "Gmail search", "OK (" + threads.length + " NayaPay thread(s) in last 2 days)");
  } catch (e) {
    row(false, "Gmail search", "Permission or Gmail error");
  }

  // 5. Exactly one valid trigger
  var triggers = ScriptApp.getProjectTriggers();
  var handlerNames = triggers.map(function (t) { return t.getHandlerFunction(); });
  var triggerOk = triggers.length === 1 && (handlerNames[0] === "checkForDonations" || handlerNames[0] === "demoPollLoop");
  var demoUntil = Number(props.getProperty("DEMO_UNTIL") || 0);
  var demoLeft = demoUntil > Date.now() ? Math.ceil((demoUntil - Date.now()) / 60000) : 0;
  row(
    triggerOk,
    "Automatic trigger",
    triggerOk
      ? "Exactly 1 trigger (" + handlerNames[0] + (demoLeft ? ", demo expires in ~" + demoLeft + " min" : "") + ")"
      : "Found " + triggers.length + " trigger(s): [" + handlerNames.join(", ") + "] — run createTrigger() or startDemoMode()"
  );

  // 6. Daily runtime quota headroom
  var usedMin = getTodayRuntimeMinutes_(props);
  var headroom = Math.max(0, Math.round((CONFIG.DAILY_QUOTA_MINUTES - usedMin) * 10) / 10);
  row(headroom >= 35, "Daily runtime headroom", "~" + usedMin + " min used today, ~" + headroom + " min remaining of 90 min");

  // 7. Sender allow-list & parser self-check
  var senderOk =
    isNayaPaySender("NayaPay <service@nayapay.com>") &&
    !isNayaPaySender("NayaPay <fake@gmail.com>") &&
    !isNayaPaySender("evil@x.com <service@nayapay.com>");
  var sampleIn = parseNayaPay("You got Rs. 500 from Test Amount Received Rs. 500 Transaction ID SADAPKKA202611211395 218949956029 ADDITIONAL INFORMATION", new Date("2026-12-18T07:46:00Z"));
  var sampleIbft = parseNayaPay("You got Rs. 50,000 from Test Amount Received Rs. 50,000 TRANSACTION DETAILS Transaction ID 123456 ADDITIONAL INFORMATION", new Date("2026-12-18T07:46:00Z"));
  var sampleOut = parseNayaPay("You sent Rs. 500 to Test Amount Sent Rs. 500 Transaction ID 6ad0c2472f0f1f120286aa48", new Date("2026-12-18T07:46:00Z"));
  var parserOk =
    sampleIn.ok &&
    sampleIn.tx.amount === 500 &&
    sampleIn.tx.txId === "SADAPKKA202611211395218949956029" &&
    sampleIbft.ok &&
    sampleIbft.tx.amount === 50000 &&
    sampleIbft.tx.txId === "20261218-123456" &&
    !sampleOut.ok;
  row(senderOk && parserOk, "Sender filter & parser", senderOk && parserOk ? "Passed all internal safety checks" : "Internal check failed");

  console.log(allPass ? "\nRESULT: ALL CHECKS PASSED — READY." : "\nRESULT: ACTION NEEDED — FIX THE FAIL ITEM(S) ABOVE.");
  return allPass;
}

/* ---------------- BREAK-GLASS MANUAL ENTRY (only if email delivery fails) ---------------- */
/**
 * Records a genuine donation manually when NayaPay's email fails to arrive.
 * Uses a clearly marked "manual-" ID prefix so reconcile CSV labels it honestly.
 * Example: recordDonationManually(500, "stage-backup-1")
 */
function recordDonationManually(amount, reference, dateIso) {
  var amt = Number(amount);
  if (!isFinite(amt) || amt <= 0 || amt > 10000000) {
    throw new Error("Enter a valid positive rupee amount (e.g. 500).");
  }
  var cleanRef = String(reference || "").trim().replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36);
  if (!cleanRef) {
    throw new Error("Enter a short reference (e.g. 'stage-backup-1' or receipt code) so duplicates are prevented.");
  }
  var secret = PropertiesService.getScriptProperties().getProperty("INGEST_SECRET");
  if (!secret) throw new Error("Run setup() first.");
  var when = dateIso ? new Date(dateIso) : new Date();
  if (isNaN(when.getTime())) throw new Error("Invalid dateIso.");
  var stamp = Utilities.formatDate(when, "UTC", "yyyyMMdd");
  var txId = "manual-" + stamp + "-" + cleanRef;
  var res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "x-ingest-secret": secret },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      txId: txId,
      amount: Math.round(amt * 100) / 100,
      type: "credit",
      status: "success",
      receivedAt: when.toISOString(),
    }),
  });
  console.log("Manual entry (" + txId + "): HTTP " + res.getResponseCode() + " " + res.getContentText());
}

/* ---------------- SAFE REDACTED AUDIT OF GMAIL DONATIONS (READ-ONLY) ---------------- */
/* Inspects NayaPay emails since 2026/11/20 and searches for any 50,000 email without
   printing donor names, phone numbers, or secrets. Sends NOTHING to the website. */
function auditMissingDonations() {
  var props = PropertiesService.getScriptProperties();
  var done = JSON.parse(props.getProperty("DONE_IDS") || "[]");
  var doneMap = {};
  for (var i = 0; i < done.length; i++) doneMap[done[i]] = true;

  var npThreads = GmailApp.search("from:service@nayapay.com after:2026/11/20", 0, 100);
  var groups = npThreads.length ? GmailApp.getMessagesForThreads(npThreads) : [];
  console.log("=== NAYAPAY EMAILS AFTER 2026/11/20 (" + npThreads.length + " threads) ===");
  var parsedSum = 0;
  var parsedCount = 0;
  groups.forEach(function (msgs) {
    msgs.forEach(function (m) {
      var fromOk = isNayaPaySender(m.getFrom());
      var subj = String(m.getSubject() || "");
      var redactedSubj = subj.replace(/\b(from|to)\s+.+$/i, "$1 <REDACTED>");
      var p = parseNayaPay(emailText(m), m.getDate());
      var isDone = Boolean(doneMap[m.getId()]);
      if (p.ok) {
        parsedSum += p.tx.amount;
        parsedCount++;
        console.log("OK   | " + m.getDate().toISOString().slice(0, 16) + " | Rs. " + p.tx.amount + " | idLen=" + p.tx.txId.length + " | done=" + isDone + " | " + redactedSubj);
      } else if (!/outgoing_transfer/i.test(p.reason)) {
        console.log("SKIP | " + m.getDate().toISOString().slice(0, 16) + " | fromOk=" + fromOk + " | reason=" + p.reason + " | done=" + isDone + " | " + redactedSubj);
      }
    });
  });
  console.log("TOTAL PARSED INCOMING NAYAPAY AFTER 2026/11/20: " + parsedCount + " donations = Rs. " + parsedSum);

  var bigThreads = GmailApp.search("in:anywhere (50,000 OR 50000) after:2026/12/10", 0, 20);
  var bigGroups = bigThreads.length ? GmailApp.getMessagesForThreads(bigThreads) : [];
  console.log("\n=== SEARCH FOR 50,000 / 50000 AFTER 2026/12/10 (" + bigThreads.length + " threads) ===");
  bigGroups.forEach(function (msgs) {
    msgs.forEach(function (m) {
      var senderDomain = String(m.getFrom() || "").replace(/^.*@/, "@").replace(/>.*$/, "");
      var redactedSubj = String(m.getSubject() || "").replace(/\b(from|to)\s+.+$/i, "$1 <REDACTED>").slice(0, 80);
      var p = parseNayaPay(emailText(m), m.getDate());
      console.log("HIT  | " + m.getDate().toISOString().slice(0, 16) + " | " + senderDomain + " | parse=" + (p.ok ? ("OK Rs." + p.tx.amount) : p.reason) + " | " + redactedSubj);
    });
  });
}

/* ---------------- ONE-TIME OPENING BALANCE ---------------- */
/* Records the total genuine donations received BEFORE automatic tracking began.
   1) Set AMOUNT and DATE below  2) Run once. Running it again is harmless ("duplicate"). */
function addOpeningBalance() {
  var AMOUNT = 17311.91;     // Rs. 30,311.91 total raised minus the 2 real 21 Nov emails (Rs. 13,000)
  var DATE = "2026-11-20";   // cutoff before the 21 Nov 2026 automated donations
  if (!(AMOUNT > 0)) {
    console.log("Type the confirmed amount on the AMOUNT line first (it is 0 now).");
    return;
  }
  var secret = PropertiesService.getScriptProperties().getProperty("INGEST_SECRET");
  if (!secret) throw new Error("Run setup() first.");
  var res = UrlFetchApp.fetch(CONFIG.INGEST_URL, {
    method: "post",
    contentType: "application/json",
    headers: { "x-ingest-secret": secret },
    muteHttpExceptions: true,
    payload: JSON.stringify({
      txId: "opening-" + DATE,
      amount: Math.round(AMOUNT * 100) / 100,
      type: "credit",
      status: "success",
      receivedAt: DATE + "T00:00:00Z",
    }),
  });
  console.log("Opening balance: HTTP " + res.getResponseCode() + " " + res.getContentText());
}

/* ---------------- ONE-TIME RECENT BACKFILL (strictly after cutoff date) ---------------- */
/* Scans NayaPay emails strictly AFTER `afterDate` (YYYY/MM/DD, default "2026/11/20",
   so it captures 21 Nov 2026 onward without overlapping the opening balance).
   Safe to run more than once (backend dedupes by transaction id). */
function backfillSince(afterDate) {
  var cut = typeof afterDate === "string" && /^\d{4}\/\d{2}\/\d{2}$/.test(afterDate) ? afterDate : "2026/11/20";
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error("Busy — try again in a few seconds.");
  var props = PropertiesService.getScriptProperties();
  try {
    var secret = props.getProperty("INGEST_SECRET");
    if (!secret) throw new Error("Run setup() first.");
    var query = "from:service@nayapay.com after:" + cut;
    var added = scanInboxOnce_(props, secret, query);
    maybeSendHeartbeat_(props, secret, "normal", true, null, true);
    console.log("Backfill (" + query + ") finished. Recorded " + added + " incoming donation email(s).");
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- TRIGGERS & SAFE DIAGNOSTICS ---------------- */
function createTrigger() {
  var props = PropertiesService.getScriptProperties();
  props.deleteProperty("DEMO_UNTIL");
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("checkForDonations").timeBased().everyMinutes(1).create();
  console.log("Installed 1-minute normal trigger for checkForDonations.");
}

function resetProcessed() {
  PropertiesService.getScriptProperties().deleteProperty("DONE_IDS");
  console.log("Reset done. Safe: the website never counts a transaction twice.");
}

/* Redacted inspection of the newest NayaPay email (does not send or print donor names). */
function inspectLatest() {
  var th = GmailApp.search(CONFIG.GMAIL_QUERY, 0, 1)[0];
  if (!th) { console.log("No NayaPay email found in the last 2 days."); return; }
  var ms = th.getMessages(), m = ms[ms.length - 1];
  console.log("SENDER OK: " + isNayaPaySender(m.getFrom()));
  console.log("DATE: " + m.getDate().toISOString());
  console.log("RESULT: " + JSON.stringify(parseNayaPay(emailText(m), m.getDate())));
}

function testParseSample() {
  var sample = "PASTE A REDACTED COPY OF A REAL NAYAPAY EMAIL HERE";
  console.log(JSON.stringify(parseNayaPay(sample, new Date())));
}

function testLatestEmail() {
  inspectLatest();
}
