import type { AppState, Lease, Message, Tone } from '../data/types';
import { fmtDate, fmtPeriod } from './dates';
import { leaseBalance, leaseLedger } from './finance';
import { fmt } from './money';

// Reminder and receipt wording (AR-2). Merge fields: {first}, {amount}, {due}, {unit}, {balance}, {instructions}, {owner}.

export const TONES: { id: Tone; label: string; blurb: string }[] = [
  { id: 'gentle', label: 'Gentle', blurb: 'Friendly nudge. Assumes it slipped their mind.' },
  { id: 'standard', label: 'Standard', blurb: 'Clear and polite. States the amount and date.' },
  { id: 'firm', label: 'Firm', blurb: 'Direct. Says what happens next if it stays unpaid.' },
];

const REMINDER: Record<Tone, { subject: string; body: string }> = {
  gentle: {
    subject: 'Quick reminder: rent for {period}',
    body: `Hi {first},

Just a friendly reminder that rent of {amount} for unit {unit} was due on {due}. If it's already on its way, thank you — please ignore this note.

{instructions}

Thanks,
{owner}`,
  },
  standard: {
    subject: 'Rent for {period} is past due',
    body: `Hi {first},

Our records show rent of {amount} for unit {unit} was due on {due} and hasn't arrived yet. The balance owing is {balance}.

Please send payment as soon as you can. {instructions}

If something has come up, reply to this email and we can talk about it.

{owner}`,
  },
  firm: {
    subject: 'Rent overdue — action needed',
    body: `Hi {first},

Rent of {amount} for unit {unit} was due on {due}. The balance owing is now {balance}.

Please pay the full balance by the end of this week. If it remains unpaid, I will need to take the next formal step under the Residential Tenancies Act.

{instructions}

{owner}`,
  },
};

export function mergeFields(state: AppState, lease: Lease, period: string, today: string): Record<string, string> {
  const tenant = state.tenants.find((t) => t.id === lease.tenantId);
  const unit = state.units.find((u) => u.id === lease.unitId);
  const first = tenant ? tenant.names.map((n) => n.split(' ')[0]).join(' and ') : 'there';
  // The month's own charge and due date (a first month moved into mid-month is prorated).
  const line = period ? leaseLedger(lease, state.payments, today, period).find((l) => l.period === period) : undefined;
  return {
    first,
    amount: fmt(line?.charge ?? lease.rent),
    due: fmtDate(line?.due ?? `${period}-${String(lease.dueDay).padStart(2, '0')}`),
    unit: unit?.label ?? '',
    balance: fmt(leaseBalance(lease, state.payments, today)),
    period: fmtPeriod(period),
    instructions: lease.paymentMethod === 'etransfer' ? `You can send an Interac e-Transfer to ${state.profile.email || 'my usual email'}.` : '',
    owner: state.profile.name || 'Your landlord',
  };
}

export function fill(template: string, fields: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => fields[k] ?? `{${k}}`);
}

const UPCOMING = {
  subject: 'Reminder: rent for {period} is due {due}',
  body: `Hi {first},

Just a friendly reminder that rent of {amount} for unit {unit} is due on {due}. If it's already on its way, thank you — please ignore this note.

{instructions}

Thanks,
{owner}`,
};

export function reminderDraft(state: AppState, lease: Lease, period: string, tone: Tone, today: string) {
  const f = mergeFields(state, lease, period, today);
  // Before the due date, the reminder says it is due (not that it was).
  const line = leaseLedger(lease, state.payments, today, period).find((l) => l.period === period);
  if (line && line.due > today) return { subject: fill(UPCOMING.subject, f), body: fill(UPCOMING.body, f) };
  return { subject: fill(REMINDER[tone].subject, f), body: fill(REMINDER[tone].body, f) };
}

export function messageBody(state: AppState, msg: Message, today: string): { subject: string; body: string } {
  if (msg.edited || msg.body) return { subject: msg.subject, body: msg.body };
  const lease = state.leases.find((l) => l.id === msg.leaseId);
  if (!lease) return { subject: msg.subject, body: msg.body };
  if (msg.kind === 'reminder' && msg.period) return reminderDraft(state, lease, msg.period, msg.tone ?? 'gentle', today);
  const f = mergeFields(state, lease, msg.period ?? '', today);
  return {
    subject: `Rent receipt — ${f.period}`,
    body: `Hi ${f.first},\n\nThank you — your rent payment has been received. Your receipt is attached.\n\n${f.owner}`,
  };
}

/** What is still owing, month by month (rent not paid in full, already due). */
export function owedLines(state: AppState, lease: Lease, today: string) {
  return leaseLedger(lease, state.payments, today).filter((l) => !l.before && l.paid < l.charge && l.due <= today);
}

/** An outstanding balance notice: each month not paid in full, what was received and what is left. */
export function balanceDraft(state: AppState, lease: Lease, today: string): { subject: string; body: string; total: number } {
  const f = mergeFields(state, lease, today.slice(0, 7), today);
  const lines = owedLines(state, lease, today);
  const total = lines.reduce((a, l) => a + (l.charge - l.paid), 0);
  const unit = state.units.find((u) => u.id === lease.unitId);
  const prop = state.properties.find((p) => p.id === unit?.propertyId);
  const place = prop ? `${lease.room ?? (unit ? (/^[A-Z0-9]{1,3}$/i.test(unit.label) ? `Unit ${unit.label}` : unit.label) : '')}${unit ? ', ' : ''}${prop.address}` : 'your rental';
  const rows = lines.map((l) => `${fmtPeriod(l.period)}: rent ${fmt(l.charge)}, received ${fmt(l.paid)}, still owing ${fmt(l.charge - l.paid)}`);
  return {
    total,
    subject: `Outstanding balance on your rent: ${fmt(total)}`,
    body: [`Hi ${f.first},`, '', `This is a note about the balance on your rent for ${place}.`, '', ...rows, '', `Total outstanding: ${fmt(total)}`, '',
      `Please send the balance as soon as you can.${f.instructions ? ` ${f.instructions}` : ''} If you have already sent it, thank you, and please ignore this note.`, '', f.owner].join('\n'),
  };
}
