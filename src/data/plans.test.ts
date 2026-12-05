import { describe, expect, it } from 'vitest';
import { limitsFor, planFor, usage } from './plans';
import { emptyState, seedState } from './seed';
import { planImport } from '../lib/portfolioSheet';

describe('plans', () => {
  it('Free: 1 property, 2 units, no banks; old free accounts keep 2 properties; Plus 10 units; Pro everything', () => {
    expect(limitsFor('starter')).toEqual({ properties: 1, units: 2, banks: false });
    expect(limitsFor('starter', true)).toEqual({ properties: 2, units: Infinity, banks: false });
    expect(limitsFor('plus')).toEqual({ properties: Infinity, units: 10, banks: false });
    expect(limitsFor('landlord')).toEqual({ properties: Infinity, units: Infinity, banks: true });
  });
  it('picks the plan that covers the units (banks need Pro)', () => {
    expect(planFor(2)).toBe('starter');
    expect(planFor(3)).toBe('plus');
    expect(planFor(10)).toBe('plus');
    expect(planFor(11)).toBe('landlord');
    expect(planFor(1, true)).toBe('landlord');
  });
  it('counts units in active properties only', () => {
    const s = seedState();
    const u = usage(s);
    expect(u.properties).toBe(s.properties.filter((p) => !p.archived).length);
    const archived = { ...s, properties: s.properties.map((p, i) => (i === 0 ? { ...p, archived: true } : p)) };
    expect(usage(archived).units).toBeLessThan(u.units);
  });
  it('a spreadsheet import past the plan\'s units is stopped', () => {
    const free = emptyState(seedState().profile);
    const props = [['Nickname *', 'Street address *', 'City *', 'Province *'], ['A', '1 A St', 'Toronto', 'ON']];
    const units = [['Property nickname *', 'Unit *'], ['A', '1'], ['A', '2'], ['A', '3']];
    const plan = planImport(free, { Properties: props, Units: units }, { today: '2026-12-05', limits: limitsFor('starter'), uid: (p) => `${p}-${Math.random()}` });
    expect(plan.overLimit).toEqual({ what: 'units', have: 0, after: 3, allowed: 2 });
    expect(planImport(free, { Properties: props, Units: units }, { today: '2026-12-05', limits: limitsFor('plus'), uid: (p) => `${p}-${Math.random()}` }).overLimit).toBeUndefined();
  });
});
