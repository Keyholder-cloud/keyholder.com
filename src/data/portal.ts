import { useEffect, useSyncExternalStore } from 'react';
import { api, serverMode } from './api';

// Who the landlord invited to the tenant portal, and who has signed in (from the server; none in the browser-only preview).

export type PortalPerson = { tenantId: string; email: string; invitedAt: string; signedInAt: string | null };
let people: PortalPerson[] | null = null;
let loading = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export async function loadPortalPeople(force = false) {
  if (!serverMode() || (loading && !force)) return;
  loading = true;
  try { people = (await api<{ people: PortalPerson[] }>('GET', '/api/portal/people')).people; emit(); } catch { /* shown as not invited */ } finally { loading = false; }
}

/** Portal status for every tenant: loaded once, then kept. */
export function usePortalPeople(): PortalPerson[] {
  const v = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => people, () => people);
  useEffect(() => { if (people === null) void loadPortalPeople(); }, []);
  return v ?? [];
}

/** "Signed in" (someone on the lease has), "Invited", or "" (not invited). */
export function portalStatus(list: PortalPerson[], tenantId: string): { label: '' | 'Invited' | 'Signed in'; at: string } {
  const mine = list.filter((p) => p.tenantId === tenantId);
  const signed = mine.map((p) => p.signedInAt).filter(Boolean).sort().pop();
  if (signed) return { label: 'Signed in', at: signed };
  const inv = mine.map((p) => p.invitedAt).sort().pop();
  return inv ? { label: 'Invited', at: inv } : { label: '', at: '' };
}

/** Emails each person on the lease their invite (after the latest changes are saved). */
export const invitePortal = (tenantId: string) => api<{ to: string[] }>('POST', '/api/portal/invite', { tenantId });
