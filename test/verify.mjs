import { createServer as createHttpServer } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { handleFetch } from "../src/handler.mjs";
import { countries, states, computeEmployerCost, DATASET_SHA256 } from "../src/data.mjs";

const checks = [];
function check(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail });
  if (!pass) console.error("FAIL:", name, detail);
}

const httpServer = createHttpServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  const request = new Request("http://127.0.0.1" + req.url, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body });
  const response = await handleFetch(request);
  res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
  res.end(Buffer.from(await response.arrayBuffer()));
});

await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
const port = httpServer.address().port;
const baseUrl = "http://127.0.0.1:" + port;

try {
  // 1. /health check
  const hRes = await fetch(baseUrl + "/health");
  const hJson = await hRes.json();
  check("health status 200", hRes.status === 200);
  check("health auth none", hJson.auth === "none");
  check("health dataset sha256", hJson.dataset?.sha256 === DATASET_SHA256);

  // 2. MCP client connect
  const client = new Client({ name: "verify", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(baseUrl + "/mcp"));
  await client.connect(transport);
  const tools = await client.listTools();
  check("5 tools registered", tools.tools.length === 5, "got " + tools.tools.length);
  for (const t of tools.tools) {
    check("tool readOnlyHint: " + t.name, t.annotations?.readOnlyHint === true);
  }

  async function call(name, args = {}) {
    const res = await client.callTool({ name, arguments: args });
    return { raw: res, text: res.content?.[0]?.text || "", s: res.structuredContent || {}, isError: Boolean(res.isError) };
  }

  function hasRequired(label, r) {
    check(label + ": not error", !r.isError);
    check(label + ": has disclaimer", Boolean(r.s.disclaimer) && /not tax|informational/i.test(r.text));
    check(label + ": has verification date", Boolean(r.s.lastVerifiedDate));
    check(label + ": has sources", Array.isArray(r.s.sources) && r.s.sources.length > 0);
    check(label + ": has UTM calculator link", typeof r.s.calculatorUrl === "string" && r.s.calculatorUrl.includes("utm_source=mcp"));
    check(label + ": labels figure type", Boolean(r.s.figureType));
  }

  // 3. list_coverage
  let r = await call("list_coverage");
  hasRequired("list_coverage", r);
  check("list_coverage: 10 countries", r.s.countryCount === 10);
  check("list_coverage: 8 states", r.s.stateCount === 8);

  // 4. calculate_employer_cost across ALL 10 countries and 8 US states
  for (const j of [...countries, ...states]) {
    const expected = computeEmployerCost(j, j.defaultSalary);
    r = await call("calculate_employer_cost", { jurisdiction: j.name, annual_salary: j.defaultSalary });
    hasRequired("calc " + j.slug, r);
    check("calc " + j.slug + ": totalCost matches engine", r.s.figures?.totalAnnualEmployerCost?.value === expected.totalCost, r.s.figures?.totalAnnualEmployerCost?.value + " vs " + expected.totalCost);
    check("calc " + j.slug + ": contributionsTotal matches engine", r.s.figures?.statutoryContributionsTotal?.value === expected.contributionsTotal);
  }

  // 5. compare_w2_vs_1099 across sample states
  for (const code of ["TX", "CA", "NY", "FL"]) {
    r = await call("compare_w2_vs_1099", { state: code, annual_salary: 120000 });
    hasRequired("w2vs1099 " + code, r);
    check("w2vs1099 " + code + ": diff > 0", r.s.figures?.statutoryTaxDifferenceUsd?.value > 0);
  }

  // 6. compare_jurisdictions
  r = await call("compare_jurisdictions", { jurisdictions: ["Germany", "UK", "Texas", "Brazil"] });
  hasRequired("compare_jurisdictions", r);
  check("compare_jurisdictions: 4 rows", r.s.comparisons?.length === 4);

  // 7. get_calculator_url
  r = await call("get_calculator_url", { jurisdiction: "CA" });
  hasRequired("get_calculator_url CA", r);
  check("get_calculator_url CA path", r.s.calculatorUrl.includes("/california-payroll-tax-calculator/"));

  // 8. Negative / uncovered jurisdiction
  r = await call("calculate_employer_cost", { jurisdiction: "Japan" });
  check("uncovered country returns isError", r.isError === true);
  r = await call("compare_w2_vs_1099", { state: "Ohio" });
  check("uncovered state returns isError", r.isError === true);

  // 9. Live URL checks (dataset + sample calculators)
  const liveUrls = [
    "https://hirecostindex.com/data/employer-cost-dataset.json",
    "https://hirecostindex.com/employee-true-cost-calculator/",
    "https://hirecostindex.com/1099-vs-w2-cost-calculator/",
    "https://hirecostindex.com/australia-employer-cost-calculator/",
    "https://hirecostindex.com/texas-payroll-tax-calculator/",
    "https://hirecostindex.com/icons/icon-512.png",
  ];
  for (const u of liveUrls) {
    try {
      const resp = await fetch(u, { method: "HEAD" });
      check("live URL 200: " + u, resp.status === 200, "status " + resp.status);
    } catch (e) {
      check("live URL 200: " + u, false, String(e));
    }
  }

  await client.close();
} finally {
  httpServer.close();
}

const passed = checks.filter((c) => c.pass).length;
const failed = checks.length - passed;
const out = { plugin: "hirecostindex", timestamp: new Date().toISOString(), passed, failed, total: checks.length, checks };
fs.writeFileSync(path.resolve(import.meta.dirname, "results.json"), JSON.stringify(out, null, 2) + "\n");
console.log("HireCostIndex verify: " + passed + "/" + checks.length + " passed (" + failed + " failed)");
if (failed > 0) process.exit(1);
