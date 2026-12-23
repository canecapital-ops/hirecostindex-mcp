// HireCostIndex read-only MCP data & calculator module.
// Mirrors hirecostindex.com's engine.mjs exactly against the bundled primary-source JSON files.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.resolve(import.meta.dirname, "../data");
const DATASET_PATH = path.join(DATA_DIR, "employer-cost-dataset.json");
const rawDataset = fs.readFileSync(DATASET_PATH, "utf8");
export const DATASET_SHA256 = crypto.createHash("sha256").update(rawDataset).digest("hex");
export const dataset = JSON.parse(rawDataset);

const readDir = (sub) =>
  fs.readdirSync(path.join(DATA_DIR, sub))
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, sub, f), "utf8")));

export const countries = readDir("countries").sort((a, b) => a.name.localeCompare(b.name));
const STATE_ORDER = ["texas", "california", "florida", "new-york", "delaware", "georgia", "illinois", "north-carolina"];
export const states = readDir("states").sort((a, b) => STATE_ORDER.indexOf(a.slug) - STATE_ORDER.indexOf(b.slug));
export const allJurisdictions = [...countries, ...states];

const SITE = "https://hirecostindex.com";
const UTM = "utm_source=mcp&utm_medium=plugin&utm_campaign=hirecostindex";
const DISCLAIMER =
  "Informational estimate compiled from cited government and agency publications. Not tax, legal, payroll, or employment-law advice. Verify current rates, experience-rated SUTA, local taxes, and worker classification rules with a qualified advisor or the relevant agency.";

const STATE_CODES = {
  CA: "california", DE: "delaware", FL: "florida", GA: "georgia",
  IL: "illinois", NY: "new-york", NC: "north-carolina", TX: "texas",
};
const COUNTRY_ALIASES = {
  UK: "uk", "UNITED KINGDOM": "uk", GB: "uk", BRITAIN: "uk",
  AU: "australia", BR: "brazil", CA_COUNTRY: "canada", DE_COUNTRY: "germany",
  IN: "india", MX: "mexico", PH: "philippines", PL: "poland", ES: "spain",
};

function withUtm(urlPath) {
  const full = urlPath.startsWith("http") ? urlPath : SITE + urlPath;
  return full + (full.includes("?") ? "&" : "?") + UTM;
}

export function calcUrlFor(ds) {
  const p = ds.type === "state" ? "/" + ds.slug + "-payroll-tax-calculator/" : "/" + ds.slug + "-employer-cost-calculator/";
  return withUtm(p);
}

export function findJurisdiction(input, typeFilter = null) {
  const q = String(input || "").trim();
  if (!q) return null;
  const lower = q.toLowerCase();
  const upper = q.toUpperCase();
  const pool = typeFilter === "state" ? states : typeFilter === "country" ? countries : allJurisdictions;

  let match = pool.find((j) => j.slug === lower || j.name.toLowerCase() === lower);
  if (match) return match;
  if (typeFilter !== "country" && STATE_CODES[upper]) {
    match = pool.find((j) => j.slug === STATE_CODES[upper]);
    if (match) return match;
  }
  if (typeFilter !== "state" && COUNTRY_ALIASES[upper]) {
    match = pool.find((j) => j.slug === COUNTRY_ALIASES[upper]);
    if (match) return match;
  }
  return pool.find((j) => j.slug.replace(/-/g, " ") === lower) || null;
}

// --- Exact mirror of hirecostindex/src/lib/engine.mjs ---
const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

export function computeComponent(c, annualBase) {
  const p = c.params || {};
  switch (c.formula) {
    case "percent": {
      const base = Math.min(annualBase, p.cap ?? Infinity);
      return (p.rate ?? 0) * Math.max(base, 0);
    }
    case "percentAboveThreshold": {
      const top = Math.min(annualBase, p.cap ?? Infinity);
      return (p.rate ?? 0) * Math.max(0, top - (p.threshold ?? 0));
    }
    case "percentOfBand": {
      const top = Math.min(annualBase, p.to ?? Infinity);
      return (p.rate ?? 0) * Math.max(0, top - (p.from ?? 0));
    }
    case "percentIfAtOrBelow": {
      if (annualBase <= p.eligibilityLimit) return (p.rate ?? 0) * annualBase;
      return 0;
    }
    case "percentIfAbove": {
      if (annualBase > p.eligibilityAbove) {
        const top = Math.min(annualBase, p.cap ?? Infinity);
        return (p.rate ?? 0) * Math.max(0, top - (p.threshold ?? 0));
      }
      return 0;
    }
    case "tieredBrackets": {
      let lower = 0, total = 0;
      for (const b of p.brackets) {
        const upper = b.upTo ?? Infinity;
        const slice = Math.max(0, Math.min(annualBase, upper) - lower);
        total += slice * b.rate;
        lower = upper;
        if (annualBase <= upper) break;
      }
      return total;
    }
    case "monthlyTableAnnualized": {
      const monthly = annualBase / 12;
      const row = p.rows.find((r) => monthly <= r.maxMonthly) ?? p.rows[p.rows.length - 1];
      return row.employerMonthly * 12;
    }
    case "monthlyFloorCeilingPercent": {
      const monthly = annualBase / 12;
      const base = clamp(monthly, p.floorMonthly ?? 0, p.ceilingMonthly ?? Infinity);
      return base * p.rate * 12;
    }
    case "fixedMonthlyIfAbove": {
      const monthly = annualBase / 12;
      return monthly > p.aboveMonthly ? p.amountMonthly * 12 : 0;
    }
    case "spainSolidarity": {
      let total = 0, lower = p.annualBase;
      for (const tier of p.annualTiers) {
        const upper = tier.upTo ?? Infinity;
        total += Math.max(0, Math.min(annualBase, upper) - lower) * tier.rate;
        lower = upper;
        if (annualBase <= upper) break;
      }
      return total;
    }
    case "mexicoIMSS":
      return mexicoEmployerCost(annualBase, p).total;
    default:
      throw new Error("Unknown formula: " + c.formula);
  }
}

export function mexicoEmployerCost(annualSalary, p) {
  const days = 365;
  const dailySalary = annualSalary / days;
  const integration = (days + p.aguinaldoDays + p.vacationDaysYear1 * p.vacationPremium) / days;
  let sbcDaily = clamp(dailySalary * integration, p.minWageDaily, p.sbcCapUMA * p.umaDaily);
  const uma = p.umaDaily;
  const sbcTimesUMA = sbcDaily / uma;
  const brackets = p.cyvBrackets;
  let cyvRate = null;
  if (Math.abs(sbcDaily - p.minWageDaily) < 1e-6 && dailySalary <= p.minWageDaily) cyvRate = brackets[0].rate;
  if (cyvRate === null) {
    for (let i = 1; i < brackets.length; i++) {
      const b = brackets[i];
      if (b.maxUMA === null || sbcTimesUMA <= b.maxUMA + 1e-9) { cyvRate = b.rate; break; }
    }
  }
  if (cyvRate === null) cyvRate = brackets[brackets.length - 1].rate;
  if (Math.abs(dailySalary - p.minWageDaily) < 1e-6) cyvRate = brackets[0].rate;

  const lines = [
    { id: "rt", name: "Riesgos de trabajo (Clase I prima media)", annual: sbcDaily * days * p.rtClassI },
    { id: "eym_fija", name: "Enfermedades y maternidad — cuota fija (20.40% de UMA)", annual: uma * days * p.eymFixedUMA },
    { id: "eym_exc", name: "Enfermedades y maternidad — excedente sobre 3 UMA (1.10%)", annual: Math.max(0, sbcDaily - 3 * uma) * days * p.eymExcess },
    { id: "eym_dinero", name: "Enfermedades y maternidad — prestaciones en dinero (0.70%)", annual: sbcDaily * days * p.eymCash },
    { id: "gmp", name: "Gastos médicos de pensionados (1.05%)", annual: sbcDaily * days * p.gmp },
    { id: "iv", name: "Invalidez y vida (1.75%)", annual: sbcDaily * days * p.iv },
    { id: "guarderias", name: "Guarderías y prestaciones sociales (1.00%)", annual: sbcDaily * days * p.guarderias },
    { id: "retiro", name: "Retiro (2.00%)", annual: sbcDaily * days * p.retiro },
    { id: "cyv", name: "Cesantía en edad avanzada y vejez (" + (cyvRate * 100).toFixed(3) + "%, 2026 table)", annual: sbcDaily * days * cyvRate },
    { id: "infonavit", name: "INFONAVIT vivienda (5.00%)", annual: sbcDaily * days * p.infonavit },
  ];
  return {
    lines,
    total: lines.reduce((s, l) => s + l.annual, 0),
    sbcDaily,
    aguinaldo: dailySalary * p.aguinaldoDays,
    vacPremium: dailySalary * p.vacationDaysYear1 * p.vacationPremium,
    cyvRate,
  };
}

export function computeEmployerCost(ds, annualSalary) {
  const salary = Math.max(0, Number(annualSalary) || 0);
  const extras = (ds.mandatoryExtras || []).map((x) => ({ ...x, annual: salary * x.fractionOfAnnualSalary }));
  const extrasTotal = extras.reduce((s, x) => s + x.annual, 0);
  let lines = [];
  let meta = {};
  if (ds.engine === "mexico") {
    const mx = mexicoEmployerCost(salary, ds.mexicoParams);
    lines = mx.lines;
    meta = { sbcDaily: round2(mx.sbcDaily), cyvRate: mx.cyvRate };
  } else {
    for (const c of ds.contributions) {
      if (c.optional) continue;
      const base = c.base === "salaryPlusExtras" ? salary + extrasTotal : salary;
      lines.push({ id: c.id, name: c.name, annual: computeComponent(c, base), rateLabel: c.rateLabel, base });
    }
  }
  const contributionsTotal = lines.reduce((s, l) => s + l.annual, 0);
  const totalCost = salary + extrasTotal + contributionsTotal;
  return {
    salary,
    lines: lines.map((l) => ({ ...l, annual: round2(l.annual) })),
    extras: extras.map((e) => ({ id: e.id, name: e.name, annual: round2(e.annual) })),
    extrasTotal: round2(extrasTotal),
    contributionsTotal: round2(contributionsTotal),
    totalCost: round2(totalCost),
    monthlyCost: round2(totalCost / 12),
    burdenOnSalaryPct: salary > 0 ? round2((contributionsTotal / salary) * 100) : 0,
    totalUpliftPct: salary > 0 ? round2(((totalCost - salary) / salary) * 100) : 0,
    meta,
  };
}

export function computeOptional(ds, annualSalary) {
  return (ds.contributions || [])
    .filter((c) => c.optional)
    .map((c) => ({ id: c.id, name: c.name, annual: round2(computeComponent(c, annualSalary)), rateLabel: c.rateLabel }));
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function fmtMoney(v, currency) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(v);
  } catch {
    return currency + " " + v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
}

export function listCoverage() {
  const countryRows = countries.map((c) => ({
    name: c.name, slug: c.slug, currency: c.currency, effectivePeriod: c.effectiveYear,
    lastVerifiedDate: c.lastVerifiedDate, calculatorUrl: calcUrlFor(c),
  }));
  const stateRows = states.map((s) => ({
    name: s.name, slug: s.slug, currency: s.currency, effectivePeriod: s.effectiveYear,
    lastVerifiedDate: s.lastVerifiedDate, calculatorUrl: calcUrlFor(s),
  }));
  const text = [
    "HireCostIndex Coverage (" + countries.length + " countries, " + states.length + " US states)",
    "Figure type: Statutory employer payroll rates and mandatory extra payments.",
    "Countries: " + countries.map((c) => c.name + " (" + c.currency + ")").join(", "),
    "US States (plus US Federal FICA & FUTA): " + states.map((s) => s.name).join(", "),
    "Dataset verified/modified: " + dataset.dateModified + " (" + dataset.recordCount + " statutory records)",
    "Dataset source: " + withUtm("/data/"),
    "Main calculator: " + withUtm("/employee-true-cost-calculator/"),
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      countryCount: countries.length,
      stateCount: states.length,
      countries: countryRows,
      usStates: stateRows,
      figureType: "statutory",
      lastVerifiedDate: dataset.dateModified,
      sources: [{ name: "HireCostIndex Employer Cost Dataset", url: SITE + "/data/employer-cost-dataset.json" }],
      calculatorUrl: withUtm("/employee-true-cost-calculator/"),
      disclaimer: DISCLAIMER,
    },
  };
}

export function calculateJurisdictionCost({ jurisdiction, annualSalary }) {
  const ds = findJurisdiction(jurisdiction);
  if (!ds) {
    return {
      isError: true,
      text: "Jurisdiction not covered: '" + jurisdiction + "'. Covered countries: " +
        countries.map((c) => c.name).join(", ") + ". Covered US states: " +
        states.map((s) => s.name).join(", ") + ". Calculator: " + withUtm("/employee-true-cost-calculator/"),
      structured: { error: "not_covered", input: jurisdiction, coveredCountries: countries.map((c) => c.slug), coveredStates: states.map((s) => s.slug) },
    };
  }
  const salary = annualSalary != null ? Number(annualSalary) : ds.defaultSalary;
  const res = computeEmployerCost(ds, salary);
  const optional = computeOptional(ds, salary);
  const calcUrl = calcUrlFor(ds);
  const linesText = res.lines.map((l) => "  - " + l.name + ": " + fmtMoney(l.annual, ds.currency) + (l.rateLabel ? " (" + l.rateLabel + ")" : "")).join("\n");
  const extrasText = res.extras.length ? "\nMandatory extras:\n" + res.extras.map((e) => "  - " + e.name + ": " + fmtMoney(e.annual, ds.currency)).join("\n") : "";
  const optText = optional.length ? "\nOptional employer contributions (not in statutory total):\n" + optional.map((o) => "  - " + o.name + ": " + fmtMoney(o.annual, ds.currency)).join("\n") : "";
  const sourcesText = (ds.sources || []).map((s) => "  - " + s.name + ": " + s.url).join("\n");

  const text = [
    ds.name + " Employer Cost Breakdown (" + ds.effectiveYear + ", " + ds.currency + ")",
    "Figure type: Statutory employer payroll contributions and mandatory extra payments (US states use published new-employer SUTA rate).",
    "Gross annual salary: " + fmtMoney(res.salary, ds.currency),
    "Statutory employer contributions: " + fmtMoney(res.contributionsTotal, ds.currency) + " (" + res.burdenOnSalaryPct + "% of salary)",
    "Mandatory extra payments: " + fmtMoney(res.extrasTotal, ds.currency),
    "Total annual employer cost: " + fmtMoney(res.totalCost, ds.currency) + " (" + fmtMoney(res.monthlyCost, ds.currency) + "/mo; +" + res.totalUpliftPct + "% total uplift)",
    "Line items:\n" + linesText + extrasText + optText,
    "Verified: " + ds.lastVerifiedDate,
    "Sources:\n" + sourcesText,
    "Calculator: " + calcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");

  return {
    text,
    structured: {
      jurisdiction: ds.name,
      slug: ds.slug,
      jurisdictionType: ds.type || "country",
      currency: ds.currency,
      effectivePeriod: ds.effectiveYear,
      figureType: "statutory",
      figures: {
        annualSalary: { value: res.salary, currency: ds.currency, type: "input" },
        statutoryContributionsTotal: { value: res.contributionsTotal, currency: ds.currency, type: "statutory" },
        mandatoryExtrasTotal: { value: res.extrasTotal, currency: ds.currency, type: "statutory" },
        totalAnnualEmployerCost: { value: res.totalCost, currency: ds.currency, type: "statutory" },
        monthlyEmployerCost: { value: res.monthlyCost, currency: ds.currency, type: "statutory" },
        burdenOnSalaryPct: { value: res.burdenOnSalaryPct, type: "statutory" },
        totalUpliftPct: { value: res.totalUpliftPct, type: "statutory" },
      },
      lines: res.lines,
      mandatoryExtras: res.extras,
      optionalContributions: optional,
      lastVerifiedDate: ds.lastVerifiedDate,
      sources: ds.sources || [],
      calculatorUrl: calcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function compareW2vs1099({ state, annualSalary }) {
  const ds = findJurisdiction(state, "state");
  if (!ds) {
    return {
      isError: true,
      text: "US state not covered for W-2 vs 1099: '" + state + "'. Covered US states: " + states.map((s) => s.name).join(", ") + ". Calculator: " + withUtm("/1099-vs-w2-cost-calculator/"),
      structured: { error: "not_covered", input: state, coveredStates: states.map((s) => s.slug) },
    };
  }
  const salary = annualSalary != null ? Number(annualSalary) : ds.defaultSalary;
  const w2 = computeEmployerCost(ds, salary);
  const diff = round2(w2.totalCost - w2.salary);
  const calcUrl = withUtm("/1099-vs-w2-cost-calculator/");
  const stateCalcUrl = calcUrlFor(ds);
  const text = [
    ds.name + " W-2 Employee vs. 1099 Contractor Cost (" + ds.effectiveYear + ")",
    "Figure type: Statutory employer payroll taxes for W-2 (federal FICA/FUTA + state new-employer SUTA); 1099 comparison is an illustrative same-gross-pay baseline.",
    "Gross annual pay: " + fmtMoney(w2.salary, "USD"),
    "W-2 total annual employer cost: " + fmtMoney(w2.totalCost, "USD") + " (" + fmtMoney(w2.contributionsTotal, "USD") + " employer payroll taxes, +" + w2.burdenOnSalaryPct + "%)",
    "1099 contractor baseline (same gross pay, no employer FICA/FUTA/SUTA): " + fmtMoney(w2.salary, "USD"),
    "Statutory payroll tax difference: " + fmtMoney(diff, "USD") + "/yr",
    "Note: Worker classification is determined by federal and state law, not preference. Misclassification carries back taxes and penalties.",
    "Verified: " + ds.lastVerifiedDate,
    "Sources: " + (ds.sources || []).map((s) => s.name + " (" + s.url + ")").join("; "),
    "W-2 vs 1099 Calculator: " + calcUrl,
    ds.name + " Payroll Calculator: " + stateCalcUrl,
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");

  return {
    text,
    structured: {
      state: ds.name,
      slug: ds.slug,
      currency: "USD",
      effectivePeriod: ds.effectiveYear,
      figureType: "statutory (W-2 taxes) + illustrative (1099 same-gross comparison)",
      figures: {
        grossPayUsd: { value: w2.salary, type: "input" },
        w2EmployerPayrollTaxesUsd: { value: w2.contributionsTotal, type: "statutory" },
        w2TotalEmployerCostUsd: { value: w2.totalCost, type: "statutory" },
        contractorSameGrossUsd: { value: w2.salary, type: "illustrative" },
        statutoryTaxDifferenceUsd: { value: diff, type: "statutory" },
        w2BurdenPct: { value: w2.burdenOnSalaryPct, type: "statutory" },
      },
      lines: w2.lines,
      lastVerifiedDate: ds.lastVerifiedDate,
      sources: ds.sources || [],
      calculatorUrl: calcUrl,
      stateCalculatorUrl: stateCalcUrl,
      disclaimer: DISCLAIMER,
    },
  };
}

export function compareJurisdictions({ jurisdictions, annualSalary }) {
  const rows = [];
  const missing = [];
  for (const j of jurisdictions) {
    const ds = findJurisdiction(j);
    if (!ds) { missing.push(j); continue; }
    const sal = annualSalary != null ? Number(annualSalary) : ds.defaultSalary;
    const r = computeEmployerCost(ds, sal);
    rows.push({
      jurisdiction: ds.name, slug: ds.slug, currency: ds.currency, effectivePeriod: ds.effectiveYear,
      salary: r.salary, contributionsTotal: r.contributionsTotal, extrasTotal: r.extrasTotal,
      totalCost: r.totalCost, burdenOnSalaryPct: r.burdenOnSalaryPct, totalUpliftPct: r.totalUpliftPct,
      lastVerifiedDate: ds.lastVerifiedDate, calculatorUrl: calcUrlFor(ds), sources: ds.sources || [],
    });
  }
  if (!rows.length) {
    return {
      isError: true,
      text: "None of the requested jurisdictions are covered: " + missing.join(", "),
      structured: { error: "not_covered", missing },
    };
  }
  const summaryLines = rows.map((r) =>
    "- " + r.jurisdiction + " (" + r.currency + "): salary " + fmtMoney(r.salary, r.currency) +
    " -> total employer cost " + fmtMoney(r.totalCost, r.currency) +
    " (statutory burden " + r.burdenOnSalaryPct + "%, total uplift " + r.totalUpliftPct + "%, verified " + r.lastVerifiedDate + ") | " + r.calculatorUrl
  );
  const text = [
    "HireCostIndex Jurisdiction Comparison (statutory employer payroll costs in each jurisdiction's local currency):",
    ...summaryLines,
    ...(missing.length ? ["Not covered: " + missing.join(", ")] : []),
    "Compare hub: " + withUtm("/employee-true-cost-calculator/"),
    "Disclaimer: " + DISCLAIMER,
  ].join("\n");
  return {
    text,
    structured: {
      figureType: "statutory",
      comparisons: rows,
      notCovered: missing,
      lastVerifiedDate: dataset.dateModified,
      sources: rows.flatMap((r) => r.sources).slice(0, 20),
      calculatorUrl: withUtm("/employee-true-cost-calculator/"),
      disclaimer: DISCLAIMER,
    },
  };
}

export function getCalculatorUrl({ jurisdiction }) {
  if (!jurisdiction) {
    const url = withUtm("/employee-true-cost-calculator/");
    const w2Url = withUtm("/1099-vs-w2-cost-calculator/");
    return {
      text: "HireCostIndex Calculators:\n- Employee True Cost Calculator: " + url + "\n- W-2 vs 1099 Cost Calculator: " + w2Url + "\nVerified: " + dataset.dateModified + "\nDisclaimer: " + DISCLAIMER,
      structured: {
        figureType: "navigation",
        calculatorUrl: url,
        w2vs1099Url: w2Url,
        lastVerifiedDate: dataset.dateModified,
        sources: [{ name: "HireCostIndex", url: SITE + "/data/" }],
        disclaimer: DISCLAIMER,
      },
    };
  }
  const ds = findJurisdiction(jurisdiction);
  if (!ds) {
    return {
      isError: true,
      text: "Jurisdiction not covered: '" + jurisdiction + "'. Covered: " + allJurisdictions.map((j) => j.name).join(", "),
      structured: { error: "not_covered", input: jurisdiction },
    };
  }
  const url = calcUrlFor(ds);
  return {
    text: ds.name + " Calculator: " + url + "\nVerified: " + ds.lastVerifiedDate + "\nSources: " + (ds.sources || []).map((s) => s.url).join(", ") + "\nDisclaimer: " + DISCLAIMER,
    structured: {
      jurisdiction: ds.name,
      figureType: "navigation",
      calculatorUrl: url,
      lastVerifiedDate: ds.lastVerifiedDate,
      sources: ds.sources || [],
      disclaimer: DISCLAIMER,
    },
  };
}
