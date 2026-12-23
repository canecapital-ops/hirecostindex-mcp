import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pj = JSON.parse(fs.readFileSync(path.join(root, "plugin/hirecostindex/plugin.json"), "utf8"));
const mj = JSON.parse(fs.readFileSync(path.join(root, "plugin/hirecostindex/mcp.json"), "utf8"));
const gf = JSON.parse(fs.readFileSync(path.join(root, "plugin/grok-form/submission-fields.json"), "utf8"));
const logo = path.join(root, "plugin/hirecostindex/assets/logo.png");
const skill = path.join(root, "plugin/hirecostindex/skills/employer-cost-lookup/SKILL.md");

const checks = [
  ["plugin.json name", pj.name === "hirecostindex"],
  ["plugin.json author", pj.author?.name === "Cane Capital LLC"],
  ["plugin.json com.openai extension", Boolean(pj.extensions?.["com.openai"]?.displayName)],
  ["mcp.json server entry", Boolean(mj.mcpServers?.["hirecostindex"]?.url)],
  ["logo.png exists & non-empty", fs.existsSync(logo) && fs.statSync(logo).size > 1000],
  ["SKILL.md exists & non-empty", fs.existsSync(skill) && fs.statSync(skill).size > 200],
  ["grok submission-fields.json", gf.organization === "Cane Capital LLC" && gf.website === "https://hirecostindex.com"],
];
let failed = 0;
for (const [label, ok] of checks) {
  console.log((ok ? "PASS " : "FAIL ") + label);
  if (!ok) failed++;
}
if (failed) process.exit(1);
console.log("All " + checks.length + " manifest checks passed.");
