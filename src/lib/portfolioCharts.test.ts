import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { netWorthMonthly, portfolio, projectNetWorth, scopeState, valueOn } from './finance';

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
});
