import type { AppState, IncomeKind, Message } from '../data/types';
import { billTotal } from './billData';

// What a tenant may pay besides rent, and the bills sent to them (outstanding balance notices) still open.

export const BILL_TYPES: { label: string; kind: IncomeKind }[] = [
  { label: 'Hydro', kind: 'bill' }, { label: 'Water', kind: 'bill' }, { label: 'Gas', kind: 'bill' }, { label: 'Internet', kind: 'bill' },
  { label: 'Parking', kind: 'parking' }, { label: 'Laundry', kind: 'laundry' }, { label: 'Storage', kind: 'storage' },
  { label: 'NSF charge', kind: 'other' }, { label: 'Repair or damage', kind: 'other' }, { label: 'Key replacement', kind: 'other' }, { label: 'Other', kind: 'other' },
];

/** What is still owed on a bill sent to the tenant. */
export const billLeft = (m: Message) => (m.bill ? Math.max(0, billTotal(m.bill) - (m.bill.paid?.amount ?? 0)) : 0);
export const billStatus = (m: Message): 'Paid' | 'Part paid' | 'Unpaid' => (!m.bill ? 'Unpaid' : billLeft(m) <= 0 ? 'Paid' : (m.bill.paid?.amount ?? 0) > 0 ? 'Part paid' : 'Unpaid');

/** Bills sent to this lease's tenants (newest first). */
export const leaseBills = (state: AppState, leaseId: string) => state.messages.filter((m) => m.kind === 'balance' && m.bill && m.status === 'sent' && m.leaseId === leaseId).sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? ''));
/** Bills not paid in full yet. */
export const openBills = (state: AppState, leaseId: string) => leaseBills(state, leaseId).filter((m) => billLeft(m) > 0);

/** A bill's words for its income line: "Bill 261202-1 (Hydro (your share))". */
export function billLabel(m: Message) {
  const what = (m.bill?.lines ?? []).filter((l) => !/^Rent for /.test(l.label)).map((l) => l.label).join(', ');
  return `Bill ${m.bill?.number}${what ? ` · ${what}` : ''}`;
}
