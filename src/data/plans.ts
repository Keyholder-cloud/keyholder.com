import type { AppState } from './types';

// The three plans. Stored ids stay as the server has them ('landlord' is Pro), so no account is moved.
//   Free (starter): 1 property with up to 2 units, everything day to day, no bank connection.
//   Plus ($10 a month): up to 10 units, no bank connection.
//   Pro ($15 a month): any number of units, and bank connection (Plaid).
// Free accounts made before this change keep the old free limit: 2 properties, any number of units.

export type PlanId = 'starter' | 'plus' | 'landlord';
export const PLAN_NAME: Record<PlanId, string> = { starter: 'Free', plus: 'Plus', landlord: 'Pro' };
export const FREE_PROPERTIES = 1;
export const FREE_UNITS = 2;
export const PLUS_UNITS = 10;
/** The old free limit, kept for free accounts made before the change. */
export const LEGACY_FREE_PROPERTIES = 2;
/** Default prices a month, in cents (the super user can change them). */
export const DEFAULT_PRICES = { plusCents: 1000, proCents: 1500 };
export type Prices = typeof DEFAULT_PRICES;

export interface Limits { properties: number; units: number; banks: boolean }
export function limitsFor(plan: PlanId, legacyFree = false): Limits {
  if (plan === 'landlord') return { properties: Infinity, units: Infinity, banks: true };
  if (plan === 'plus') return { properties: Infinity, units: PLUS_UNITS, banks: false };
  return legacyFree ? { properties: LEGACY_FREE_PROPERTIES, units: Infinity, banks: false } : { properties: FREE_PROPERTIES, units: FREE_UNITS, banks: false };
}

/** Properties and units in use (archived properties don't count). */
export function usage(state: AppState) {
  const props = state.properties.filter((p) => !p.archived);
  return { properties: props.length, units: state.units.filter((u) => props.some((p) => p.id === u.propertyId)).length };
}

/** The plan that covers this many units (and bank connection, when asked). */
export const planFor = (units: number, banks = false): PlanId => (banks || units > PLUS_UNITS ? 'landlord' : units > FREE_UNITS ? 'plus' : 'starter');

/** What each plan has, for the website and Billing. */
export const PLAN_FEATURES: Record<PlanId, string[]> = {
  starter: ['Rent tracking, PDF receipts and reminders', 'Expenses, receipt photos and statement uploads', "Your province's notices and forms", 'Tenant applications', 'Year-end summary and tax numbers (T776)', `1 property, up to ${FREE_UNITS} units`],
  plus: ['Everything in Free', `Up to ${PLUS_UNITS} units, in as many properties as you like`],
  landlord: ['Everything in Plus', 'Any number of units', 'Connect your banks: rent, bills and mortgage found for you', 'Check now, any time'],
};

/** "$10" for whole dollars, "$8.50" otherwise. */
export const fmtPrice = (cents: number) => `$${cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100)}`;
