// A property worked out in one of the website's calculators, kept in this browser so it can become the
// landlord's first property after they sign up. Only numbers (no address or name), and gone after 30 days.

import type { Province } from '../data/types';

export interface ToolDraft {
  from: 'rental' | 'closing';
  province: Province;
  /** In Toronto or Montréal (the cities with their own transfer tax). */
  city: boolean;
  price: number;
  down: number;
  ratePct?: number;
  amortYears: number;
  rent?: number;
  propertyTax?: number;
  insurance?: number;
  closingCosts?: number;
  landTransferTax?: number;
  savedAt: string;
}

const KEY = 'kh-tool-draft';
const MAX_AGE = 30 * 86_400_000;

export function saveToolDraft(d: Omit<ToolDraft, 'savedAt'>) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...d, savedAt: new Date().toISOString() })); } catch { /* storage off */ }
}

export function loadToolDraft(): ToolDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ToolDraft | null;
    if (!d || typeof d.price !== 'number' || !(d.price > 0) || typeof d.province !== 'string') return null;
    if (Date.now() - Date.parse(d.savedAt) > MAX_AGE) { clearToolDraft(); return null; }
    return d;
  } catch { return null; }
}

export function clearToolDraft() { try { localStorage.removeItem(KEY); } catch { /* storage off */ } }

/** "$600,000 · rent $2,800 a month" */
export const draftLine = (d: ToolDraft) =>
  [`$${Math.round(d.price).toLocaleString('en-CA')}`, d.rent ? `rent $${Math.round(d.rent).toLocaleString('en-CA')} a month` : ''].filter(Boolean).join(' · ');
