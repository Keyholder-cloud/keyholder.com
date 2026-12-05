import type { AppState, BankTxn, ISODate, Lease, Message, Mortgage, Tone, Unit } from '../data/types';
import { inspectionWindowOpen } from './inspection';
import { addDays, daysBetween, fmtDate, fmtPeriod, periodOf } from './dates';
import { activeLease, activeLeases, byRoom, currentLeases, leaseBalance, leaseLedger, leasePlace, openRooms, roomLabels, roomsLine } from './finance';
import { markedCandidates } from './matching';
import { hasOfficialForm } from './ltbForms';
import { formById, formsFor } from './forms';
import { arrears, nextNotice, propertyOf } from './notices';
import { trayItems } from './tray';
import { tenantPeople } from './people';
import type { LedgerLine } from './finance';

// The tenant journey: one card per tenant, empty unit or property, showing only the current step.
// Finishing a step moves the same card to the next one. Hide/Ignore work per step.

/** A move-in inspection was done for this tenancy. */
export const hasMoveInInspection = (state: AppState, leaseId: string) =>
  state.notices.some((n) => n.leaseId === leaseId && formById(n.formId)?.situation === 'inspection' && n.details?.moveType !== 'Move-out');

export type Stage = 'applied' | 'approved' | 'lease' | 'moved-in' | 'paying' | 'renewal' | 'moving-out';

export const STAGES: { id: Stage; label: string }[] = [
  { id: 'applied', label: 'Applied' },
  { id: 'approved', label: 'Approved' },
  { id: 'lease', label: 'Lease prepared' },
  { id: 'moved-in', label: 'Moved in' },
  { id: 'paying', label: 'Paying rent' },
  { id: 'renewal', label: 'Renewal' },
  { id: 'moving-out', label: 'Moving out' },
];

export type Step =
  | { kind: 'confirm-payment'; txn: BankTxn; leaseId: string; period: string }
  | { kind: 'send-receipt'; message: Message }
  | { kind: 'reminder'; lease: Lease; line: LedgerLine; tone: Tone }
  | { kind: 'form'; lease: Lease; formId: string; text: string }
  | { kind: 'deposit'; lease: Lease }
  | { kind: 'list-unit'; unit: Unit }
  | { kind: 'send-form'; unit: Unit }
  | { kind: 'review'; unit: Unit; count: number }
  | { kind: 'make-tenant'; unit: Unit; applicantId: string; name: string }
  | { kind: 'mortgage'; mortgage: Mortgage }
  | { kind: 'not-rent'; txn: BankTxn }
  | { kind: 'credit-bill'; lease: Lease; amount: number }
  | { kind: 'request-payment'; lease: Lease; amount: number }
  | { kind: 'portal'; lease: Lease };

export interface JourneyCard {
  /** Stable per tenant / unit / property. */
  id: string;
  /** Stable per step, for Hide/Ignore. */
  stepKey: string;
  title: string;
  subtitle: string;
  stage: Stage | null;
  text: string;
  detail?: string;
  /** Lower comes first: rent that came in, receipts, late rent, units, renewals, mortgage. */
  priority: number;
  urgent?: boolean;
  step: Step;
  progress?: string;
}

const firstName = (n?: string) => n?.split(' ')[0] ?? 'the tenant';

function tenantCard(state: AppState, lease: Lease, today: ISODate): JourneyCard | null {
  const tenant = state.tenants.find((t) => t.id === lease.tenantId);
  const unit = state.units.find((u) => u.id === lease.unitId);
  const prop = propertyOf(state, lease);
  if (!tenant || !unit || !prop) return null;
  const who = firstName(tenant.names[0]);
  const base = { id: `lease-${lease.id}`, title: tenant.names.join(' & '), subtitle: `${prop.nickname} · ${leasePlace(unit, lease)}` };
  const tray = trayItems(state, today);

  // A receipt waiting to go out comes first: the tenant has paid and is waiting for it.
  const receipt = tray.find((t) => t.kind === 'message' && t.message.leaseId === lease.id && t.message.kind === 'receipt');
  if (receipt && receipt.kind === 'message') {
    const pay = state.payments.find((p) => p.id === state.receipts.find((r) => r.id === receipt.message.receiptId)?.paymentId);
    return { ...base, stepKey: `receipt-${receipt.message.id}`, stage: 'paying', text: `Send ${who}'s receipt`, detail: pay ? `${(pay.amount / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })} received ${fmtDate(pay.date)}` : undefined, priority: 2, step: { kind: 'send-receipt', message: receipt.message }, progress: 'Step 2 of 3' };
  }

  // Moving out
  if (lease.end && lease.end <= addDays(today, 60)) {
    const outDone = state.notices.some((n) => n.leaseId === lease.id && formById(n.formId)?.situation === 'inspection' && n.details?.moveType === 'Move-out');
    if (!outDone) {
      const f = formsFor(prop.province, 'inspection')[0];
      return { ...base, stepKey: 'move-out-inspection', stage: 'moving-out', text: `Do the move-out inspection with ${who}`, detail: `Last day ${fmtDate(lease.end)}`, priority: 3.5, step: { kind: 'form', lease, formId: f.id, text: 'Start inspection' }, progress: 'Step 1 of 3' };
    }
    if (!lease.depositReturned) return { ...base, stepKey: 'deposit', stage: 'moving-out', text: `Settle ${who}'s last month's deposit`, detail: 'Use it for the last month, or return it with interest', priority: 3.5, step: { kind: 'deposit', lease }, progress: 'Step 2 of 2' };
    return null;
  }

  // New tenancy: lease, then move-in inspection (only for recent or future starts)
  if (daysBetween(lease.start, today) <= 45) {
    // Done once the lease is on the official form (sent to sign, or signed), or skipped; a lease only recorded is not.
    const leaseDone = lease.skipLease || state.notices.some((n) => n.leaseId === lease.id && formById(n.formId)?.situation === 'lease' && (!hasOfficialForm(n.formId) || !!n.official));
    if (!leaseDone) {
      const f = formsFor(prop.province, 'lease')[0];
      return { ...base, stepKey: 'lease', stage: 'lease', text: `Prepare ${who}'s lease`, detail: `${f.code} · starts ${fmtDate(lease.start)}`, priority: 3.5, step: { kind: 'form', lease, formId: f.id, text: 'Prepare lease' }, progress: 'Step 1 of 2' };
    }
    const inDone = lease.skipInspection || hasMoveInInspection(state, lease.id);
    if (!inDone && inspectionWindowOpen(lease, today)) {
      const f = formsFor(prop.province, 'inspection')[0];
      return { ...base, stepKey: 'move-in-inspection', stage: 'moved-in', text: `Do the move-in inspection with ${who}`, detail: 'Record each room, both of you sign', priority: 3.5, step: { kind: 'form', lease, formId: f.id, text: 'Start inspection' }, progress: 'Step 2 of 2' };
    }
    // Then the tenant portal: rent, receipts, documents and repair requests in one place for the tenant.
    if (!lease.skipPortal && !lease.portalInvited && !(lease.end && lease.end < today) && tenantPeople(tenant).some((p) => p.email)) {
      return { ...base, stepKey: 'portal', stage: 'moved-in', text: `Invite ${who} to the tenant portal`, detail: 'Rent, receipts and repair requests in one place, free for tenants', priority: 3.6, step: { kind: 'portal', lease }, progress: 'Step 3 of 3' };
    }
  }

  const cad = (c: number) => (c / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
  // Paid more than the rent: say what the extra was for (a bill), or Ignore to keep it as credit.
  const bal = leaseBalance(lease, state.payments, today);
  if (bal < 0) {
    return { ...base, stepKey: `credit-${-bal}`, stage: 'paying', text: `${who} paid ${cad(-bal)} more than the rent. Is it for a bill?`, detail: 'Apply it to a bill, or Ignore (in ⋯) to keep it as credit', priority: 2, step: { kind: 'credit-bill', lease, amount: -bal }, progress: 'Paid more' };
  }
  // Paid less than the rent: request what is still owed (unless a payment request for it is already out).
  const short = leaseLedger(lease, state.payments, today).filter((l) => !l.before && l.due <= today && l.paid > 0 && l.paid < l.charge);
  const asked = (period: string) => state.messages.some((m) => m.kind === 'balance' && m.status === 'sent' && m.leaseId === lease.id && m.bill
    && m.bill.lines.some((x) => x.label.startsWith(`Rent for ${fmtPeriod(period)}`)));
  const notAsked = short.filter((l) => !asked(l.period));
  if (notAsked.length) {
    const rest = notAsked.reduce((a, l) => a + l.charge - l.paid, 0), got = notAsked.reduce((a, l) => a + l.paid, 0), due = notAsked.reduce((a, l) => a + l.charge, 0);
    return { ...base, stepKey: `short-${notAsked.map((l) => l.period).join('-')}`, stage: 'paying', text: `${who} paid ${cad(got)} of ${cad(due)}. Request the ${cad(rest)} still owed`, detail: 'Send a payment request they can pay from', priority: 2.5, step: { kind: 'request-payment', lease, amount: rest }, progress: 'Paid less' };
  }

  // Paying rent: payment came in → receipt; or late → reminder → notice → tribunal
  const match = tray.find((t) => t.kind === 'match' && t.suggestion?.leaseId === lease.id);
  if (match && match.kind === 'match' && match.suggestion) {
    return { ...base, stepKey: `confirm-${match.txn.id}`, stage: 'paying', text: `${(match.txn.amount / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })} from ${match.txn.payer}. Is it ${who}'s rent?`, priority: 1, step: { kind: 'confirm-payment', txn: match.txn, leaseId: lease.id, period: match.suggestion.period }, progress: 'Step 1 of 2' };
  }
  const reminder = tray.find((t) => t.kind === 'reminder' && t.lease.id === lease.id);
  const owing = arrears(state, lease, today);
  if (owing.total > 0) {
    const daysLate = Math.max(0, ...owing.periods.map((p) => daysBetween(`${p.period}-${String(lease.dueDay).padStart(2, '0')}`, today)));
    const owed = (owing.total / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
    if (reminder && reminder.kind === 'reminder') {
      return { ...base, stepKey: `reminder-${reminder.line.period}-${reminder.tone}`, stage: 'paying', urgent: true, text: `${who}'s rent is ${daysLate} day${daysLate === 1 ? '' : 's'} late. Send a ${reminder.tone} reminder`, detail: `${owed} owing`, priority: 3, step: { kind: 'reminder', lease, line: reminder.line, tone: reminder.tone }, progress: reminder.tone === 'firm' ? 'Late rent · step 2' : 'Late rent · step 1' };
    }
    const nn = nextNotice(state, lease, today);
    if (nn && daysLate >= state.profile.graceDays) {
      return { ...base, stepKey: `notice-${nn.form.id}`, stage: 'paying', urgent: true, text: `Still unpaid: prepare the ${nn.form.code}`, detail: `${owed} owing · ${nn.reason}`, priority: 3, step: { kind: 'form', lease, formId: nn.form.id, text: `Prepare ${nn.form.code}` }, progress: nn.form.kind === 'application' ? 'Late rent · step 4' : 'Late rent · step 3' };
    }
    return null;
  }

  // Rent due soon (from the last day of the month before): a friendly reminder, if the owner wants to send one.
  if (reminder && reminder.kind === 'reminder' && reminder.stage === 'Before due') {
    const amt = ((reminder.line.charge - reminder.line.paid) / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' });
    return { ...base, stepKey: `reminder-${reminder.line.period}-upcoming`, stage: 'paying', text: `${who}'s rent is due ${fmtDate(reminder.line.due)}. Send a reminder`, detail: `${amt} due`, priority: 4, step: { kind: 'reminder', lease, line: reminder.line, tone: 'gentle' }, progress: 'Rent due soon' };
  }

  // Rent increases are the owner's choice (Raise rent in a tenant's ⋯ menu); Keyholder does not suggest them.
  return null;
}

/** Finding a tenant: for an empty unit, or for the free rooms of a unit rented by the room. */
function unitCard(state: AppState, unit: Unit, today: ISODate): JourneyCard | null {
  const rooms = byRoom(unit);
  const open = rooms ? openRooms(state, unit, today) : [];
  if (rooms ? !open.length : activeLease(state, unit.id, today)) return null;
  const prop = state.properties.find((p) => p.id === unit.propertyId);
  if (!prop || prop.archived) return null;
  const title = !rooms ? `Unit ${unit.label} is empty`
    : open.length === roomLabels(unit).length ? `Unit ${unit.label}: every room is free` : `Unit ${unit.label}: ${open.length === 1 ? `${open[0]} is` : `${open.length} rooms are`} free`;
  const base = { id: `unit-${unit.id}`, title, subtitle: rooms ? `${prop.nickname} · ${roomsLine(state, unit, today)}` : prop.nickname, stage: 'applied' as Stage, priority: 4 };
  const listing = state.listings.find((l) => l.unitId === unit.id);
  const apps = state.applicants.filter((a) => a.unitId === unit.id);
  const offered = apps.find((a) => a.status === 'offered');
  if (offered) return { ...base, stage: 'approved', stepKey: `make-${offered.id}`, text: `Make ${offered.names.join(' & ')} the tenant`, detail: rooms ? 'They accepted? Pick the room, move-in date and rent' : 'They accepted? Set the move-in date and rent', step: { kind: 'make-tenant', unit, applicantId: offered.id, name: offered.names[0] }, progress: 'Step 4 of 4' };
  const fresh = apps.filter((a) => a.status === 'new' || a.status === 'shortlisted');
  if (fresh.length) return { ...base, stepKey: `review-${fresh.length}`, text: `Review ${fresh.length} application${fresh.length > 1 ? 's' : ''}`, detail: 'Check references, then send an offer', step: { kind: 'review', unit, count: fresh.length }, progress: 'Step 3 of 4' };
  if (!listing) return { ...base, stepKey: 'list', text: rooms ? (open.length === 1 ? `List ${open[0]}` : 'List the free rooms') : 'List the unit', detail: 'Rent, move-in date, short description', step: { kind: 'list-unit', unit }, progress: 'Step 1 of 4' };
  return { ...base, stepKey: 'send', text: 'Send the application form', detail: 'By email, text, or a QR code on a sign', step: { kind: 'send-form', unit }, progress: 'Step 2 of 4' };
}

function mortgageCard(state: AppState, m: Mortgage, today: ISODate): JourneyCard | null {
  const n = daysBetween(today, m.termEnd);
  if (n < 0 || n > 120) return null;
  const prop = state.properties.find((p) => p.id === m.propertyId);
  return { id: `mortgage-${m.id}`, stepKey: `renew-${m.termEnd}`, title: 'Mortgage renewal', subtitle: prop?.nickname ?? '', stage: null, text: `Renews in ${n} days with ${m.lender}`, detail: 'Compare rates, then enter the new terms', priority: 6, step: { kind: 'mortgage', mortgage: m } };
}

/**
 * Leases whose steps show for a unit: the running lease (one per room for a unit rented by the room),
 * or, where nobody new has moved in, one that ended in the last 30 days and still has move-out steps.
 */
export function journeyLeases(state: AppState, unit: Unit, today: ISODate): Lease[] {
  const ended = (room?: string) => state.leases.find((x) => x.unitId === unit.id && (!byRoom(unit) || x.room === room) && x.end && x.end >= addDays(today, -30) && x.end <= addDays(today, 60));
  if (!byRoom(unit)) { const l = activeLease(state, unit.id, today) ?? ended(); return l ? [l] : []; }
  const running = activeLeases(state, unit.id, today);
  const labels = roomLabels(unit);
  const inRooms = labels.flatMap((r) => { const l = running.find((x) => x.room === r) ?? ended(r); return l ? [l] : []; });
  // A tenant with no room number (or a room above the count, after the unit was changed) still shows.
  return [...inRooms, ...running.filter((l) => !l.room || !labels.includes(l.room))];
}

/** The current step for one unit: its tenant's journey step, or the empty unit's step. Stages are internal only. */
export function unitStep(state: AppState, unit: Unit, today: ISODate): JourneyCard | null {
  const l = journeyLeases(state, unit, today)[0];
  return (l ? tenantCard(state, l, today) : null) ?? unitCard(state, unit, today);
}

/** The current step for one lease (a whole unit's, or one room's). */
export function leaseStep(state: AppState, lease: Lease, today: ISODate): JourneyCard | null {
  return tenantCard(state, lease, today);
}

/** The step for finding a tenant: an empty unit, or the free rooms of a unit rented by the room. */
export function openStep(state: AppState, unit: Unit, today: ISODate): JourneyCard | null {
  return unitCard(state, unit, today);
}

/** Property-level steps (mortgage renewal), shown as short lines under the rent list. */
export function propertySteps(state: AppState, today: ISODate): JourneyCard[] {
  return state.mortgages.map((m) => mortgageCard(state, m, today)).filter((c): c is JourneyCard => !!c);
}

/** Every journey card, in the owner's preferred order, before Hide/Ignore. */
export function allJourneyCards(state: AppState, today: ISODate): JourneyCard[] {
  const cards: JourneyCard[] = [];
  for (const u of state.units) {
    for (const l of journeyLeases(state, u, today)) { const c = tenantCard(state, l, today); if (c) cards.push(c); }
    const uc = unitCard(state, u, today);
    if (uc) cards.push(uc);
  }
  for (const m of state.mortgages) { const c = mortgageCard(state, m, today); if (c) cards.push(c); }
  // Unmatched deposits that look like nobody's rent
  // Money in is only ever rent: with no rent owed (and none marked paid it could be), it is "Not rent" in one tap.
  const owed = currentLeases(state, today).some((l) => leaseLedger(l, state.payments, today).some((x) => x.paid < x.charge));
  for (const t of trayItems(state, today)) {
    if (t.kind === 'match' && !t.suggestion && !owed && !markedCandidates(state, t.txn).length) {
      cards.push({ id: `txn-${t.txn.id}`, stepKey: 'not-rent', title: 'Money came in', subtitle: t.txn.payer, stage: null, text: `${(t.txn.amount / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })} from ${t.txn.payer}. No rent is owed right now, so it is not rent.`, priority: 1, step: { kind: 'not-rent', txn: t.txn } });
      continue;
    }
    if (t.kind === 'match' && !t.suggestion) cards.push({ id: `txn-${t.txn.id}`, stepKey: 'who', title: 'Money came in', subtitle: t.txn.payer, stage: null, text: `${(t.txn.amount / 100).toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })} from ${t.txn.payer}. Whose rent is it?`, priority: 1, step: { kind: 'confirm-payment', txn: t.txn, leaseId: '', period: periodOf(today) } });
  }
  return cards.sort((a, b) => a.priority - b.priority);
}

export const prefKey = (c: { id: string; stepKey: string }) => `${c.id}:${c.stepKey}`;

export function isHidden(state: AppState, key: string, today: ISODate): boolean {
  const p = state.todoPrefs?.[key];
  return !!p && (!!p.ignored || (!!p.hiddenUntil && p.hiddenUntil > today));
}

/** The cards Home shows: one per tenant / unit / property, current step only, minus hidden and ignored. */
export function journeyCards(state: AppState, today: ISODate): JourneyCard[] {
  return allJourneyCards(state, today).filter((c) => !isHidden(state, prefKey(c), today));
}
