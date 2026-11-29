# Umeed-e-Sehar — One-Page Stage Demo Runbook

**Live Stage URL:** `https://umeedeseharpakistan.netlify.app/live.html` *(or `/?stage=1`; add `&dark=1` for dark rooms)*  
**Expected latency:** ~5–20 seconds *after* NayaPay's email lands in Gmail (NayaPay's own email delivery time is outside our control — measure it during rehearsal!).

---

## 1. Timeline Before Going On Stage

### 20 Minutes Before Stage
1. Open [script.google.com](https://script.google.com) (logged into the NayaPay Gmail account) → open **Umeed-e-Sehar**.
2. Select **`preflight`** in the top toolbar and click **Run**.
3. Confirm **every single line reads `PASS`** and ends with `ALL CHECKS PASSED — READY.`
   - Check the **Daily runtime headroom** line has at least **35 min** left (out of 90 min).
4. Open **`https://umeedeseharpakistan.netlify.app/live.html`** on the projector laptop (press `F11` / macOS full-screen).
   - Confirm the top-right status dot is **green** (`Monitoring OK`) and the starting total matches your expected total.
   - Click **Dark view** if the auditorium is dark.

### 5 Minutes Before Stage
1. In Google Apps Script, select **`startDemoMode`** and click **Run**.
2. Confirm the log prints: `DEMO MODE ON for 35 minutes (auto-stops at ...)`.
   - Demo Mode polls Gmail every ~4.5 seconds and **automatically switches back** to normal mode after 35 minutes so your daily quota is protected even if you forget.
3. On the projector screen (`live.html`), wait ~30 seconds and confirm the top-right pill reads **green `Stage fast mode · checked Ns ago`**.

---

## 2. During the Stage Demo
1. Send a real NayaPay transfer (e.g., Rs. 10 or Rs. 50) from a separate phone/account to `03236620640` (or scan the QR code on screen).
2. Keep the projector tab **visible and active** (`live.html` only fast-polls while visible).
3. Within seconds of NayaPay's email arriving in Gmail:
   - The huge counter smoothly counts up to the new total.
   - A warm golden pulse highlights the numeral.
   - A quiet banner appears at the bottom: **`Rs. 50 just received. Thank you.`**

---

## 3. Immediately After the Demo
1. In Google Apps Script, select **`stopDemoMode`** and click **Run**.
2. Confirm the log reads: `DEMO MODE OFF. Normal 1-minute trigger (checkForDonations) is active.`
3. Close the projector tab (even if left open, `live.html` automatically slows to 30-second polling after 45 minutes).

---

## 4. What to Do If Something Fails On Stage

| Symptom | Likely Cause | Fast Fix (Under 30 Seconds) |
|---|---|---|
| Donation sent, nothing updates after 25s | Check Gmail on phone — did NayaPay's email arrive yet? | If email is delayed by NayaPay, wait 10–20s or use **Break-Glass** below. If email *is* in Gmail, click **Run → `checkForDonations`** once in Apps Script. |
| Status dot turns **amber (`Reconnecting…`)** | Venue Wi-Fi hiccup | Switch laptop to phone hotspot; `live.html` reconnects automatically on next poll. |
| `preflight()` fails **`Backend & secret match` (401)** | `INGEST_SECRET` mismatch | Never show secret on projector! Verify `INGEST_SECRET` in Netlify Project Env Vars matches Apps Script Script Properties, then redeploy Netlify. |
| NayaPay email completely down during talk | NayaPay outage | **Break-Glass:** Verify the money actually arrived in the NayaPay app, then in Apps Script run `recordDonationManually(AMOUNT, "stage-live-1")`. The projector updates within 3 seconds and the entry is honestly marked `manual` in records. |

---

## 5. 5-Donation Rehearsal Checklist (Measure Real Latency Before Event Day)

Run 5 small real NayaPay test donations (e.g., Rs. 10 each) with **`startDemoMode()`** active and run the local stopwatch helper:

```bash
node tests/measure-rehearsal.mjs
```

Record all 5 trials below (do not guess — measure real Wi-Fi + real NayaPay delivery!):

| Trial | Sent Time (`T0`) | Email in Gmail (`T1`) | Screen Updated (`T2`) | Email Delivery (`T1 - T0`) | Our Automation (`T2 - T1`) | Total End-to-End (`T2 - T0`) |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |
| 5 | | | | | | |

- **Median total latency:** `____ s`  
- **Worst-case total latency:** `____ s`  
- **After rehearsal:** Run **`stopDemoMode()`**!
