import type { AppState, ISODate, Repair, RepairStatus, RepairUrgency, Tenant } from '../data/types';
import { addDays } from './dates';

// Repair requests and the tenant portal: words and rules shared by the server and the app.

export const URGENCY_LABEL: Record<RepairUrgency, string> = { urgent: 'Urgent: today or tomorrow', soon: 'Soon: this week', whenever: 'When it suits' };
export const URGENCY_SHORT: Record<RepairUrgency, string> = { urgent: 'Urgent', soon: 'Soon', whenever: 'When it suits' };
export const STATUS_LABEL: Record<RepairStatus, string> = { new: 'New', scheduled: 'Scheduled', done: 'Fixed', declined: 'Declined' };
export const AREAS = ['Kitchen', 'Bathroom', 'Bedroom', 'Living room', 'Laundry', 'Heating or cooling', 'Doors and windows', 'Outside', 'Whole unit', 'Other'];
export const TRADES = ['Handyman', 'Plumber', 'Electrician', 'Heating and cooling', 'Appliances', 'Locksmith', 'Pest control', 'Roofer', 'Cleaner', 'Other'];

/** Emergencies: the tenant is told to call first, before sending anything. */
export const EMERGENCIES = [
  { what: 'You smell gas', call: 'Leave the home, then call 911 and the gas company from outside.' },
  { what: 'Fire, or someone is hurt', call: 'Call 911.' },
  { what: 'Water is flooding in', call: 'Shut off the water if you can, then call your landlord.' },
  { what: 'No heat in winter', call: 'Call your landlord.' },
  { what: 'No power', call: 'Check with the power company first, then call your landlord.' },
];

/** Months a former tenant can still read their portal after the lease ends. */
export const FORMER_MONTHS = 12;

/**
 * What a tenant can do in their portal: 'active' (send repairs, upload insurance), 'read-only' (moved out less than
 * 12 months ago) or null (no access: their tenancy ended more than 12 months ago, or they have no lease).
 */
export function portalAccess(state: AppState, t: Tenant, today: ISODate): 'active' | 'read-only' | null {
  const leases = state.leases.filter((l) => l.tenantId === t.id);
  if (!leases.length) return null;
  // The day they left: the move-out day, else the end of their last lease (none while a lease runs on).
  const last = t.movedOut ?? (leases.some((l) => !l.end) ? '' : leases.map((l) => l.end!).sort().pop()!);
  if (!last || last >= today) return 'active';
  const until = addDays(last, Math.round(FORMER_MONTHS * 30.44));
  return today <= until ? 'read-only' : null;
}

/** Repair requests waiting on the landlord, urgent ones first, then the oldest. */
export function openRepairs(state: AppState): Repair[] {
  const rank: Record<RepairUrgency, number> = { urgent: 0, soon: 1, whenever: 2 };
  return (state.repairs ?? []).filter((r) => r.status === 'new').sort((a, b) => rank[a.urgency] - rank[b.urgency] || a.createdAt.localeCompare(b.createdAt));
}

/** Insurance that ends within `days` (or has ended), for tenants still living there. */
export function insuranceExpiring(state: AppState, today: ISODate, days = 30): Tenant[] {
  const soon = addDays(today, days);
  return state.tenants.filter((t) => t.insurance && t.insurance.expires <= soon && portalAccess(state, t, today) === 'active');
}

/** "Fixed on Dec 3" style label for a repair's status. */
export function repairStatusLine(r: Repair): string {
  if (r.status === 'scheduled') return `Scheduled${r.scheduledOn ? ` for ${r.scheduledOn}${r.scheduledTime ? ` at ${r.scheduledTime}` : ''}` : ''}`;
  if (r.status === 'done') return `Fixed${r.doneOn ? ` on ${r.doneOn}` : ''}`;
  if (r.status === 'declined') return 'Declined';
  return 'Sent to your landlord';
}
