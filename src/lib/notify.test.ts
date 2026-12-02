import { describe, expect, it } from 'vitest';
import { seedState } from '../data/seed';
import { balanceDraft, owedLines } from './templates';
import { rentalAddress } from './receiptData';
import { receiptPdf } from './receiptPdf';

describe('outstanding balance notice', () => {
  it('lists each month not paid in full, what was received and what is left', () => {
    const s = seedState(undefined, '2026-12-10');
    const lease = s.leases.find((l) => l.id === 'l-patel')!;
    s.payments = s.payments.filter((p) => !(p.leaseId === lease.id && p.period === '2026-12'));
    s.payments.push({ id: 'p-part', leaseId: lease.id, period: '2026-12', date: '2026-12-02', amount: 100000, method: 'etransfer', source: 'manual', createdAt: '2026-12-02T10:00:00Z' });
    const d = balanceDraft(s, lease, '2026-12-10');
    expect(d.total).toBe(45000);
    expect(d.subject).toBe('Outstanding balance on your rent: $450.00');
    expect(d.body).toContain('December 2026: rent $1,450.00, received $1,000.00, still owing $450.00');
    expect(d.body).toContain('Total outstanding: $450.00');
  });
  it('is empty when everything due is paid', () => {
    const s = seedState(undefined, '2026-12-10');
    const lease = s.leases.find((l) => l.id === 'l-maya')!;
    expect(owedLines(s, lease, '2026-12-10').length).toBe(0);
    expect(balanceDraft(s, lease, '2026-12-10').total).toBe(0);
  });
});

describe('receipts', () => {
  it('show the full rental address', () => {
    expect(rentalAddress({ address: '22 Faraday Gardens', city: 'Toronto', province: 'ON', postalCode: 'M1N 2Z1' }, 'Unit B')).toBe('Unit B, 22 Faraday Gardens, Toronto, ON M1N 2Z1');
    expect(rentalAddress({ address: '9 Oak St' }, '')).toBe('9 Oak St');
  });
  it('make a PDF with very long tenant names (wrapped, not cut off)', async () => {
    const pdf = await receiptPdf({ number: 1, issued: '2026-12-02', landlord: { name: 'Alex Morgan' }, tenant: 'Jordan Patel & Priya Patel & Alexandria Montgomery-Fitzgerald & Sam Okafor-Bell & Supercalifragilisticexpialidocious-Name',
      rental: 'Unit B, 22 Faraday Gardens, Toronto, ON M1N 2Z1', period: 'December 2026', amount: '$1,450.00', paidOn: '2026-12-01', method: 'Interac e-Transfer' });
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

describe('bills', () => {
  it('make a PDF the tenant can pay from', async () => {
    const { billPdf } = await import('./billPdf');
    const pdf = await billPdf({ number: '261202-1', issued: '2026-12-02', landlord: { name: 'Alex Morgan' }, tenant: 'Jordan Patel & Priya Patel', rental: 'Unit B, 48 Maple Ave, Hamilton, ON L8L 4R2',
      lines: [{ label: 'Rent for December 2026 (received $1,000.00 of $1,450.00)', amount: '$450.00' }, { label: 'Hydro (your share)', amount: '$62.40' }], total: '$512.40', payBy: '2026-12-09', howToPay: 'Interac e-Transfer to alex@morgan.ca.' });
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

describe('bill status', () => {
  it('is Unpaid, Part paid or Paid as payments come in', async () => {
    const { billLeft, billStatus } = await import('./bills');
    const m = { id: 'm1', kind: 'balance' as const, tenantId: 't', leaseId: 'l', subject: '', body: '', status: 'sent' as const, edited: true, createdAt: '',
      bill: { number: '1', lines: [{ label: 'Water', amount: 4000 }, { label: 'Hydro', amount: 6240 }], payBy: '2026-12-09', howToPay: 'e-Transfer' } };
    expect(billStatus(m)).toBe('Unpaid'); expect(billLeft(m)).toBe(10240);
    m.bill.paid = { amount: 4000, incomeIds: ['i1'], at: '' } as never;
    expect(billStatus(m)).toBe('Part paid'); expect(billLeft(m)).toBe(6240);
    m.bill.paid = { amount: 10240, incomeIds: ['i1', 'i2'], at: '' } as never;
    expect(billStatus(m)).toBe('Paid'); expect(billLeft(m)).toBe(0);
  });
});
