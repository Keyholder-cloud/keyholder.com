import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { leaseLedger, monthlyDue, splitPaid, taxPack } from './finance';
import { billRows, billsVsCosts } from './billSummary';
import { receiptData } from './receiptData';

describe('fixed monthly charges on a lease', () => {
  const setup = () => {
    const s = seedState(undefined, '2026-11-20');
    const lease = s.leases.find((l) => l.id === 'l-maya')!;
    lease.charges = [{ id: 'c1', label: 'Utilities', kind: 'bill', amount: 15_000 }];
    s.payments = s.payments.filter((p) => !(p.leaseId === lease.id && p.period === '2026-11'));
    s.messages = s.messages.filter((m) => !(m.leaseId === lease.id && m.kind === 'receipt'));
    return { s, lease };
  };
  it('the month is due as rent plus charges; payments go to rent first', () => {
    const { lease } = setup();
    expect(monthlyDue(lease)).toBe(lease.rent + 15_000);
    expect(splitPaid(lease, monthlyDue(lease), lease.rent + 5_000)).toEqual({ rent: lease.rent, charges: [{ label: 'Utilities', kind: 'bill', due: 15_000, paid: 5_000 }] });
    expect(splitPaid(lease, monthlyDue(lease), 100_000).charges[0].paid).toBe(0);
  });
  it('a full payment: rent counts as rent, the charge as other income; Bills and the receipt show the split', () => {
    const { s, lease } = setup();
    s.payments.push({ id: 'p1', leaseId: lease.id, period: '2026-11', date: '2026-11-01', amount: monthlyDue(lease), method: 'etransfer', source: 'manual', createdAt: '' });
    const line = leaseLedger(lease, s.payments, '2026-11-20').find((l) => l.period === '2026-11')!;
    expect(line.state).toBe('paid');
    const prop = s.properties.find((p) => p.id === s.units.find((u) => u.id === lease.unitId)!.propertyId)!;
    const before = taxPack({ ...s, leases: s.leases.map((l) => (l.id === lease.id ? { ...l, charges: undefined } : l)) }, prop, 2026);
    const after = taxPack(s, prop, 2026);
    expect(after.otherIncome - before.otherIncome).toBeGreaterThanOrEqual(15_000);
    expect(after.grossRents + after.otherIncome).toBe(before.grossRents + before.otherIncome);
    const row = billRows(s, '2026-11-20').find((r) => r.source === 'charge' && r.what.includes('November'))!;
    expect(row).toMatchObject({ amount: 15_000, paid: 15_000, status: 'Paid', type: 'Other' });
    s.receipts.push({ id: 'r1', number: 9001, paymentId: 'p1', status: 'sent', createdAt: '', sentAt: '2026-11-01T00:00:00Z' });
    expect(receiptData(s, s.receipts.at(-1)!, '2026-11-20')!.note).toContain('Includes Utilities $150.00');
    expect(billsVsCosts(s, prop.id, '2026-01-01', '2026-12-31').total.paidBack).toBeGreaterThanOrEqual(15_000);
  });
});
