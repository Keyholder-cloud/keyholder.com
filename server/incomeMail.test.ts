import { describe, expect, it } from 'vitest';
import { seedState } from '../src/data/seed';
import { tenantMails } from './mails';

describe('receipt email for other income', () => {
  it('a bill share sends a payment receipt with the PDF, saying what it was for', () => {
    const s = seedState(undefined, '2026-11-08');
    const lease = s.leases.find((l) => l.id === 'l-maya')!;
    s.income = [{ id: 'inc-x', kind: 'bill', label: 'Enbridge Gas, October', amount: 6_000, date: '2026-11-02', method: 'etransfer', leaseId: lease.id, source: 'manual', createdAt: '2026-11-02T10:00:00Z' }];
    s.receipts.push({ id: 'r-x', number: 2001, paymentId: '', incomeId: 'inc-x', status: 'sent', createdAt: '2026-11-02T10:00:00Z', sentAt: '2026-11-02T10:00:00Z' });
    const m = { id: 'm-x', kind: 'receipt' as const, tenantId: lease.tenantId, leaseId: lease.id, period: '2026-11', receiptId: 'r-x', subject: 'Your payment receipt', body: '', status: 'sent' as const, edited: false, createdAt: '2026-11-02T10:00:00Z', sentAt: '2026-11-02T10:00:00Z' };
    const mails = tenantMails(s, m, 'acct-1');
    expect(mails.length).toBeGreaterThan(0);
    expect(mails[0].subject).toBe('Payment receipt #2001: Enbridge Gas, October (your share)');
    expect(mails[0].text).toContain('For: Bill share: Enbridge Gas, October (your share)');
    expect(mails[0].attachment).toMatchObject({ kind: 'receipt', filename: 'Payment receipt 2001.pdf' });
  });

  it('a shared lease gets one email to everyone, with the landlord copied', () => {
    const s = seedState(undefined, '2026-11-08');
    s.profile.email = 'landlord@landlord-e2e.ca';
    const lease = s.leases.find((l) => l.id === 'l-jordan') ?? s.leases[0];
    const t = s.tenants.find((x) => x.id === lease.tenantId)!;
    t.people = [{ name: 'Jordan Patel', email: 'jordan@tenant-e2e.ca', phone: '' }, { name: 'Priya Patel', email: 'priya@tenant-e2e.ca', phone: '' }];
    const m = { id: 'm-y', kind: 'reminder' as const, tenantId: t.id, leaseId: lease.id, period: '2026-11', subject: 'Rent for November', body: 'Hi, a friendly reminder.', status: 'sent' as const, edited: false, createdAt: '2026-11-05T10:00:00Z', sentAt: '2026-11-05T10:00:00Z' };
    const mails = tenantMails(s, m, 'acct-1');
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: 'jordan@tenant-e2e.ca', cc: 'landlord@landlord-e2e.ca', also: [{ email: 'priya@tenant-e2e.ca', name: 'Priya Patel' }] });
  });

  it('a bill request sends the bill PDF with the original bill file and the billing period', () => {
    const s = seedState(undefined, '2026-11-08');
    const lease = s.leases.find((l) => l.id === 'l-maya')!;
    const bill = { number: '261108-1', lines: [{ label: 'Hydro (your share)', amount: 6_240 }], payBy: '2026-11-15', howToPay: 'Interac e-Transfer.',
      period: { from: '2026-10-01', to: '2026-10-31' }, file: { id: '0b8f9c1e-1111-4222-8333-944455556666', name: 'hydro.xlsx' } };
    const m = { id: 'm-b', kind: 'balance' as const, bill, tenantId: lease.tenantId, leaseId: lease.id, subject: 'Bill 261108-1', body: 'Here is your bill.', status: 'sent' as const, edited: false, createdAt: '2026-11-08T10:00:00Z', sentAt: '2026-11-08T10:00:00Z' };
    const mails = tenantMails(s, m, 'acct-1');
    expect(mails[0].attachment).toMatchObject({ kind: 'bill', filename: 'Bill 261108-1.pdf', extraFileId: bill.file.id, bill: { period: bill.period } });
  });
});
