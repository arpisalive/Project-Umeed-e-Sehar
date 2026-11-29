import { getStore } from "@netlify/blobs";
import { createReconcileHandler } from "./lib/handlers.mjs";

export default createReconcileHandler(() => getStore({ name: "donations", consistency: "strong" }));
