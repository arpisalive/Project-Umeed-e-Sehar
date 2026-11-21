// Shared logic (no network calls here, so it can be tested offline).
import { timingSafeEqual } from "node:crypto";

export function authOk(provided, secret) {
  if (!secret || !provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(secret));
  return a.length === b.length && timingSafeEqual(a, b);
}

// Accepts only a clean, successful, incoming credit. Anything else is rejected.
export function validate(p) {
  if (!p || typeof p !== "object") return { ok: false, reason: "bad_body" };
  if (p.type !== "credit") return { ok: false, reason: "not_credit" };
  if (p.status !== "success") return { ok: false, reason: "not_success" };
  const id = String(p.txId || "");
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return { ok: false, reason: "bad_txid" };
  const amount = Number(p.amount);
  if (!isFinite(amount) || amount <= 0 || amount > 10000000 || Math.round(amount * 100) !== amount * 100)
    return { ok: false, reason: "bad_amount" };
  const when = new Date(p.receivedAt);
  if (isNaN(when.getTime())) return { ok: false, reason: "bad_date" };
  return { ok: true, tx: { id, amount, receivedAt: when.toISOString() } };
}

export async function record(store, tx) {
  const key = "tx/" + tx.id;
  if (await store.get(key)) return "duplicate";
  await store.setJSON(key, tx);
  return "recorded";
}

export async function readAll(store) {
  const { blobs } = await store.list({ prefix: "tx/" });
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return all.filter(Boolean);
}

// Public summary: amounts and dates only. No ids, names or numbers.
// "opening-" entries are the one-time amount raised before automatic tracking began.
export function summarize(txs) {
  const isOpen = (x) => x.id.startsWith("opening-");
  const sorted = [...txs].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const real = sorted.filter((x) => !isOpen(x));
  const open = sorted.filter(isOpen);
  const cents = sorted.reduce((t, x) => t + Math.round(x.amount * 100), 0);
  return {
    totalRaised: cents / 100,
    lastUpdated: sorted.length ? sorted[0].receivedAt : null,
    recent: real.slice(0, 8).map((x) => ({ amount: x.amount, date: x.receivedAt.slice(0, 10) })),
    opening: open.length
      ? { amount: open.reduce((t, x) => t + Math.round(x.amount * 100), 0) / 100, date: open[open.length - 1].receivedAt.slice(0, 10) }
      : null,
  };
}
