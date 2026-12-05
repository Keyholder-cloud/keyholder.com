import { describe, expect, it } from 'vitest';
import { emptyState, seedState } from '../data/seed';
import { planImport, portfolioRows, readUpload, workbook } from './portfolioSheet';

let n = 0;
const opts = (paidPlan = true) => ({ today: '2026-11-20', limits: paidPlan ? { properties: Infinity, units: Infinity } : { properties: 2, units: Infinity }, uid: (p: string) => `${p}-t${++n}` });
const fileOf = async (bytes: Uint8Array, name = 'x.xlsx') => new File([bytes as Uint8Array<ArrayBuffer>], name);

describe('spreadsheet onboarding', () => {
  it('download your portfolio, upload it back: nothing changes (payments already there are left out)', async () => {
    const s = seedState(undefined, '2026-11-20');
    const sheets = await readUpload(await fileOf(await workbook(portfolioRows(s), false)));
    expect(Object.keys(sheets)).toEqual(['Read me', 'Properties', 'Units', 'Tenants and leases', 'Rent received']);
    const plan = planImport(s, sheets, opts());
    expect(plan.skipped).toEqual([]);
    expect(plan.properties.length + plan.units.length + plan.tenancies.length + plan.payments.length).toBe(0);
    expect(plan.duplicates).toBe(s.payments.filter((p) => !p.voided).length);
  });

  it('a new landlord imports everything; the blank template\'s example rows are skipped', async () => {
    const s = seedState(undefined, '2026-11-20');
    const to = emptyState({ ...s.profile });
    const blank = planImport(to, await readUpload(await fileOf(await workbook({}, true))), opts());
    expect(blank.emptyFile).toBe(true);
    const plan = planImport(to, await readUpload(await fileOf(await workbook(portfolioRows(s), false))), opts());
    expect(plan.skipped).toEqual([]);
    expect(plan.properties.length).toBe(s.properties.filter((p) => !p.archived).length);
    expect(plan.units.length).toBe(s.units.length);
    expect(plan.tenancies.length).toBe(s.leases.length);
    expect(plan.payments.length).toBe(s.payments.filter((p) => !p.voided).length);
    expect(plan.properties.every((x) => x.isNew)).toBe(true);
  });

  it('bad rows are listed with their sheet and row, and skipped', () => {
    const s = emptyState(seedState().profile);
    const sheets = {
      Properties: [['Nickname *', 'Street address *', 'City *', 'Province *'], ['Oak', '1 Oak St', 'Toronto', 'ZZ'], ['Elm', '2 Elm St', 'Ottawa', 'ON']],
      Units: [['Property nickname *', 'Unit *', 'Rent (current or asking)'], ['Pine', 'A', '1000'], ['Elm', 'A', '1500']],
      'Tenants and leases': [['Property nickname *', 'Unit *', 'Tenant name(s) *', 'Rent *', 'Rent due day *', 'Lease start *'], ['Elm', 'A', 'Sam Lee', '1500', '40', '2025-01-01'], ['Elm', 'A', 'Ana Ruiz', '1500', '1', '2025-01-01']],
    };
    const plan = planImport(s, sheets, opts());
    expect(plan.skipped.map((x) => `${x.sheet} ${x.row}`)).toEqual(['Properties 2', 'Units 2', 'Tenants and leases 2']);
    expect(plan.skipped[0].text).toMatch(/Province "ZZ"/);
    expect(plan.properties.map((x) => x.prop.nickname)).toEqual(['Elm']);
    expect(plan.tenancies.map((x) => x.tenant.names[0])).toEqual(['Ana Ruiz']);
  });

  it('an update shows what changes; the free plan stops at its property limit', () => {
    const s = seedState(undefined, '2026-11-20');
    const maya = s.leases.find((l) => l.id === 'l-maya')!;
    const rows = portfolioRows(s);
    const t = rows.tenants.find((r) => r.names.startsWith('Maya'))!;
    t.rent = String(maya.rent / 100 + 50);
    const head = ['Property nickname *', 'Unit *', 'Room', 'Tenant name(s) *', 'Email(s)', 'Phone(s)', 'Rent *', 'Rent due day *', 'Lease start *'];
    const keys = ['property', 'unit', 'room', 'names', 'emails', 'phones', 'rent', 'dueDay', 'start'];
    const plan = planImport(s, { 'Tenants and leases': [head, keys.map((k) => t[k])] }, opts());
    expect(plan.tenancies).toHaveLength(1);
    expect(plan.tenancies[0].isNew).toBe(false);
    expect(plan.tenancies[0].changes).toContain('rent');
    const free = emptyState(seedState().profile);
    const props = [['Nickname *', 'Street address *', 'City *', 'Province *'], ['A', '1 A St', 'Toronto', 'ON'], ['B', '2 B St', 'Toronto', 'ON'], ['C', '3 C St', 'Toronto', 'ON']];
    expect(planImport(free, { Properties: props }, opts(false)).overLimit).toEqual({ what: 'properties', have: 0, after: 3, allowed: 2 });
    expect(planImport(free, { Properties: props }, opts(true)).overLimit).toBeUndefined();
  });
});
