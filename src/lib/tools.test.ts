import { describe, expect, it } from 'vitest';
import { analyzeRental, balanceAfter, closingCosts, compareFixedVariable, graduated, irr, minDownPayment, monthlyPayment, mortgageInsurance, transferTax, type RentalInput } from './tools';

describe('mortgage basics', () => {
  it('monthly payment uses half-yearly compounding', () => {
    expect(monthlyPayment(400_000, 5, 25)).toBeCloseTo(2326.42, 1);
    expect(monthlyPayment(120_000, 0, 10)).toBe(1000);
  });
  it('balance falls to zero at the end of the amortization', () => {
    expect(balanceAfter(400_000, 5, 25, 300)).toBeLessThan(1);
    expect(balanceAfter(400_000, 5, 25, 0)).toBe(400_000);
  });
});

describe('land transfer tax', () => {
  it('graduated brackets tax each slice', () => expect(graduated(100, [[50, 1], [Infinity, 2]])).toBe(1.5));
  it('Ontario', () => {
    expect(transferTax('ON', 500_000).total).toBe(6475);
    // The $4,000 refund covers the whole tax up to about $368,000 (ontario.ca).
    expect(transferTax('ON', 368_000, { firstTime: true }).total).toBe(0);
    expect(transferTax('ON', 600_000, { firstTime: true }).total).toBe(8475 - 4000);
  });
  it('Toronto adds its own tax, with the April 2026 brackets', () => {
    expect(transferTax('ON', 500_000, { city: true }).total).toBe(6475 * 2);
    const to = graduated(3_500_000, [[55_000, 0.5], [250_000, 1], [400_000, 1.5], [2_000_000, 2], [3_000_000, 2.5], [4_000_000, 4.4]]);
    expect(to).toBe(275 + 1950 + 2250 + 32000 + 25000 + 22000);
    expect(transferTax('ON', 600_000, { city: true, firstTime: true }).total).toBe(8475 * 2 - 4000 - 4475);
  });
  it('BC, with the first time buyers’ exemption (gov.bc.ca table)', () => {
    expect(transferTax('BC', 550_000).total).toBe(9000);
    expect(transferTax('BC', 550_000, { firstTime: true }).total).toBe(1000);
    expect(transferTax('BC', 836_000, { firstTime: true }).total).toBe(7040);
    expect(transferTax('BC', 400_000, { firstTime: true }).total).toBe(0);
    expect(transferTax('BC', 4_000_000).total).toBe(2000 + 36000 + 60000 + 20000);
  });
  it('Quebec and Montréal (2026 brackets)', () => {
    expect(transferTax('QC', 600_000, { city: true }).total).toBe(314.5 + 2521 + 3559.5 + 954);
    expect(transferTax('QC', 400_000).total).toBe(314.5 + 2521 + 1275);
  });
  it('other provinces ask for the figure', () => expect(transferTax('AB', 500_000).covered).toBe(false));
});

describe('down payment and insurance', () => {
  it('minimum down payment', () => {
    expect(minDownPayment(400_000)).toBe(20_000);
    expect(minDownPayment(700_000)).toBe(45_000);
    expect(minDownPayment(1_500_000)).toBe(300_000);
  });
  it('premium by loan-to-value, sales tax in Ontario, surcharge over 25 years', () => {
    const a = mortgageInsurance(500_000, 25_000, 'ON');
    expect([a.ratePct, a.premium, a.salesTax]).toEqual([4, 19_000, 1520]);
    expect(mortgageInsurance(500_000, 50_000, 'AB').ratePct).toBe(3.1);
    expect(mortgageInsurance(500_000, 75_000, 'BC', 30).ratePct).toBe(3);
    expect(mortgageInsurance(500_000, 100_000, 'ON').needed).toBe(false);
    expect(mortgageInsurance(700_000, 35_000, 'ON').allowed).toBe(false);
  });
  it('closing costs add up', () => {
    const r = closingCosts({ prov: 'ON', city: false, firstTime: false, price: 500_000, down: 25_000, amortYears: 25, manualTax: 0, legal: 2000, inspection: 500, titleInsurance: 300, appraisal: 0, adjustments: 0, moving: 0 });
    expect(r.closingCosts).toBe(6475 + 1520 + 2800);
    expect(r.cashToClose).toBe(25_000 + 6475 + 1520 + 2800);
    expect(r.mortgage).toBe(475_000 + 19_000);
  });
});

describe('rental analysis', () => {
  const base: RentalInput = { price: 500_000, downPct: 20, ratePct: 5, amortYears: 25, closingCosts: 10_000, rent: 2800, otherIncome: 0, vacancyPct: 0, propertyTax: 4800, insurance: 1200, condoFees: 0, utilities: 0, maintenancePct: 0, managementPct: 0, reservePct: 0, appreciationPct: 0, rentGrowthPct: 0, costGrowthPct: 0, sellingPct: 0, years: 10 };
  it('monthly cash flow, cap rate and break-even rent', () => {
    const r = analyzeRental(base);
    expect(r.loan).toBe(400_000);
    expect(r.monthly.noi).toBe(2300);
    expect(r.capRatePct).toBe(5.52);
    expect(r.monthly.cashFlow).toBeCloseTo(2300 - 2326.42, 1);
    expect(r.breakEvenRent).toBeCloseTo(500 + 2326.42, 1);
    expect(r.years).toHaveLength(10);
  });
  it('break-even rent gives zero cash flow with vacancy and percentage costs', () => {
    const i = { ...base, vacancyPct: 5, maintenancePct: 5, managementPct: 8 };
    const r = analyzeRental(i);
    expect(analyzeRental({ ...i, rent: r.breakEvenRent }).monthly.cashFlow).toBeCloseTo(0, 1);
  });
  it('yearly return', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 6);
    expect(irr([-100, 0, 121])).toBeCloseTo(0.1, 6);
  });
});

describe('fixed or variable', () => {
  const i = { balance: 400_000, amortYears: 25, termYears: 5, fixedPct: 5, variablePct: 4.5 };
  it('flat rates: the lower variable rate costs less interest', () => {
    const r = compareFixedVariable(i, 0);
    const flat = r.scenarios.find((s) => s.id === 'flat')!;
    expect(flat.savings).toBeGreaterThan(0);
    expect(r.scenarios.find((s) => s.id === 'rise')!.savings).toBeLessThan(flat.savings);
  });
  it('break-even change makes both cost the same', () => {
    const r = compareFixedVariable(i, 0);
    expect(r.breakEven).not.toBeNull();
    const at = compareFixedVariable(i, r.breakEven!).scenarios.find((s) => s.id === 'custom')!;
    expect(Math.abs(at.savings)).toBeLessThan(50);
  });
  it('same rates cost the same', () => {
    const r = compareFixedVariable({ ...i, variablePct: 5 }, 0);
    expect(r.scenarios.find((s) => s.id === 'flat')!.savings).toBeCloseTo(0, 0);
    expect(r.triggerPct).toBeGreaterThan(5);
  });
});
