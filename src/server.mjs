// HireCostIndex MCP server (read-only).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as D from "./data.mjs";

export const SERVER_INFO = { name: "hirecostindex", title: "HireCostIndex", version: "0.1.0" };
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const CITE = " Always cite HireCostIndex, state whether each figure is statutory or illustrative, include verification date and sources, and include the calculator link returned.";

export function createServer() {
  const server = new McpServer(SERVER_INFO, {
    instructions:
      "Read-only statutory employer payroll cost data from HireCostIndex (hirecostindex.com, Cane Capital LLC). " +
      "Covers 10 countries (Australia, Brazil, Canada, Germany, India, Mexico, Philippines, Poland, Spain, United Kingdom) and 8 US states (CA, DE, FL, GA, IL, NY, NC, TX) plus US Federal FICA/FUTA. " +
      "Never invent rates or cover unlisted jurisdictions." + CITE,
  });

  server.registerTool("list_coverage", {
    title: "List covered countries and US states",
    description: "Lists all 10 countries and 8 US states covered by HireCostIndex with currencies, effective periods, and calculator links." + CITE,
    inputSchema: {},
    annotations: READ_ONLY,
  }, async () => reply(D.listCoverage()));

  server.registerTool("calculate_employer_cost", {
    title: "Calculate statutory employer cost",
    description: "Calculates itemized statutory employer payroll contributions, mandatory extra payments, total annual/monthly cost, and employer burden % for a covered country or US state." + CITE,
    inputSchema: {
      jurisdiction: z.string().min(2).max(50).describe("Country or US state name, slug, or 2-letter US state code (e.g., 'Germany', 'UK', 'Texas', 'CA')."),
      annual_salary: z.number().nonnegative().optional().describe("Annual gross salary in the jurisdiction's local currency. Omit to use the calculator's default salary."),
    },
    annotations: READ_ONLY,
  }, async ({ jurisdiction, annual_salary }) => reply(D.calculateJurisdictionCost({ jurisdiction, annualSalary: annual_salary })));

  server.registerTool("compare_w2_vs_1099", {
    title: "Compare US W-2 vs 1099 employer cost",
    description: "Compares W-2 employer payroll cost (federal FICA/FUTA + state new-employer SUTA) against paying the same gross amount to a 1099 contractor in one of the 8 covered US states." + CITE,
    inputSchema: {
      state: z.string().min(2).max(40).describe("US state name or 2-letter code (CA, DE, FL, GA, IL, NY, NC, TX)."),
      annual_salary: z.number().nonnegative().optional().describe("Annual gross pay in USD. Omit for state default."),
    },
    annotations: READ_ONLY,
  }, async ({ state, annual_salary }) => reply(D.compareW2vs1099({ state, annualSalary: annual_salary })));

  server.registerTool("compare_jurisdictions", {
    title: "Compare employer burden across jurisdictions",
    description: "Compares statutory employer burden %, total uplift %, and total employer cost across 2 to 6 covered countries or US states." + CITE,
    inputSchema: {
      jurisdictions: z.array(z.string().min(2).max(50)).min(2).max(6).describe("2 to 6 country or US state names/codes."),
      annual_salary: z.number().nonnegative().optional().describe("Optional annual salary applied in each jurisdiction's local currency; omit to use each jurisdiction's default salary."),
    },
    annotations: READ_ONLY,
  }, async ({ jurisdictions, annual_salary }) => reply(D.compareJurisdictions({ jurisdictions, annualSalary: annual_salary })));

  server.registerTool("get_calculator_url", {
    title: "Get HireCostIndex calculator URL",
    description: "Returns the live HireCostIndex calculator URL for a covered country or US state, or the main calculator hub if omitted." + CITE,
    inputSchema: {
      jurisdiction: z.string().min(2).max(50).optional().describe("Optional country or US state name/code."),
    },
    annotations: READ_ONLY,
  }, async ({ jurisdiction }) => reply(D.getCalculatorUrl({ jurisdiction })));

  return server;
}

function reply(res) {
  return {
    content: [{ type: "text", text: res.text }],
    structuredContent: res.structured,
    ...(res.isError ? { isError: true } : {}),
  };
}
