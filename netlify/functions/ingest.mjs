import { getStore } from "@netlify/blobs";
import { authOk, validate, record } from "./lib/core.mjs";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!authOk(req.headers.get("x-ingest-secret"), process.env.INGEST_SECRET))
    return json({ error: "unauthorized" }, 401);
  let body;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400); }
  const v = validate(body);
  if (!v.ok) return json({ error: v.reason }, 400);
  const result = await record(getStore("donations"), v.tx);
  return json({ result });
};
