import { getStore } from "@netlify/blobs";
import { createTotalsHandler } from "./lib/handlers.mjs";

export default createTotalsHandler(() => getStore({ name: "donations", consistency: "strong" }));
