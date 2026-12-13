// Free calculators on the public website (keyholder.cloud/tools): should I buy this rental, fixed or
// variable, and closing costs. Plain dollars (not cents) and plain maths, so each one is easy to check.
// Canadian mortgages: rates are quoted with half-yearly compounding, and payments here are monthly.

import { periodicRate } from './finance';

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const num = (n: unknown, d = 0) => (typeof n === 'number' && Number.isFinite(n) ? n : d);

// ---------------------------------------------------------------------------------------------
// Today's rates. The server reads them from the Bank of Canada; these are the last known figures,
// used until (or if) that answer arrives.
// ---------------------------------------------------------------------------------------------
export interface MarketRates { prime: number; fixed5: number; fixed3: number; fixed1: number; policy: number; asOf: string; source: string }
export const RATES_SOURCE = 'Bank of Canada: prime rate and the big banks’ posted mortgage rates';
export const FALLBACK_RATES: MarketRates = { prime: 4.7, fixed5: 6.19, fixed3: 6.05, fixed1: 5.49, policy: 2.75, asOf: '2026-12-09', source: RATES_SOURCE };

// ---------------------------------------------------------------------------------------------
// Mortgage basics (monthly payments)
// ---------------------------------------------------------------------------------------------
/** The monthly rate for a yearly rate quoted with half-yearly compounding. */
export const monthlyRate = (annualPct: number) => periodicRate(annualPct, 12);

export function monthlyPayment(principal: number, annualPct: number, amortYears: number): number {
  const n = Math.round(amortYears * 12);
  if (principal <= 0 || n <= 0) return 0;
  const i = monthlyRate(annualPct);
  return i === 0 ? principal / n : (principal * i) / (1 - Math.pow(1 + i, -n));
}

/** What is still owed after `months` payments. */
export function balanceAfter(principal: number, annualPct: number, amortYears: number, months: number): number {
  const pay = monthlyPayment(principal, annualPct, amortYears);
  const i = monthlyRate(annualPct);
  let b = principal;
  for (let k = 0; k < months && b > 0; k++) b = b * (1 + i) - pay;
  return Math.max(0, b);
}

// ---------------------------------------------------------------------------------------------
// Land transfer tax (checked against the official pages in December 2026)
// ---------------------------------------------------------------------------------------------
type Bracket = [upTo: number, pct: number];
/** Tax on a price with graduated brackets: each rate applies only to the slice of the price in its bracket. */
export function graduated(price: number, brackets: Bracket[]): number {
  let tax = 0, from = 0;
  for (const [upTo, pct] of brackets) {
    if (price <= from) break;
    tax += (Math.min(price, upTo) - from) * pct / 100;
    from = upTo;
  }
  return round2(tax);
}

// Ontario (ontario.ca, Land Transfer Tax): the 2.5% bracket is for land with one or two single family residences.
const ON: Bracket[] = [[55_000, 0.5], [250_000, 1], [400_000, 1.5], [2_000_000, 2], [Infinity, 2.5]];
// Toronto MLTT (toronto.ca, rates as of April 1, 2026), for one or two single family residences.
const TORONTO: Bracket[] = [[55_000, 0.5], [250_000, 1], [400_000, 1.5], [2_000_000, 2], [3_000_000, 2.5], [4_000_000, 4.4], [5_000_000, 5.45], [10_000_000, 6.5], [20_000_000, 7.55], [Infinity, 8.6]];
// British Columbia (www2.gov.bc.ca, general property transfer tax), plus a further 2% on residential over $3M.
const BC: Bracket[] = [[200_000, 1], [2_000_000, 2], [Infinity, 3]];
// Quebec: the three brackets set by provincial law for 2026 (the same first three as Montréal's table).
const QC: Bracket[] = [[62_900, 0.5], [315_000, 1], [Infinity, 1.5]];
// Montréal (montreal.ca, 2026 brackets).
const MONTREAL: Bracket[] = [[62_900, 0.5], [315_000, 1], [552_300, 1.5], [1_104_700, 2], [2_136_500, 2.5], [3_113_000, 3.5], [Infinity, 4]];

export const PROVINCE_NAMES: Record<string, string> = {
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia',
  NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon',
};
/** Provinces where the tool works the tax out; anywhere else, the buyer types their own figure. */
export const LTT_COVERED = ['ON', 'BC', 'QC'] as const;
/** The city with its own extra tax, by province. */
export const LTT_CITY: Record<string, string> = { ON: 'Toronto', QC: 'Montréal' };
export const LTT_SOURCES: Record<string, string> = {
  ON: 'ontario.ca (Land Transfer Tax) and toronto.ca (Municipal Land Transfer Tax, rates as of April 1, 2026)',
  BC: 'gov.bc.ca (Property transfer tax and the first time home buyers’ exemption)',
  QC: 'montreal.ca (2026 brackets). Outside Montréal, cities may charge more above the third bracket.',
};

export interface TransferTax { lines: { label: string; amount: number }[]; total: number; covered: boolean; note?: string }

/**
 * Land transfer tax for a home in a province (and the city with its own tax), less the first-time buyer
 * refund or exemption where the buyer will live in the home.
 */
export function transferTax(prov: string, price: number, opts: { city?: boolean; firstTime?: boolean } = {}): TransferTax {
  const p = Math.max(0, num(price));
  const lines: TransferTax['lines'] = [];
  if (prov === 'ON') {
    const on = graduated(p, ON);
    lines.push({ label: 'Ontario land transfer tax', amount: on });
    if (opts.firstTime) lines.push({ label: 'Ontario first-time buyer refund', amount: -Math.min(on, 4_000) });
    if (opts.city) {
      const to = graduated(p, TORONTO);
      lines.push({ label: 'Toronto land transfer tax', amount: to });
      if (opts.firstTime) lines.push({ label: 'Toronto first-time buyer rebate', amount: -Math.min(to, 4_475) });
    }
  } else if (prov === 'BC') {
    const bc = round2(graduated(p, BC) + Math.max(0, p - 3_000_000) * 0.02);
    lines.push({ label: 'BC property transfer tax', amount: bc });
    if (opts.firstTime) {
      const ex = p <= 500_000 ? bc : p <= 835_000 ? 8_000 : p < 860_000 ? round2(8_000 * (860_000 - p) / 25_000) : 0;
      if (ex > 0) lines.push({ label: 'First time home buyers’ exemption', amount: -Math.min(bc, ex) });
    }
  } else if (prov === 'QC') {
    lines.push({ label: opts.city ? 'Montréal welcome tax (transfer duties)' : 'Welcome tax (transfer duties)', amount: graduated(p, opts.city ? MONTREAL : QC) });
  } else {
    return { lines: [], total: 0, covered: false, note: `We don’t work this out for ${PROVINCE_NAMES[prov] ?? 'this province'} yet. Enter the transfer tax or registration fees from your lawyer or your province’s website.` };
  }
  return { lines, total: round2(Math.max(0, lines.reduce((a, l) => a + l.amount, 0))), covered: true };
}

// ---------------------------------------------------------------------------------------------
// Down payment and mortgage default insurance (CMHC's premium schedule for owner-occupied homes)
// ---------------------------------------------------------------------------------------------
/** The insured price limit; at or above it the minimum down payment is 20%. */
export const INSURED_PRICE_LIMIT = 1_500_000;
/** Sales tax on the premium, paid in cash at closing (CMHC: currently Ontario, Quebec and Saskatchewan). */
export const PREMIUM_SALES_TAX: Record<string, number> = { ON: 8, QC: 9, SK: 6 };

/** The smallest down payment allowed: 5% of the first $500,000, 10% of the rest; 20% from the insured limit. */
export function minDownPayment(price: number): number {
  const p = Math.max(0, num(price));
  if (p >= INSURED_PRICE_LIMIT) return round2(p * 0.2);
  return round2(Math.min(p, 500_000) * 0.05 + Math.max(0, p - 500_000) * 0.1);
}

export interface Insurance { needed: boolean; allowed: boolean; ratePct: number; premium: number; salesTax: number; reason?: string }

/** The insurance premium when the down payment is under 20% (added to the mortgage; its sales tax is paid in cash). */
export function mortgageInsurance(price: number, down: number, prov: string, amortYears = 25): Insurance {
  const p = Math.max(0, num(price)), d = clamp(num(down), 0, p);
  const loan = p - d;
  if (p <= 0 || d >= p * 0.2) return { needed: false, allowed: true, ratePct: 0, premium: 0, salesTax: 0 };
  if (p >= INSURED_PRICE_LIMIT) return { needed: true, allowed: false, ratePct: 0, premium: 0, salesTax: 0, reason: 'At $1.5 million or more, the down payment must be at least 20%.' };
  if (d < minDownPayment(p)) return { needed: true, allowed: false, ratePct: 0, premium: 0, salesTax: 0, reason: `The smallest down payment for this price is $${Math.ceil(minDownPayment(p)).toLocaleString('en-CA')}.` };
  const ltv = loan / p;
  const base = ltv <= 0.85 ? 2.8 : ltv <= 0.9 ? 3.1 : 4.0;
  const ratePct = round2(base + (amortYears > 25 ? 0.2 : 0));
  const premium = round2(loan * ratePct / 100);
  return { needed: true, allowed: true, ratePct, premium, salesTax: round2(premium * (PREMIUM_SALES_TAX[prov] ?? 0) / 100) };
}

// ---------------------------------------------------------------------------------------------
// Closing costs
// ---------------------------------------------------------------------------------------------
export interface ClosingInput {
  prov: string; city: boolean; firstTime: boolean; price: number; down: number; amortYears: number;
  manualTax: number; legal: number; inspection: number; titleInsurance: number; appraisal: number; adjustments: number; moving: number;
}
export interface ClosingResult {
  tax: TransferTax; transferTax: number; insurance: Insurance; others: { label: string; amount: number }[];
  closingCosts: number; cashToClose: number; mortgage: number; minDown: number;
}

export function closingCosts(i: ClosingInput): ClosingResult {
  const tax = transferTax(i.prov, i.price, { city: i.city && !!LTT_CITY[i.prov], firstTime: i.firstTime });
  const tt = tax.covered ? tax.total : Math.max(0, num(i.manualTax));
  const insurance = mortgageInsurance(i.price, i.down, i.prov, i.amortYears);
  const others = [
    { label: 'Lawyer or notary, with their costs', amount: i.legal },
    { label: 'Home inspection', amount: i.inspection },
    { label: 'Title insurance', amount: i.titleInsurance },
    { label: 'Appraisal', amount: i.appraisal },
    { label: 'Property tax and utility adjustments', amount: i.adjustments },
    { label: 'Moving and other', amount: i.moving },
  ].map((o) => ({ ...o, amount: Math.max(0, num(o.amount)) }));
  const closing = round2(tt + insurance.salesTax + others.reduce((a, o) => a + o.amount, 0));
  const down = clamp(num(i.down), 0, Math.max(0, i.price));
  return {
    tax, transferTax: tt, insurance, others, closingCosts: closing,
    cashToClose: round2(down + closing),
    mortgage: round2(Math.max(0, i.price - down) + (insurance.allowed ? insurance.premium : 0)),
    minDown: minDownPayment(i.price),
  };
}

// ---------------------------------------------------------------------------------------------
// Should I buy this rental?
// ---------------------------------------------------------------------------------------------
export interface RentalInput {
  price: number; downPct: number; ratePct: number; amortYears: number; closingCosts: number;
  rent: number; otherIncome: number; vacancyPct: number;
  propertyTax: number; insurance: number; condoFees: number; utilities: number;
  maintenancePct: number; managementPct: number; reservePct: number;
  appreciationPct: number; rentGrowthPct: number; costGrowthPct: number; sellingPct: number; years: number;
}

export interface RentalYear { year: number; value: number; owed: number; equity: number; cashFlow: number; cumulative: number }
export interface RentalResult {
  down: number; loan: number; payment: number; cashIn: number;
  monthly: { income: number; vacancy: number; operating: number; noi: number; mortgage: number; cashFlow: number };
  capRatePct: number; cashOnCashPct: number; coverage: number; breakEvenRent: number;
  years: RentalYear[]; saleProceeds: number; profit: number; annualReturnPct: number | null;
}

/** Yearly return (internal rate of return) of cash flows at years 0, 1, 2…; null when there is none. */
export function irr(flows: number[]): number | null {
  const npv = (r: number) => flows.reduce((a, f, t) => a + f / Math.pow(1 + r, t), 0);
  let lo = -0.99, hi = 1;
  if (Math.sign(npv(lo)) === Math.sign(npv(hi))) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (Math.sign(npv(mid)) === Math.sign(npv(lo))) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function analyzeRental(i: RentalInput): RentalResult {
  const price = Math.max(0, num(i.price));
  const down = round2(price * clamp(num(i.downPct), 0, 100) / 100);
  const loan = price - down;
  const payment = monthlyPayment(loan, num(i.ratePct), num(i.amortYears, 25));
  const cashIn = down + Math.max(0, num(i.closingCosts));
  const pctCosts = (num(i.maintenancePct) + num(i.managementPct) + num(i.reservePct)) / 100;
  const vac = clamp(num(i.vacancyPct), 0, 100) / 100;
  const fixed = (num(i.propertyTax) + num(i.insurance)) / 12 + num(i.condoFees) + num(i.utilities);

  const month = (rent: number, other: number, fixedCosts: number) => {
    const gross = rent + other;
    const vacancy = gross * vac;
    const collected = gross - vacancy;
    const operating = fixedCosts + collected * pctCosts;
    return { income: gross, vacancy, operating, noi: collected - operating };
  };
  const m1 = month(num(i.rent), num(i.otherIncome), fixed);
  const monthly = { ...m1, mortgage: payment, cashFlow: m1.noi - payment };

  // Rent that makes the monthly cash flow zero.
  const keep = (1 - vac) * (1 - pctCosts);
  const breakEvenRent = keep > 0 ? Math.max(0, (fixed + payment) / keep - num(i.otherIncome)) : Infinity;

  // Year by year: rent, costs and value grow; the mortgage is assumed to renew at the same rate.
  const years: RentalYear[] = [];
  const n = clamp(Math.round(num(i.years, 10)), 1, 30);
  let cumulative = 0;
  const flows = [-cashIn];
  for (let y = 1; y <= n; y++) {
    const g = (pct: number) => Math.pow(1 + num(pct) / 100, y - 1);
    const m = month(num(i.rent) * g(i.rentGrowthPct), num(i.otherIncome) * g(i.rentGrowthPct), fixed * g(i.costGrowthPct));
    const cashFlow = (m.noi - payment) * 12;
    cumulative += cashFlow;
    const value = price * Math.pow(1 + num(i.appreciationPct) / 100, y);
    const owed = balanceAfter(loan, num(i.ratePct), num(i.amortYears, 25), y * 12);
    years.push({ year: y, value: round2(value), owed: round2(owed), equity: round2(value - owed), cashFlow: round2(cashFlow), cumulative: round2(cumulative) });
    flows.push(cashFlow);
  }
  const last = years[years.length - 1];
  const saleProceeds = round2(last.value * (1 - num(i.sellingPct) / 100) - last.owed);
  flows[flows.length - 1] += saleProceeds;
  const r = irr(flows);
  return {
    down, loan: round2(loan), payment: round2(payment), cashIn: round2(cashIn), monthly,
    capRatePct: price > 0 ? round2((m1.noi * 12 / price) * 100) : 0,
    cashOnCashPct: cashIn > 0 ? round2((monthly.cashFlow * 12 / cashIn) * 100) : 0,
    coverage: payment > 0 ? round2(m1.noi / payment) : Infinity,
    breakEvenRent: round2(breakEvenRent),
    years, saleProceeds, profit: round2(saleProceeds + last.cumulative - cashIn),
    annualReturnPct: r === null ? null : round2(r * 100),
  };
}

// ---------------------------------------------------------------------------------------------
// Fixed or variable?
// ---------------------------------------------------------------------------------------------
export interface TermResult { totalInterest: number; totalPaid: number; endBalance: number; firstPayment: number; lowPayment: number; highPayment: number }

/**
 * One term, month by month. `rateFor(month)` gives the yearly rate in that month. A variable mortgage with an
 * adjustable payment has its payment worked out again whenever the rate changes, over the time left.
 */
export function runTerm(balance: number, amortYears: number, termYears: number, rateFor: (m: number) => number, adjustPayment: boolean): TermResult {
  const months = Math.round(termYears * 12);
  let b = balance, rate = rateFor(0), pay = monthlyPayment(b, rate, amortYears);
  let interest = 0, paid = 0, low = pay, high = pay;
  const first = pay;
  for (let m = 0; m < months && b > 0; m++) {
    const r = rateFor(m);
    if (r !== rate) { rate = r; if (adjustPayment) pay = monthlyPayment(b, rate, amortYears - m / 12); }
    const int = b * monthlyRate(rate);
    const p = Math.min(pay, b + int);
    interest += int; paid += p; b = b + int - p;
    low = Math.min(low, pay); high = Math.max(high, pay);
  }
  return { totalInterest: round2(interest), totalPaid: round2(paid), endBalance: round2(Math.max(0, b)), firstPayment: round2(first), lowPayment: round2(low), highPayment: round2(high) };
}

/** How the variable rate moves: half the change in the first year, all of it from the second year on. */
export const rampedRate = (startPct: number, changePct: number) => (m: number) => Math.max(0, startPct + (m < 12 ? changePct / 2 : changePct));

export interface FixedVariableInput { balance: number; amortYears: number; termYears: number; fixedPct: number; variablePct: number }
export interface Scenario { id: 'fall' | 'flat' | 'rise' | 'custom'; label: string; changePct: number; variable: TermResult; savings: number }

export function compareFixedVariable(i: FixedVariableInput, customChange: number) {
  const fixed = runTerm(i.balance, i.amortYears, i.termYears, () => i.fixedPct, false);
  const run = (change: number) => runTerm(i.balance, i.amortYears, i.termYears, rampedRate(i.variablePct, change), true);
  const make = (id: Scenario['id'], label: string, change: number): Scenario => {
    const variable = run(change);
    return { id, label, changePct: change, variable, savings: round2(fixed.totalInterest - variable.totalInterest) };
  };
  const scenarios = [
    make('fall', 'Rates fall 1 point', -1),
    make('flat', 'Rates stay the same', 0),
    make('rise', 'Rates rise 1 point', 1),
    make('custom', 'Your guess', customChange),
  ];
  // The change in the variable rate (reached by year 2) at which both cost the same interest.
  let lo = -15, hi = 15;
  const diff = (c: number) => run(c).totalInterest - fixed.totalInterest;
  let breakEven: number | null = null;
  if (Math.sign(diff(lo)) !== Math.sign(diff(hi))) {
    for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (Math.sign(diff(mid)) === Math.sign(diff(lo))) lo = mid; else hi = mid; }
    breakEven = round2((lo + hi) / 2);
  }
  // With a fixed payment, the rate at which the payment only just covers the interest.
  const pay = monthlyPayment(i.balance, i.variablePct, i.amortYears);
  const triggerPct = i.balance > 0 ? round2(200 * (Math.pow(1 + pay / i.balance, 6) - 1)) : 0;
  return { fixed, scenarios, breakEven, triggerPct, variablePayment: round2(pay) };
}
