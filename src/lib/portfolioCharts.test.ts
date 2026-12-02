import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { netWorthMonthly, portfolio, projectNetWorth, scopeState } from './finance';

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
});
