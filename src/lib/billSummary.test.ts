import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { billRows, billTotals, billsVsCosts } from './billSummary';

describe('bills summary', () => {
  const setup = () => {
    const s = seedState(undefined, '2026-11-08');
    const lease = s.leases.find((l) => l.id === 'l-maya')!;
    const unit = s.units.find((u) => u.id === lease.unitId)!;
    s.expenses = [{ id: 'e1', propertyId: unit.propertyId, date: '2026-10-05', amount: 20_000, vendor: 'Alectra Hydro', category: 'utilities', kind: 'current', scope: 'direct', createdAt: '' }];
    // A request: rent still owing (left out) and hydro $60 (paid $25).
    s.messages.push({ id: 'm1', kind: 'balance', tenantId: lease.tenantId, leaseId: lease.id, subject: '', body: '', status: 'sent', edited: false, createdAt: '2026-10-10T00:00:00Z', sentAt: '2026-10-10T00:00:00Z',
      bill: { number: '1', payBy: '2026-10-20', howToPay: 'x', lines: [{ label: 'Rent for October 2026', amount: 10_000 }, { label: 'Hydro (your share)', amount: 6_000 }], paid: { amount: 2_500, incomeIds: ['i1'], at: '' } } });
    s.income = [
      { id: 'i1', kind: 'bill', label: 'Hydro (your share)', amount: 2_500, date: '2026-10-15', method: 'etransfer', leaseId: lease.id, billMessageId: 'm1', source: 'manual', createdAt: '' },
      { id: 'i2', kind: 'parking', label: 'Parking', amount: 5_000, date: '2026-10-02', method: 'etransfer', leaseId: lease.id, source: 'manual', createdAt: '' },
    ];
    return { s, prop: unit.propertyId };
  };
  it('lists requests (without rent) and bill payments, with owed and paid', () => {
    const { s } = setup();
    const rows = billRows(s);
    const req = rows.find((r) => r.source === 'request')!;
    expect(req).toMatchObject({ what: 'Hydro (your share)', type: 'Hydro', amount: 6_000, paid: 2_500, owed: 3_500, status: 'Part paid' });
    expect(rows.find((r) => r.source === 'payment')).toMatchObject({ type: 'Parking', amount: 5_000, status: 'Paid' });
    expect(billTotals(rows)).toEqual({ billed: 11_000, paid: 7_500, owed: 3_500 });
  });
  it('taxes: utilities you paid against what tenants paid back; parking is not a bill paid back', () => {
    const { s, prop } = setup();
    const b = billsVsCosts(s, prop, '2026-01-01', '2026-12-31');
    expect(b.rows).toEqual([{ type: 'Hydro', paidByYou: 20_000, paidBack: 2_500, owed: 3_500, net: 17_500 }]);
  });
});
