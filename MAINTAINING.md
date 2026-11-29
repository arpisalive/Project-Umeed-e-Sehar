# Maintaining Umeed-e-Sehar (Plain-English Guide)

Everything in this project runs on **100% free tiers** (GitHub, Netlify, Gmail, Google Apps Script). This short guide explains every routine task without jargon.

---

## 1. Change the Fundraising Goal, Team, or Contact Details
1. Open **`data/project.js`**.
2. Edit only the value inside quotes (or plain number with no commas for `fundraisingGoal`).
   - Leave any text as `""` to hide it.
   - Do not delete commas at the ends of lines.
3. Commit and push to GitHub (`main` branch). Netlify will run the offline tests automatically and publish in ~15 seconds.

> **Tip:** Batch multiple edits into one push so you only spend **1 deploy** (15 credits on Netlify's credit plan).

---

## 2. Add a New Field Report (Evidence Page)
1. **Resize photos first** to ~1600 px wide (free: [squoosh.app](https://squoosh.app) or Mac Preview → *Tools → Adjust Size*).
2. **Privacy check before saving:**
   - Never include children's names or identity documents.
   - Redact any donor name, phone number, cardholder name, or card digits on store receipts.
3. Put photos in `assets/evidence/<short-name>/` and redacted receipts in `assets/receipts/`.
4. Open **`data/evidence.js`**, copy one report block inside `collections: [ ... ]`, and update `slug`, `title`, `date` (`YYYY-MM-DD`), `summary`, `amount`, `details`, `photos`, and `documents`.
5. Preview by double-clicking `index.html` and `evidence.html` in Finder, then push to GitHub.

---

## 3. Check That Automation Is Healthy (Weekly 2-Minute Check)
1. Open [script.google.com](https://script.google.com) under the Gmail account that receives NayaPay emails and open the **Umeed-e-Sehar** project.
2. Click **Executions** (left sidebar): confirm recent `checkForDonations` runs say **Completed** (green).
3. Click **Triggers** (clock icon): confirm there is **exactly 1 trigger** (`checkForDonations`, every minute) and **Failure notifications** is set to **Notify me immediately** (or hourly).
4. Optional quick check: run **`preflight()`** from the editor toolbar — every line should say **`PASS`**.

---

## 4. Open Your Private Reconcile CSV (Compare Against NayaPay)
1. Never share your `INGEST_SECRET` link with anyone.
2. Open in a private browser window:
   `https://umeedeseharpakistan.netlify.app/.netlify/functions/reconcile?key=YOUR_INGEST_SECRET`
3. Your browser downloads/displays a spreadsheet with columns:
   `transaction_id, amount, received_at, source` (`automatic`, `opening`, or `manual`).
4. Compare against your NayaPay app's incoming history. Remember: **refunds and reversals are skipped by automation, not subtracted** — check for any reversed transfer manually if you ever see one.

---

## 5. Rotate `INGEST_SECRET` (If It Is Ever Accidentally Leaked)
1. In Google Apps Script → **Project Settings** (gear icon) → **Script Properties**: delete `INGEST_SECRET`.
2. In Editor, run **`setup()`** once — it creates a brand-new 64-character secret in Script Properties (without printing it in logs).
3. In **Project Settings → Script Properties**, copy the new `INGEST_SECRET` value.
4. In Netlify → **`umeedeseharpakistan` → Project configuration → Environment variables**: edit `INGEST_SECRET`, paste the new value, save.
5. Trigger a redeploy in Netlify (**Deploys → Trigger deploy → Deploy site**) so Functions load the updated secret immediately.
6. Run **`preflight()`** in Apps Script and confirm **`PASS | Backend & secret match`**.

---

## 6. Understanding Netlify Limits & What to Do If Exceeded
- Your account currently runs on **Netlify Free · Legacy** (300 build minutes, 100 GB bandwidth, 125,000 function requests/month, resets on the **1st of each month**).
- If Netlify ever moves your team to its **300-credit Free plan**:
  - **15 credits** per successful production deploy (failed deploys & rollbacks are free).
  - **2 credits** per 10,000 web requests, **20 credits** per 1 GB bandwidth, **10 credits** per 1 GB-hour function compute.
  - Netlify emails you at **50%, 75%, and 100%**. If 100% is reached, **no bill is charged** — the site simply pauses until the 1st of the next month.
- **How to stay safely under limits:**
  - Always batch edits before pushing to `main`.
  - Never leave `startDemoMode()` running outside a live event (it auto-stops after 35 minutes anyway).
  - If credits ever run low, you can temporarily stop the Apps Script trigger or increase `HEARTBEAT_NORMAL_MS` in `Code.gs`.

---

## 7. Roll Back a Bad Deploy (Instant & Free)
1. Go to [app.netlify.com](https://app.netlify.com) → **`umeedeseharpakistan` → Deploys**.
2. Click the last known good deploy in the list.
3. Click **Publish deploy**.
4. Your site reverts in seconds and costs **0 deploy credits**.

---

## 8. Break-Glass Manual Entry (Only If NayaPay Email Fails)
Only use this if a genuine donation arrived in your NayaPay app, **no email ever arrived in Gmail**, and you need the total updated honestly:
1. Open Google Apps Script → `Code.gs`.
2. Run a one-line helper calling `recordDonationManually(500, "stage-backup-1")` (replace `500` with the exact rupees and use a unique short reference).
3. It records with a `manual-YYYYMMDD-...` ID so your reconcile CSV always marks it honestly as `manual` and prevents double-entry if run twice with the same reference.
