import { getStore } from "@netlify/blobs";
import { createIngestHandler } from "./lib/handlers.mjs";

export default createIngestHandler(() => getStore({ name: "donations", consistency: "strong" }));
