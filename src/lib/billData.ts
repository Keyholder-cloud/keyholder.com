import type { AppState, Bill, Message } from '../data/types';
import { fmt } from './money';
import { rentalAddress } from './receiptData';
import type { BillPdfData } from './billPdf';

/** The bill PDF's content for an outstanding balance notice. */
export function billData(state: AppState, m: Message, issued: string): BillPdfData | null {
  if (!m.bill) return null;
  const lease = state.leases.find((l) => l.id === m.leaseId);
  const tenant = state.tenants.find((t) => t.id === m.tenantId);
  const unit = state.units.find((u) => u.id === lease?.unitId);
  const prop = state.properties.find((p) => p.id === unit?.propertyId);
  const room = unit ? (lease?.room ?? (/^[A-Z0-9]{1,3}$/i.test(unit.label) ? `Unit ${unit.label}` : unit.label)) : '';
  return {
    number: m.bill.number, issued,
    landlord: { name: state.profile.name || state.profile.account?.name || 'Your landlord', email: state.profile.account?.email || state.profile.email || undefined, phone: state.profile.phone },
    tenant: tenant?.names.join(' & ') ?? '—', rental: rentalAddress(prop, room),
    lines: m.bill.lines.map((l) => ({ label: l.label, amount: fmt(l.amount) })), total: fmt(billTotal(m.bill)), payBy: m.bill.payBy, howToPay: m.bill.howToPay, ...(m.bill.period ? { period: m.bill.period } : {}),
  };
}

export const billTotal = (b: Pick<Bill, 'lines'>) => b.lines.reduce((a, l) => a + l.amount, 0);
