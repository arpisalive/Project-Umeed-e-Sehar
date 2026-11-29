#!/usr/bin/env node
/**
 * Stage Demo Latency Rehearsal Helper (run: node tests/measure-rehearsal.mjs)
 *
 * Polls the live stage endpoint every 1 second and timestamps the exact moment
 * totalRaised increases after you press Enter when sending a real NayaPay test donation.
 * Prints a clean latency table (median and worst) with zero secrets needed.
 */
import readline from "node:readline";

const ENDPOINT = process.env.STAGE_TOTALS_URL || "https://umeedeseharpakistan.netlify.app/.netlify/functions/totals?stage=1";
const TRIALS = Number(process.argv[2]) || 5;

async function fetchTotal() {
  const res = await fetch(ENDPOINT, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.totalRaised;
}

function ask(rl, prompt) {
  return new Promise((resolve) => rl.question(prompt, resolve));
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

async function main() {
  console.log(`\nUmeed-e-Sehar Stage Rehearsal Stopwatch (${TRIALS} trials)`);
  console.log(`Endpoint: ${ENDPOINT}`);
  console.log("Make sure startDemoMode() is running in Google Apps Script first!\n");

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const results = [];

  for (let i = 1; i <= TRIALS; i++) {
    const baseline = await fetchTotal();
    console.log(`--- Trial ${i}/${TRIALS} (current live total: Rs. ${baseline}) ---`);
    await ask(rl, "Send your real NayaPay test donation and press ENTER the instant you tap Send... ");
    const tSend = Date.now();
    console.log(`Stopwatch started at ${new Date(tSend).toLocaleTimeString()} — watching live site...`);

    let updatedTotal = baseline;
    let tSeen = null;
    while (Date.now() - tSend < 120000) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const cur = await fetchTotal();
        if (cur > baseline) {
          updatedTotal = cur;
          tSeen = Date.now();
          break;
        }
      } catch {
        // transient error, keep watching
      }
    }

    if (tSeen) {
      const sec = Math.round(((tSeen - tSend) / 1000) * 10) / 10;
      const delta = Math.round((updatedTotal - baseline) * 100) / 100;
      results.push({ trial: i, delta, sec });
      console.log(`UPDATED! +Rs. ${delta} (new total Rs. ${updatedTotal}) in ${sec}s.\n`);
    } else {
      console.log("TIMEOUT (>120s). Check Gmail and Apps Script Executions before next trial.\n");
    }
  }

  rl.close();

  if (results.length) {
    const times = results.map((r) => r.sec);
    console.log("\n=== REHEARSAL SUMMARY ===");
    for (const r of results) {
      console.log(`Trial ${r.trial}: +Rs. ${r.delta} -> ${r.sec}s`);
    }
    console.log(`Median latency: ${median(times).toFixed(1)}s`);
    console.log(`Worst latency:  ${Math.max(...times).toFixed(1)}s`);
    console.log("Remember to run stopDemoMode() in Apps Script when finished!\n");
  }
}

main().catch((err) => {
  console.error("Rehearsal error:", err.message);
  process.exit(1);
});
