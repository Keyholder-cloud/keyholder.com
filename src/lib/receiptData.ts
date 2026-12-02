import type { AppState, IncomeKind, Lease, Receipt } from '../data/types';
import { fmt } from './money';
import { fmtPeriod } from './dates';
import { leaseLedger, splitPaid } from './finance';
import type { ReceiptPdfData } from './receiptPdf';

// What a rent receipt says: one place, used by the email (the PDF the tenant gets) and the app's View, so the two match.

export const receiptMethod = (m?: string) => (m === 'etransfer' ? 'e-Transfer' : m === 'direct-deposit' ? 'Direct deposit' : m ? m[0].toUpperCase() + m.slice(1) : 'Not stated');

/** The receipt's details, as of `asOf` (the day it was sent, for a sent receipt). */
/** Other income, in plain words. */
export const INCOME_KINDS: { id: IncomeKind; label: string; icon: string }[] = [
  { id: 'bill', label: 'Bill share', icon: 'bolt' },
  { id: 'parking', label: 'Parking', icon: 'pin' },
  { id: 'laundry', label: 'Laundry', icon: 'drop' },
  { id: 'storage', label: 'Storage', icon: 'box' },
  { id: 'late-fee', label: 'Late fee', icon: 'clock' },
  { id: 'other', label: 'Other', icon: 'cash' },
  { id: 'deposit', label: "Last month's rent deposit", icon: 'key' },
];
export const incomeKindLabel = (k: IncomeKind) => INCOME_KINDS.find((x) => x.id === k)?.label ?? 'Other';

export function receiptData(state: AppState, r: Receipt, asOf: string): ReceiptPdfData | null {
  if (r.incomeId) return incomeReceiptData(state, r, asOf);
  const pay = state.payments.find((p) => p.id === r.paymentId);
  if (!pay) return r.snapshot ?? null;
  const lease = state.leases.find((l) => l.id === pay.leaseId);
  const tenant = state.tenants.find((t) => t.id === lease?.tenantId);
  const unit = state.units.find((u) => u.id === lease?.unitId);
  const prop = state.properties.find((p) => p.id === unit?.propertyId);
  const owner = state.profile.name || state.profile.account?.name || 'Your landlord';
  const email = state.profile.account?.email || state.profile.email || undefined;
  const room = unit ? (lease?.room ?? (/^[A-Z0-9]{1,3}$/i.test(unit.label) ? `Unit ${unit.label}` : unit.label)) : '';
  const line = lease && pay.period ? leaseLedger(lease, state.payments, asOf).find((x) => x.period === pay.period) : undefined;
  return {
    number: r.number, issued: (r.sentAt ?? asOf).slice(0, 10),
    landlord: { name: owner, email, phone: state.profile.phone },
    tenant: tenant?.names.join(' & ') ?? '—', rental: rentalAddress(prop, room),
    period: pay.period ? fmtPeriod(pay.period) : '—', amount: fmt(pay.amount), paidOn: pay.date, method: receiptMethod(pay.method),
    balance: line && line.paid < line.charge ? fmt(line.charge - line.paid) : undefined, note: [chargesNote(lease, line, pay.id), r.note].filter(Boolean).join(' · ') || undefined,
  };
}

/** Fixed monthly charges paid with this payment: "Includes Utilities $150.00 (rent $1,450.00)". */
function chargesNote(lease: Lease | undefined, line: ReturnType<typeof leaseLedger>[number] | undefined, payId: string): string | undefined {
  if (!lease?.charges?.length || !line) return undefined;
  const i = line.payments.findIndex((p) => p.id === payId);
  if (i < 0) return undefined;
  const before = line.payments.slice(0, i).reduce((a, p) => a + p.amount, 0);
  const now = before + line.payments[i].amount;
  const a = splitPaid(lease, line.charge, before, line.period), b = splitPaid(lease, line.charge, now, line.period);
  const parts = b.charges.map((c, k) => ({ label: c.label, amt: c.paid - a.charges[k].paid })).filter((x) => x.amt > 0);
  if (!parts.length) return undefined;
  return `Includes ${parts.map((x) => `${x.label} ${fmt(x.amt)}`).join(', ')} (rent ${fmt(b.rent - a.rent)})`;
}

/** A receipt for other income (a bill share, parking…): the same receipt, saying what the money was for. */
function incomeReceiptData(state: AppState, r: Receipt, asOf: string): ReceiptPdfData | null {
  const inc = (state.income ?? []).find((x) => x.id === r.incomeId);
  if (!inc) return r.snapshot ?? null;
  const lease = state.leases.find((l) => l.id === inc.leaseId);
  const tenant = state.tenants.find((t) => t.id === lease?.tenantId);
  const unit = state.units.find((u) => u.id === lease?.unitId);
  const prop = state.properties.find((p) => p.id === (unit?.propertyId ?? inc.propertyId));
  const owner = state.profile.name || state.profile.account?.name || 'Your landlord';
  const email = state.profile.account?.email || state.profile.email || undefined;
  const room = unit ? (lease?.room ?? (/^[A-Z0-9]{1,3}$/i.test(unit.label) ? `Unit ${unit.label}` : unit.label)) : '';
  const what = inc.kind === 'deposit' ? "Last month's rent (deposit)" : `${inc.label}${inc.kind === 'bill' && !/your share|^Bill /i.test(inc.label) ? ' (your share)' : ''}`;
  // A bill paid in several transfers: one receipt for the total, listing each transfer.
  const group = inc.groupId === inc.id ? (state.income ?? []).filter((x) => x.groupId === inc.id && !x.voided).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const total = group.length > 1 ? group.reduce((a, x) => a + x.amount, 0) : inc.amount;
  const transfers = group.length > 1 ? `Paid in ${group.length} transfers: ${group.map((x) => `${fmt(x.amount)} on ${new Date(`${x.date}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}`).join(' + ')}` : '';
  return {
    number: r.number, issued: (r.sentAt ?? asOf).slice(0, 10), title: inc.kind === 'deposit' ? 'DEPOSIT RECEIPT' : 'PAYMENT RECEIPT', forWhat: what, kindLabel: inc.kind === 'deposit' ? undefined : incomeKindLabel(inc.kind),
    landlord: { name: owner, email, phone: state.profile.phone },
    tenant: tenant?.names.join(' & ') ?? '—', rental: rentalAddress(prop, room),
    period: what, amount: fmt(total), paidOn: group.length > 1 ? group[group.length - 1].date : inc.date, method: receiptMethod(inc.method), note: [transfers, inc.note || r.note].filter(Boolean).join(' · ') || undefined,
  };
}

/** The full rental address on a receipt: "Unit B, 48 Maple Ave, Hamilton, ON L8L 4R2". */
export function rentalAddress(prop: { address: string; city?: string; province?: string; postalCode?: string } | undefined, room: string): string {
  if (!prop) return room || '—';
  const region = [prop.province, prop.postalCode].filter(Boolean).join(' ');
  return [room, prop.address, prop.city, region].map((x) => (x ?? '').trim()).filter(Boolean).join(', ');
}
