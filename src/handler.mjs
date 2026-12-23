// Web-standard request handler for MCP Streamable HTTP at /mcp (stateless, JSON responses).
// Works on Node 18+, Netlify Functions, Deno, Bun.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createServer, SERVER_INFO } from "./server.mjs";
import { DATASET_SHA256, dataset } from "./data.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
};

function withCors(res) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  return new Response(res.body, { status: res.status, headers: h });
}

export async function handleFetch(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (url.pathname === "/" || url.pathname === "/health") {
    return withCors(Response.json({
      server: SERVER_INFO,
      transport: "streamable-http",
      endpoint: "/mcp",
      auth: "none",
      dataset: {
        url: "https://hirecostindex.com/data/employer-cost-dataset.json",
        sha256: DATASET_SHA256,
        dateModified: dataset.dateModified,
        records: dataset.recordCount,
      },
    }));
  }
  if (url.pathname !== "/mcp") return withCors(new Response("Not found", { status: 404 }));
  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  const res = await transport.handleRequest(request);
  return withCors(res);
}
