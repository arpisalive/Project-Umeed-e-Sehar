// Run with:  node tests/run-tests.mjs   (no internet or real money needed)
import fs from "node:fs";
import vm from "node:vm";
import { authOk, validate, record, readAll, summarize } from "../netlify/functions/lib/core.mjs";

const mem = new Map();
const store = {
  get: async (k) => mem.get(k) ?? null,
  setJSON: async (k, v) => mem.set(k, v),
  list: async () => ({ blobs: [...mem.keys()].map((key) => ({ key })) }),
};
const sandbox = {}; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8"), sandbox);
const parse = (t) => sandbox.parseNayaPay(t, new Date("2026-10-01T10:00:00Z"));

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "PASS " : "FAIL ") + name); };
const total = async () => summarize(await readAll(store)).totalRaised;
const send = async (p) => { const v = validate(p); return v.ok ? record(store, v.tx) : v.reason; };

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
const s = summarize(await readAll(store));
check("second donation adds correctly (7500.5)", s.totalRaised === 7500.5);
check("public data has no transaction ids", JSON.stringify(s).indexOf("TX1") === -1 && s.recent.every((r) => Object.keys(r).join() === "amount,date"));
check("progress % for goal 99999 is 8%", Math.round((s.totalRaised / 99999) * 100) === 8);

// Parser, using the exact layout of a real NayaPay email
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
const subj = "You got Rs. 60 from Syed Ali Raza \ud83c\udf89";
const stubPlain = "View this email in your browser";
const html = "<html><style>.a{color:red}</style><body><table><tr><td>Amount Received</td><td>Rs.&nbsp;60</td></tr><tr><td>Transaction ID</td><td>31792304723967308469238064</td></tr></table></body></html>";
const viaHtml = parse(subj + " " + stubPlain + " " + sandbox.htmlToText(html));
check("parser: stub plain body + HTML table works", viaHtml.ok && viaHtml.tx.amount === 60 && viaHtml.tx.txId === "31792304723967308469238064");
check("parser: subject-only 'You got Rs. 60' has no id so is held, not counted", parse(subj + " hello").ok === false && parse(subj + " hello").reason === "no_transaction_id");
check("parser: outgoing subject + body still ignored", parse("You sent Rs. 10,000 to Syed Ali Raza Amount Sent Rs. 10,000 Transaction ID 6ad0c2472f0f1f120286aa48").ok === false);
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
check("opening id passes backend validation", validate({ txId: "opening-2026-10-19", amount: 22600, type: "credit", status: "success", receivedAt: "2026-10-19T00:00:00Z" }).ok);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
