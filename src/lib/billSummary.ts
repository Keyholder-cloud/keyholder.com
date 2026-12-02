import type { AppState, Expense, Income } from '../data/types';
import { incomeKindLabel } from './receiptData';
import { chargesPaid, leaseLedger, rentalPortion, splitPaid } from './finance';
import { fmtPeriod } from './dates';

// Bills: what tenants were asked to pay (payment requests) and what they paid that was not rent (a utility share,
// parking, an NSF charge…). Rent still owing on a request is rent, so it is left out here.

export const BILL_TYPES_SUMMARY = ['Hydro', 'Water', 'Gas', 'Internet', 'Other'] as const;
export type BillType = (typeof BILL_TYPES_SUMMARY)[number] | string;

/** The kind of bill from its words: Hydro, Water, Gas, Internet, or the income kind (Parking, Laundry…), else Other. */
export function billTypeOf(words: string, kind?: Income['kind']): BillType {
  const w = words.toLowerCase();
  if (/hydro|electric|power/.test(w)) return 'Hydro';
  if (/water|sewer/.test(w)) return 'Water';
  if (/\bgas\b|enbridge|heating fuel/.test(w)) return 'Gas';
  if (/internet|wifi|wi-fi|cable/.test(w)) return 'Internet';
  if (kind && kind !== 'bill' && kind !== 'other') return incomeKindLabel(kind);
  return 'Other';
}
/** The utility types a landlord pays and tenants pay back (Hydro, Water, Gas, Internet, Other). */
const utilityType = (t: BillType) => (['Hydro', 'Water', 'Gas', 'Internet'].includes(t) ? t : 'Other');

export interface BillRow {
  id: string;
  /** A payment request sent (may be owed), or a bill payment received with no request. */
  source: 'request' | 'payment' | 'charge';
  what: string;
  type: BillType;
  leaseId: string;
  tenantId: string;
  tenant: string;
  place: string;
  /** Sent (a request) or paid (a payment). */
  date: string;
  period?: { from: string; to: string };
  amount: number;
  paid: number;
  owed: number;
  status: 'Paid' | 'Part paid' | 'Unpaid';
  messageId?: string;
  incomeId?: string;
}

function placeOf(state: AppState, leaseId: string) {
  const l = state.leases.find((x) => x.id === leaseId);
  const u = state.units.find((x) => x.id === l?.unitId);
  const p = state.properties.find((x) => x.id === u?.propertyId);
  return { l, u, p, place: `${l?.room ?? (u ? `Unit ${u.label}` : '')}${p ? ` · ${p.nickname}` : ''}` };
}

/** Every bill, newest first: payment requests (their non-rent part) and bill payments that had no request. */
export function billRows(state: AppState, today = new Date().toISOString().slice(0, 10)): BillRow[] {
  const rows: BillRow[] = [];
  // Fixed monthly charges on a lease (paid with the rent): one row per charge per month that has come due.
  for (const lease of state.leases) {
    if (!lease.charges?.length) continue;
    const { place } = placeOf(state, lease.id);
    const t = state.tenants.find((x) => x.id === lease.tenantId);
    for (const l of leaseLedger(lease, state.payments, today)) {
      if (l.due > today) continue;
      const split = splitPaid(lease, l.charge, l.before ? l.charge : l.paid, l.period);
      split.charges.forEach((c, i) => {
        if (!c.due) return;
        rows.push({ id: `fx-${lease.id}-${l.period}-${i}`, source: 'charge', what: `${c.label} · ${fmtPeriod(l.period)}`, type: billTypeOf(c.label, c.kind), leaseId: lease.id, tenantId: t?.id ?? '', tenant: t?.names.join(' & ') ?? '—', place,
          date: l.due, amount: c.due, paid: c.paid, owed: c.due - c.paid, status: c.paid >= c.due ? 'Paid' : c.paid > 0 ? 'Part paid' : 'Unpaid' });
      });
    }
  }
  for (const m of state.messages) {
    if (m.kind !== 'balance' || !m.bill || m.status !== 'sent') continue;
    const lines = m.bill.lines.filter((x) => !/^Rent for /.test(x.label));
    const amount = lines.reduce((a, x) => a + x.amount, 0);
    if (amount <= 0) continue;
    const { l, place } = placeOf(state, m.leaseId);
    const t = state.tenants.find((x) => x.id === (l?.tenantId ?? m.tenantId));
    // What came in on a request is bill money (rent shortfalls are paid as rent), so it counts toward the bill.
    const paid = Math.min(amount, m.bill.paid?.amount ?? 0);
    const what = lines.map((x) => x.label).join(', ');
    rows.push({ id: m.id, source: 'request', what, type: billTypeOf(what), leaseId: m.leaseId, tenantId: t?.id ?? m.tenantId, tenant: t?.names.join(' & ') ?? '—', place,
      date: (m.sentAt ?? m.createdAt).slice(0, 10), ...(m.bill.period ? { period: m.bill.period } : {}), amount, paid, owed: amount - paid,
      status: paid >= amount ? 'Paid' : paid > 0 ? 'Part paid' : 'Unpaid', messageId: m.id });
  }
  // Bill payments with no request (logged from Mark paid, a credit, or Add other income), one per bill (transfers grouped).
  const loose = (state.income ?? []).filter((i) => i.leaseId && !i.voided && i.kind !== 'deposit' && !i.billMessageId);
  for (const h of loose.filter((i) => !i.groupId || i.groupId === i.id)) {
    const parts = h.groupId ? loose.filter((x) => x.groupId === h.id) : [h];
    const amount = parts.reduce((a, x) => a + x.amount, 0);
    const { l, place } = placeOf(state, h.leaseId!);
    const t = state.tenants.find((x) => x.id === l?.tenantId);
    rows.push({ id: h.id, source: 'payment', what: h.label, type: billTypeOf(h.label, h.kind), leaseId: h.leaseId!, tenantId: t?.id ?? '', tenant: t?.names.join(' & ') ?? '—', place,
      date: parts.map((x) => x.date).sort().slice(-1)[0] ?? h.date, amount, paid: amount, owed: 0, status: 'Paid', incomeId: h.id });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

export function billTotals(rows: BillRow[]) {
  return { billed: rows.reduce((a, r) => a + r.amount, 0), paid: rows.reduce((a, r) => a + r.paid, 0), owed: rows.reduce((a, r) => a + r.owed, 0) };
}

/** For taxes: per utility type, what the landlord paid (utility expenses, rental share), what tenants paid back, what is still owed. */
export function billsVsCosts(state: AppState, propertyId: string, from: string, to: string) {
  const prop = state.properties.find((p) => p.id === propertyId);
  const units = new Set(state.units.filter((u) => u.propertyId === propertyId).map((u) => u.id));
  const leases = new Set(state.leases.filter((l) => units.has(l.unitId)).map((l) => l.id));
  const types = ['Hydro', 'Water', 'Gas', 'Internet', 'Other'];
  const by = Object.fromEntries(types.map((t) => [t, { paidByYou: 0, paidBack: 0, owed: 0 }])) as Record<string, { paidByYou: number; paidBack: number; owed: number }>;
  const costType = (e: Expense) => utilityType(billTypeOf(`${e.vendor} ${e.note ?? ''}`));
  for (const e of state.expenses) {
    if (e.propertyId !== propertyId || e.category !== 'utilities' || e.kind === 'capital' || e.date < from || e.date > to) continue;
    by[costType(e)].paidByYou += prop ? rentalPortion(e, prop.rentalSharePct) : e.amount;
  }
  for (const i of state.income ?? []) {
    if (i.voided || i.kind === 'deposit' || i.date < from || i.date > to) continue;
    if (!((i.leaseId && leases.has(i.leaseId)) || i.propertyId === propertyId)) continue;
    // Utilities only: parking, laundry, storage and late fees are other income, not bills paid back.
    const t = billTypeOf(i.label, i.kind);
    if (i.kind !== 'bill' && !['Hydro', 'Water', 'Gas', 'Internet'].includes(t)) continue;
    by[utilityType(t)].paidBack += i.amount;
  }
  // Fixed monthly charges paid with the rent: utilities among them are bills paid back.
  for (const l of state.leases.filter((x) => leases.has(x.id))) for (const c of chargesPaid(state, l, from, to)) {
    const t = billTypeOf(c.label, c.kind);
    if (c.kind !== 'bill' && !['Hydro', 'Water', 'Gas', 'Internet'].includes(t)) continue;
    by[utilityType(t)].paidBack += c.amount;
  }
  for (const r of billRows(state, to < new Date().toISOString().slice(0, 10) ? to : undefined)) {
    if (r.source === 'payment' || !leases.has(r.leaseId) || r.date < from || r.date > to) continue;
    if (r.source === 'charge' && r.type !== 'Hydro' && r.type !== 'Water' && r.type !== 'Gas' && r.type !== 'Internet' && !/utilit/i.test(r.what)) continue;
    by[utilityType(r.type)].owed += r.owed;
  }
  const rows = types.map((t) => ({ type: t, ...by[t], net: by[t].paidByYou - by[t].paidBack })).filter((r) => r.paidByYou || r.paidBack || r.owed);
  const sum = (k: 'paidByYou' | 'paidBack' | 'owed' | 'net') => rows.reduce((a, r) => a + r[k], 0);
  return { rows, total: { paidByYou: sum('paidByYou'), paidBack: sum('paidBack'), owed: sum('owed'), net: sum('net') } };
}

