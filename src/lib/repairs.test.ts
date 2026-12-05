import { describe, expect, it } from 'vitest';
import { defaultProfile, seedState } from '../data/seed';
import type { AppState, Repair } from '../data/types';
import { insuranceExpiring, openRepairs, portalAccess, repairStatusLine } from './repairs';

const state = (): AppState => seedState({ ...defaultProfile(), name: 'Alex Morgan' });
const repair = (x: Partial<Repair>): Repair => ({ id: 'r', tenantId: 't', leaseId: 'l', unitId: 'u', title: 'Tap', details: '', area: 'Kitchen', photos: [], urgency: 'soon', enterOk: true, availability: '', by: 'Jo', createdAt: '2026-11-01T10:00:00Z', status: 'new', history: [], ...x });

describe('tenant portal access', () => {
  it('is open while the lease runs, read-only for 12 months after moving out, then closed', () => {
    const s = state();
    const t = s.tenants[0];
    expect(portalAccess(s, t, '2026-12-05')).toBe('active');
    expect(portalAccess(s, { ...t, movedOut: '2026-11-30' }, '2026-12-05')).toBe('read-only');
    expect(portalAccess(s, { ...t, movedOut: '2026-11-30' }, '2027-11-01')).toBe('read-only');
    expect(portalAccess(s, { ...t, movedOut: '2026-11-30' }, '2028-01-01')).toBeNull();
    // Moving out later this month: still active until that day.
    expect(portalAccess(s, { ...t, movedOut: '2026-12-31' }, '2026-12-05')).toBe('active');
  });
  it('a tenant with no lease has no portal', () => {
    const s = state();
    expect(portalAccess(s, { ...s.tenants[0], id: 'nobody' }, '2026-12-05')).toBeNull();
  });
  it('a lease that ended (no move-out day) counts from its end date', () => {
    const s = state();
    const t = s.tenants[0];
    for (const l of s.leases) if (l.tenantId === t.id) l.end = '2026-06-30';
    expect(portalAccess(s, t, '2026-12-05')).toBe('read-only');
    expect(portalAccess(s, t, '2027-08-01')).toBeNull();
  });
});

describe('repairs', () => {
  it('waiting requests: urgent first, then the oldest', () => {
    const s = state();
    s.repairs = [repair({ id: 'a', createdAt: '2026-11-01T00:00:00Z' }), repair({ id: 'b', urgency: 'urgent', createdAt: '2026-11-05T00:00:00Z' }),
      repair({ id: 'c', status: 'done' }), repair({ id: 'd', urgency: 'whenever', createdAt: '2026-10-01T00:00:00Z' })];
    expect(openRepairs(s).map((r) => r.id)).toEqual(['b', 'a', 'd']);
  });
  it('says where a repair stands', () => {
    expect(repairStatusLine(repair({ status: 'scheduled', scheduledOn: '2026-12-10', scheduledTime: '09:00' }))).toBe('Scheduled for 2026-12-10 at 09:00');
    expect(repairStatusLine(repair({ status: 'done', doneOn: '2026-12-11' }))).toBe('Fixed on 2026-12-11');
    expect(repairStatusLine(repair({}))).toBe('Sent to your landlord');
  });
  it('insurance ending within 30 days, for tenants still living there', () => {
    const s = state();
    s.tenants[0].insurance = { fileId: 'f', fileName: 'p.pdf', expires: '2026-12-20', uploadedAt: '', by: 'Jo' };
    s.tenants[1].insurance = { fileId: 'f', fileName: 'p.pdf', expires: '2027-06-01', uploadedAt: '', by: 'Jo' };
    expect(insuranceExpiring(s, '2026-12-05').map((t) => t.id)).toEqual([s.tenants[0].id]);
  });
});
