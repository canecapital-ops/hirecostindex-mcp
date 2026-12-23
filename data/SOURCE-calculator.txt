// HireCostIndex calculation engine (pure ESM, no dependencies).
// Used at build time by Astro pages AND shipped to the browser for interactivity,
// AND imported by scripts/validate-site.mjs for math tests. Single source of truth.

const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

/** Compute one contribution line for an annual base amount. */
export function computeComponent(c, annualBase, ctx = {}) {
  const p = c.params || {};
  switch (c.formula) {
    case 'percent': {
      // rate * base, base limited to [floorBase, cap]
      const base = Math.min(annualBase, p.cap ?? Infinity);
      return (p.rate ?? 0) * Math.max(base, 0);
    }
    case 'percentAboveThreshold': {
      // rate * (min(base, cap) - threshold), not below 0
      const top = Math.min(annualBase, p.cap ?? Infinity);
      return (p.rate ?? 0) * Math.max(0, top - (p.threshold ?? 0));
    }
    case 'percentOfBand': {
      // rate * portion of base between "from" and "to"
      const top = Math.min(annualBase, p.to ?? Infinity);
      return (p.rate ?? 0) * Math.max(0, top - (p.from ?? 0));
    }
    case 'percentIfAtOrBelow': {
      // applies only when base <= eligibilityLimit (e.g., India ESI)
      if (annualBase <= p.eligibilityLimit) return (p.rate ?? 0) * annualBase;
      return 0;
    }
    case 'percentIfAbove': {
      if (annualBase > p.eligibilityAbove) {
        const top = Math.min(annualBase, p.cap ?? Infinity);
        return (p.rate ?? 0) * Math.max(0, top - (p.threshold ?? 0));
      }
      return 0;
    }
    case 'tieredBrackets': {
      // marginal brackets: [{upTo, rate}], last upTo may be null (no limit)
      let remaining = annualBase, lower = 0, total = 0;
      for (const b of p.brackets) {
        const upper = b.upTo ?? Infinity;
        const slice = Math.max(0, Math.min(annualBase, upper) - lower);
        total += slice * b.rate;
        lower = upper;
        if (annualBase <= upper) break;
      }
      return total;
    }
    case 'monthlyTableAnnualized': {
      // Philippines SSS: monthly salary -> monthly employer contribution from table
      const monthly = annualBase / 12;
      const row = p.rows.find(r => monthly <= r.maxMonthly) ?? p.rows[p.rows.length - 1];
      return row.employerMonthly * 12;
    }
    case 'monthlyFloorCeilingPercent': {
      // Philippines PhilHealth / Pag-IBIG: rate on monthly salary clamped to [floor, ceiling]
      const monthly = annualBase / 12;
      const base = clamp(monthly, p.floorMonthly ?? 0, p.ceilingMonthly ?? Infinity);
      return base * p.rate * 12;
    }
    case 'fixedMonthlyIfAbove': {
      const monthly = annualBase / 12;
      return monthly > p.aboveMonthly ? p.amountMonthly * 12 : 0;
    }
    case 'spainSolidarity': {
      // Employer share on annual pay above the annualised maximum base.
      const t = p.annualTiers; // [{upTo, rate}]
      let total = 0, lower = p.annualBase;
      for (const tier of t) {
        const upper = tier.upTo ?? Infinity;
        total += Math.max(0, Math.min(annualBase, upper) - lower) * tier.rate;
        lower = upper;
        if (annualBase <= upper) break;
      }
      return total;
    }
    case 'mexicoIMSS': {
      return mexicoEmployerCost(annualBase, p).total;
    }
    default:
      throw new Error('Unknown formula: ' + c.formula);
  }
}

/**
 * Mexico employer cost. annualBase = annual gross salary (sueldo), excluding aguinaldo.
 * SBC integrates aguinaldo (15 days) and vacation premium (25% of 12 days) for year-1 statutory minimums.
 */
export function mexicoEmployerCost(annualSalary, p) {
  const days = 365;
  const dailySalary = annualSalary / days;
  const integration = (days + p.aguinaldoDays + p.vacationDaysYear1 * p.vacationPremium) / days;
  let sbcDaily = dailySalary * integration;
  const floor = p.minWageDaily;
  const cap = p.sbcCapUMA * p.umaDaily;
  sbcDaily = clamp(sbcDaily, floor, cap);
  const uma = p.umaDaily;
  const sbcTimesUMA = sbcDaily / uma;

  // Cesantía y vejez bracket
  let cyvRate;
  if (dailySalary <= p.minWageDaily + 1e-9 && sbcDaily <= p.minWageDaily * integration + 1e-6) cyvRate = p.cyvBrackets[0].rate;
  // Determine bracket by SBC in UMA
  const brackets = p.cyvBrackets; // [{maxUMA: 1.5, rate}...] first entry is "1 SM" special; we handle SM separately below
  cyvRate = null;
  if (Math.abs(sbcDaily - floor) < 1e-6 && dailySalary <= floor) cyvRate = brackets[0].rate;
  if (cyvRate === null) {
    for (let i = 1; i < brackets.length; i++) {
      const b = brackets[i];
      if (b.maxUMA === null || sbcTimesUMA <= b.maxUMA + 1e-9) { cyvRate = b.rate; break; }
    }
  }
  if (cyvRate === null) cyvRate = brackets[brackets.length - 1].rate;
  // Workers earning exactly the minimum wage: SBC ~ 1.0493 SM. Statute row "1.00 SM" applies to SBC equal to minimum wage.
  if (Math.abs(dailySalary - floor) < 1e-6) cyvRate = brackets[0].rate;

  const lines = [
    { id: 'rt', name: 'Riesgos de trabajo (Clase I prima media)', annual: sbcDaily * days * p.rtClassI },
    { id: 'eym_fija', name: 'Enfermedades y maternidad — cuota fija (20.40% de UMA)', annual: uma * days * p.eymFixedUMA },
    { id: 'eym_exc', name: 'Enfermedades y maternidad — excedente sobre 3 UMA (1.10%)', annual: Math.max(0, sbcDaily - 3 * uma) * days * p.eymExcess },
    { id: 'eym_dinero', name: 'Enfermedades y maternidad — prestaciones en dinero (0.70%)', annual: sbcDaily * days * p.eymCash },
    { id: 'gmp', name: 'Gastos médicos de pensionados (1.05%)', annual: sbcDaily * days * p.gmp },
    { id: 'iv', name: 'Invalidez y vida (1.75%)', annual: sbcDaily * days * p.iv },
    { id: 'guarderias', name: 'Guarderías y prestaciones sociales (1.00%)', annual: sbcDaily * days * p.guarderias },
    { id: 'retiro', name: 'Retiro (2.00%)', annual: sbcDaily * days * p.retiro },
    { id: 'cyv', name: 'Cesantía en edad avanzada y vejez (' + (cyvRate * 100).toFixed(3) + '%, 2026 table)', annual: sbcDaily * days * cyvRate },
    { id: 'infonavit', name: 'INFONAVIT vivienda (5.00%)', annual: sbcDaily * days * p.infonavit },
  ];
  const aguinaldo = dailySalary * p.aguinaldoDays;
  const vacPremium = dailySalary * p.vacationDaysYear1 * p.vacationPremium;
  return { lines, total: lines.reduce((s, l) => s + l.annual, 0), sbcDaily, aguinaldo, vacPremium, cyvRate };
}

/** Mandatory extras (13th month, aguinaldo, etc.) expressed as fraction of annual salary. */
export function mandatoryExtras(ds, annualSalary) {
  return (ds.mandatoryExtras || []).map(x => ({ ...x, annual: annualSalary * x.fractionOfAnnualSalary }));
}

/**
 * Full employer cost result for a country or state dataset.
 * annualSalary = annual gross cash salary in local currency.
 */
export function computeEmployerCost(ds, annualSalary) {
  const salary = Math.max(0, Number(annualSalary) || 0);
  const extras = mandatoryExtras(ds, salary);
  const extrasTotal = extras.reduce((s, x) => s + x.annual, 0);
  let lines = [];
  let meta = {};
  if (ds.engine === 'mexico') {
    const mx = mexicoEmployerCost(salary, ds.mexicoParams);
    lines = mx.lines;
    meta = { sbcDaily: mx.sbcDaily, cyvRate: mx.cyvRate };
  } else {
    for (const c of ds.contributions) {
      if (c.optional) continue;
      // base: 'salary' or 'salaryPlusExtras' (Brazil charges on 13th salary & vacation)
      const base = c.base === 'salaryPlusExtras' ? salary + extrasTotal : salary;
      lines.push({ id: c.id, name: c.name, annual: computeComponent(c, base), rateLabel: c.rateLabel, base });
    }
  }
  const contributionsTotal = lines.reduce((s, l) => s + l.annual, 0);
  const totalCost = salary + extrasTotal + contributionsTotal;
  const burdenOnSalary = salary > 0 ? contributionsTotal / salary : 0;
  const totalUplift = salary > 0 ? (totalCost - salary) / salary : 0;
  return {
    salary, lines, extras, extrasTotal, contributionsTotal, totalCost,
    monthlyCost: totalCost / 12, burdenOnSalary, totalUplift, meta,
  };
}

/** Optional add-ons (e.g., Poland PPK) computed separately. */
export function computeOptional(ds, annualSalary) {
  return (ds.contributions || []).filter(c => c.optional).map(c => ({ id: c.id, name: c.name, annual: computeComponent(c, annualSalary) }));
}

/** US: compare W-2 employer cost vs 1099 contractor (same gross pay). */
export function computeW2vs1099(ds, annualSalary) {
  const w2 = computeEmployerCost(ds, annualSalary);
  return { w2, contractorCost: w2.salary, difference: w2.totalCost - w2.salary };
}

export function formatMoney(value, currency, locale = 'en-US', digits = 0) {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
  } catch {
    return currency + ' ' + Math.round(value).toLocaleString('en-US');
  }
}
