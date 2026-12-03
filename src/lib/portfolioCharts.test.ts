import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { netWorthMonthly, picture, portfolio, projectNetWorth, scopeState, spreadBill, valueOn } from './finance';

const today = '2026-11-20';
describe('portfolio charts', () => {
  it('projection starts at today\'s net worth and grows faster at higher price growth; the mortgage goes down', () => {
    const s = seedState(undefined, today);
    const pf = portfolio(s, today);
    const [p3, p5, p7] = [3, 5, 7].map((g) => projectNetWorth(s, today, 10, g));
    expect(p5).toHaveLength(11);
    expect(p5[0].yours).toBe(pf.yours);
    expect(p5[10].owed).toBeLessThan(p5[0].owed);
    expect(p3[10].yours).toBeLessThan(p5[10].yours);
    expect(p7[10].yours).toBeGreaterThan(p5[10].yours);
  });
  it('monthly history ends today at the same net worth', () => {
    const s = seedState(undefined, today);
    const h = netWorthMonthly(s, today, '2026-01-01');
    expect(h[h.length - 1].date).toBe(today);
    expect(h[h.length - 1].yours).toBe(portfolio(s, today).yours);
    expect(h.length).toBe(11);
  });
  it('picking properties keeps only their units, tenants, payments, costs and mortgages', () => {
    const s = seedState(undefined, today);
    const id = s.properties[0].id;
    const one = scopeState(s, [id]);
    expect(one.properties.map((p) => p.id)).toEqual([id]);
    expect(one.units.every((u) => u.propertyId === id)).toBe(true);
    expect(one.expenses.every((e) => e.propertyId === id)).toBe(true);
    expect(one.payments.every((p) => one.leases.some((l) => l.id === p.leaseId))).toBe(true);
    expect(scopeState(s, null)).toBe(s);
  });
  it('history values go in a straight line from what you paid to your estimate (no jump), marked as estimates', () => {
    const s = seedState(undefined, today);
    const p = s.properties[0];
    const est = s.valuations.find((v) => v.propertyId === p.id && v.source === 'owner')!;
    expect(valueOn(s, p, p.purchaseDate!)).toEqual({ v: p.purchasePrice, est: false });
    const mid = valueOn(s, p, '2022-08-31');
    expect(mid.est).toBe(true);
    expect(mid.v).toBeGreaterThan(p.purchasePrice!);
    expect(mid.v).toBeLessThan(est.likely);
    expect(valueOn(s, p, est.date)).toEqual({ v: est.likely, est: false });
    const h = netWorthMonthly(s, today, '2010-01-01');
    expect(h[0].date.slice(0, 7)).toBe(p.purchaseDate!.slice(0, 7));
    // No month moves by more than $10,000: the value rises gradually, the mortgage goes down by schedule.
    for (let i = 1; i < h.length; i++) expect(Math.abs(h[i].yours - h[i - 1].yours)).toBeLessThan(1_000_000);
    expect(h.filter((x) => x.est).every((x) => x.date < est.date)).toBe(true);
    expect(h[h.length - 1].yours).toBe(portfolio(s, today).yours);
  });
  it('bought in 2024, mortgage entered as "what I owe today": value from what you paid to your estimate, mortgage worked back from the payments', () => {
    const s = seedState(undefined, today);
    const p = { ...s.properties[0], purchaseDate: '2024-03-15', purchasePrice: 50_000_000, mortgageFree: false };
    const one = { ...s, properties: [p], valuations: [{ id: 'v', propertyId: p.id, date: '2026-10-01', source: 'owner' as const, low: 0, likely: 60_000_000, high: 0, confidence: 'low' as const }],
      mortgages: [{ ...s.mortgages[0], propertyId: p.id, principal: 38_000_000, startDate: '2026-11-01', ratePct: 4.5, amortYears: 25, frequency: 'monthly' as const, changes: [], prepayments: [], paymentOverride: undefined, originalAmount: undefined, originalDate: undefined }] };
    const h = netWorthMonthly(one, today, '2010-01-01');
    expect(h[0].date).toBe('2024-03-31');
    expect(h[0].value).toBeGreaterThan(50_000_000); expect(h[0].value).toBeLessThan(50_500_000);
    // Two and a half years of payments: owed more back then, going down every month.
    expect(h[0].owed).toBeGreaterThan(39_500_000);
    for (let i = 1; i < h.length; i++) { expect(h[i].owed).toBeLessThanOrEqual(h[i - 1].owed); expect(h[i].value).toBeGreaterThanOrEqual(h[i - 1].value); }
    expect(h.find((x) => x.date === '2026-09-30')!.est).toBe(true);
    expect(h[h.length - 1].yours).toBe(portfolio(one, today).yours);
  });
  it('smoothed months: rent in the month it is for, yearly insurance spread over the year; the year total is the same', () => {
    const s = seedState(undefined, today);
    const p = s.properties[0]; const l = s.leases.find((x) => s.units.some((u) => u.id === x.unitId && u.propertyId === p.id))!;
    const one = { ...s, payments: [{ id: 'x', leaseId: l.id, date: '2026-02-02', amount: 100_000, method: 'etransfer' as const, period: '2026-01', source: 'manual' as const, createdAt: '' }],
      expenses: [{ id: 'i', propertyId: p.id, date: '2026-01-10', amount: 120_000, vendor: 'Insurer', category: 'insurance' as const, kind: 'current' as const, scope: 'direct' as const, createdAt: '' }],
      mortgages: [], income: [] };
    expect(spreadBill(one, one.expenses[0])).toEqual({ from: '2026-01-10', to: '2027-01-09' });
    const jan = picture(one, '2026-01-01', '2026-01-31', { smooth: true }), feb = picture(one, '2026-02-01', '2026-02-28', { smooth: true });
    expect(jan.rentCollected).toBe(100_000); expect(feb.rentCollected).toBe(0);
    expect(picture(one, '2026-02-01', '2026-02-28').rentCollected).toBe(100_000); // cash, as for taxes
    expect(feb.opex).toBeGreaterThan(9_000); expect(feb.opex).toBeLessThan(10_000);
    expect(picture(one, '2026-01-10', '2027-01-09', { smooth: true }).opex).toBe(120_000);
    // Paid monthly: not spread.
    const monthly = { ...one, expenses: [0, 1, 2].map((k) => ({ ...one.expenses[0], id: `m${k}`, date: `2026-0${k + 1}-10`, amount: 10_000 })) };
    expect(spreadBill(monthly, monthly.expenses[0])).toBeNull();
  });
  it('projection: a rough mortgage (balance and monthly payment, no schedule) goes down each year as it is paid', () => {
    const s = seedState(undefined, today);
    const p = { ...s.properties[0], approxMortgageBalance: 40_000_000, approxMortgagePayment: 250_000, mortgageFree: false };
    const one = { ...s, properties: [p], mortgages: [] };
    const pr = projectNetWorth(one, today, 10, 5);
    expect(pr[0].owed).toBe(40_000_000);
    expect(pr[0].yours).toBe(portfolio(one, today).yours);
    for (let t = 1; t <= 10; t++) expect(pr[t].owed).toBeLessThan(pr[t - 1].owed);
    // $2,500 a month at 4.5% on $400,000: about $18,000 interest, so about $12,000-$12,500 off the first year.
    expect(40_000_000 - pr[1].owed).toBeGreaterThan(1_200_000); expect(40_000_000 - pr[1].owed).toBeLessThan(1_250_000);
    // No payment given: assumed paid off over 25 years, still going down.
    const noPay = projectNetWorth({ ...one, properties: [{ ...p, approxMortgagePayment: undefined }] }, today, 10, 5);
    expect(noPay[10].owed).toBeLessThan(noPay[0].owed);
  });
});
