// The calculators' inputs and their written summary, shared by the web page (src/screens/Tools.tsx) and the
// server, which writes the "Email me this analysis" email itself from the same inputs (so the email can only
// ever hold Keyholder's own numbers and link, never text someone typed).

import {
  analyzeRental, closingCosts, compareFixedVariable, LTT_CITY, transferTax, type MarketRates,
} from './tools';

export type ToolId = 'rental' | 'fixed_variable' | 'closing';
type Values = Record<string, number | string | boolean>;

// The example each page opens with. -1 means "today's rate" (or "our estimate" for closing costs).
export const RENTAL_DEFAULTS = {
  price: 600000, prov: 'ON', city: false, closing: -1, downPct: 20, rate: -1, amort: 25,
  rent: 2800, other: 0, vacancy: 3, tax: 4200, ins: 1500, condo: 0, util: 0, maint: 5, mgmt: 0, reserve: 5,
  grow: 3, rentGrow: 2.5, costGrow: 2.5, sell: 5,
};
export const FV_DEFAULTS = { amount: 500000, amort: 25, term: 5, fixed: -1, variable: -1, guess: 0.5 };
export const CLOSING_DEFAULTS = { price: 700000, prov: 'ON', city: false, down: 140000, first: false, amort: 25, manual: 0, legal: 2000, inspect: 500, title: 300, appraise: 0, adjust: 1000, moving: 0 };

export const TOOL_PATHS: Record<ToolId, string> = {
  rental: '/tools/rental-property-calculator',
  fixed_variable: '/tools/fixed-vs-variable-mortgage',
  closing: '/tools/closing-costs-calculator',
};
const DEFAULTS: Record<ToolId, Values> = { rental: RENTAL_DEFAULTS, fixed_variable: FV_DEFAULTS, closing: CLOSING_DEFAULTS };
const PROVS = new Set(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);

/** The inputs in an address's query (?price=…&rent=…): known names only, numbers kept within sane limits. */
export function readValues<T extends Values>(defaults: T, search: string): T {
  const q = new URLSearchParams(search);
  const out = { ...defaults } as Values;
  for (const [k, d] of Object.entries(defaults)) {
    const raw = q.get(k);
    if (raw === null) continue;
    if (typeof d === 'number') { const n = Number(raw); if (Number.isFinite(n) && Math.abs(n) <= 1e9) out[k] = n; }
    else if (typeof d === 'boolean') out[k] = raw === '1' || raw === 'true';
    else if (k === 'prov') { if (PROVS.has(raw)) out[k] = raw; }
    else out[k] = raw.slice(0, 40);
  }
  return out as T;
}

/** The query for values that differ from the example ("" when nothing changed). */
export function writeValues(defaults: Values, v: Values): string {
  const q = new URLSearchParams();
  for (const [k, d] of Object.entries(defaults)) if (v[k] !== d) q.set(k, typeof v[k] === 'boolean' ? (v[k] ? '1' : '0') : String(v[k]));
  return q.toString();
}

// ---- Each calculator, worked out from its inputs (the page and the email both use these) ----
export function runRental(v: typeof RENTAL_DEFAULTS, rates: MarketRates) {
  const rate = v.rate >= 0 ? v.rate : rates.fixed5;
  const ltt = transferTax(v.prov, v.price, { city: v.city && !!LTT_CITY[v.prov] });
  const autoClosing = Math.round(ltt.total + 2500);
  const closing = v.closing >= 0 ? v.closing : autoClosing;
  const r = analyzeRental({
    price: v.price, downPct: v.downPct, ratePct: rate, amortYears: v.amort, closingCosts: closing,
    rent: v.rent, otherIncome: v.other, vacancyPct: v.vacancy, propertyTax: v.tax, insurance: v.ins, condoFees: v.condo, utilities: v.util,
    maintenancePct: v.maint, managementPct: v.mgmt, reservePct: v.reserve,
    appreciationPct: v.grow, rentGrowthPct: v.rentGrow, costGrowthPct: v.costGrow, sellingPct: v.sell, years: 10,
  });
  return { r, rate, ltt, autoClosing, closing };
}

export function runFixedVariable(v: typeof FV_DEFAULTS, rates: MarketRates) {
  const posted = v.term === 3 ? rates.fixed3 : v.term === 1 ? rates.fixed1 : rates.fixed5;
  const fixedPct = v.fixed >= 0 ? v.fixed : posted;
  const variablePct = v.variable >= 0 ? v.variable : rates.prime;
  const r = compareFixedVariable({ balance: v.amount, amortYears: v.amort, termYears: v.term, fixedPct, variablePct }, v.guess);
  return { r, fixedPct, variablePct, flat: r.scenarios.find((s) => s.id === 'flat')! };
}

export function runClosing(v: typeof CLOSING_DEFAULTS) {
  return closingCosts({
    prov: v.prov, city: v.city, firstTime: v.first, price: v.price, down: v.down, amortYears: v.amort,
    manualTax: v.manual, legal: v.legal, inspection: v.inspect, titleInsurance: v.title, appraisal: v.appraise, adjustments: v.adjust, moving: v.moving,
  });
}

// ---- The written summary ----
export const money = (n: number) => (Number.isFinite(n) ? `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-CA')}` : '—');
const pct = (n: number | null, d = 2) => (n === null || !Number.isFinite(n) ? '—' : `${Number(n.toFixed(d))}%`);

export interface ToolReport { tool: ToolId; subject: string; intro: string; inputs: [string, string][]; results: [string, string][]; path: string; query: string }

/** What the email says, from the calculator and the inputs in its address. */
export function toolReport(tool: ToolId, search: string, rates: MarketRates): ToolReport {
  const defaults = DEFAULTS[tool];
  const v = readValues(defaults, search);
  const query = writeValues(defaults, v);
  const path = TOOL_PATHS[tool];
  if (tool === 'rental') {
    const x = v as typeof RENTAL_DEFAULTS;
    const { r, rate, closing } = runRental(x, rates);
    return {
      tool, path, query, subject: `Your rental analysis: ${money(x.price)} property`,
      intro: 'Here are the numbers from Keyholder’s rental property calculator.',
      inputs: [['Price', money(x.price)], ['Rent', `${money(x.rent)} a month`], ['Down payment', `${pct(x.downPct, 1)} (${money(r.down)})`], ['Mortgage', `${pct(rate)} over ${x.amort} years`]],
      results: [
        ['Cash flow each month', money(r.monthly.cashFlow)], ['Cap rate', pct(r.capRatePct)], ['Cash-on-cash return', pct(r.cashOnCashPct)],
        ['Rent covers the mortgage', Number.isFinite(r.coverage) ? `${r.coverage.toFixed(2)}×` : '—'], ['Break-even rent', `${money(r.breakEvenRent)} a month`],
        ['Cash to buy it', `${money(r.cashIn)} (${money(closing)} closing costs)`], ['Profit after 10 years', money(r.profit)], ['Yearly return, 10 years', pct(r.annualReturnPct, 1)],
      ],
    };
  }
  if (tool === 'fixed_variable') {
    const x = v as typeof FV_DEFAULTS;
    const { r, fixedPct, variablePct, flat } = runFixedVariable(x, rates);
    const be = r.breakEven;
    return {
      tool, path, query, subject: `Fixed or variable: your ${money(x.amount)} mortgage`,
      intro: 'Here is the comparison from Keyholder’s fixed vs variable calculator.',
      inputs: [['Mortgage', money(x.amount)], ['Term', `${x.term} year${x.term === 1 ? '' : 's'}, ${x.amort} years left to pay`], ['Fixed rate', pct(fixedPct)], ['Variable rate', pct(variablePct)]],
      results: [
        ['Fixed payment', `${money(r.fixed.firstPayment)} a month`], ['Variable payment now', `${money(r.variablePayment)} a month`],
        ['Fixed interest', money(r.fixed.totalInterest)], ['Variable, rates stay', money(flat.variable.totalInterest)],
        ['If rates stay the same', Math.abs(flat.savings) < 1 ? 'Same cost' : `${flat.savings > 0 ? 'Variable' : 'Fixed'} saves ${money(Math.abs(flat.savings))}`],
        ['Break-even', be === null ? 'None within 15 points' : be >= 0 ? `Variable rate up ${be.toFixed(2)} points` : `Variable rate down ${Math.abs(be).toFixed(2)} points`],
        ['Trigger rate', pct(r.triggerPct)],
      ],
    };
  }
  const x = v as typeof CLOSING_DEFAULTS;
  const r = runClosing(x);
  return {
    tool, path, query, subject: `Your closing costs: ${money(x.price)} home`,
    intro: 'Here are the numbers from Keyholder’s closing costs calculator.',
    inputs: [['Price', money(x.price)], ['Down payment', money(Math.min(x.down, x.price))], ['Province', `${x.prov}${x.city && LTT_CITY[x.prov] ? `, ${LTT_CITY[x.prov]}` : ''}${x.first ? ', first-time buyer' : ''}`]],
    results: [
      ['Cash needed to close', money(r.cashToClose)], ['Land transfer tax', money(r.transferTax)],
      ...(r.insurance.needed && r.insurance.allowed ? [['Mortgage insurance', `${money(r.insurance.premium)} added to the loan`] as [string, string]] : []),
      ...(r.insurance.salesTax ? [['Tax on the insurance', money(r.insurance.salesTax)] as [string, string]] : []),
      ['All closing costs', money(r.closingCosts)], ['Mortgage', money(r.mortgage)],
    ],
  };
}
