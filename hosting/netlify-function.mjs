// Netlify Function v2 entry point (copy into a Netlify project's netlify/functions/mcp.mjs).
import { handleFetch } from "../src/handler.mjs";

export default async (request) => handleFetch(request);

export const config = { path: ["/mcp", "/health"] };
