// Private list of every recorded donation, to compare against NayaPay history.
// Open: https://YOUR-SITE/.netlify/functions/reconcile?key=YOUR_INGEST_SECRET  (never share this link)
import { getStore } from "@netlify/blobs";
import { authOk, readAll } from "./lib/core.mjs";

export default async (req) => {
  const key = new URL(req.url).searchParams.get("key");
  if (!authOk(key, process.env.INGEST_SECRET)) return new Response("unauthorized", { status: 401 });
  const txs = (await readAll(getStore("donations"))).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  const csv = ["transaction_id,amount,received_at", ...txs.map((t) => `${t.id},${t.amount},${t.receivedAt}`)].join("\n");
  return new Response(csv, { headers: { "content-type": "text/csv", "cache-control": "no-store" } });
};
