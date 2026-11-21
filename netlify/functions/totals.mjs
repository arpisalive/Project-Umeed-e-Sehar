import { getStore } from "@netlify/blobs";
import { readAll, summarize } from "./lib/core.mjs";

export default async () => {
  try {
    const data = summarize(await readAll(getStore("donations")));
    return new Response(JSON.stringify(data), {
      headers: { "content-type": "application/json", "cache-control": "public, max-age=30" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: "unavailable" }), { status: 500, headers: { "content-type": "application/json" } });
  }
};
