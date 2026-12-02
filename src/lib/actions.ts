import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AppState } from '../data/types';

// Search on More: every action in the app, found as you type ("add unit", "send receipt", "prepare lease").
// Each result is a link; `?do=<action>` on the link opens that form when the page loads.

export interface Action { label: string; sub?: string; to: string; icon: string; words?: string }

export function allActions(state: AppState, today: string): Action[] {
  const a: Action[] = [
    { label: 'Add a property', to: '/rentals?do=add-property', icon: 'plus', words: 'new house building condo address' },
    { label: 'Add an expense', to: '/expenses?do=add-expense', icon: 'receipt', words: 'bill cost receipt scan camera spend repair' },
    { label: 'Upload a bank statement', sub: 'On Expenses, in ⋯', to: '/expenses', icon: 'download', words: 'csv pdf ofx import file' },
    { label: 'Connect your bank', sub: 'On Expenses, in ⋯', to: '/expenses', icon: 'bank', words: 'link plaid account' },
    { label: 'Add income', to: '/income?do=add-income', icon: 'cash', words: 'money in payment' },
    { label: 'Log rent paid', to: '/income?do=log-rent', icon: 'check', words: 'confirm rent mark paid payment received' },
    { label: "Log last month's rent", to: '/income?do=lmr', icon: 'cash', words: 'lmr deposit last month' },
    { label: 'Request bill payment', sub: 'A bill for a tenant to pay', to: '/income?do=request-bill', icon: 'receipt', words: 'request a bill invoice charge hydro water gas utility share parking nsf damage key tenant owes outstanding' },
    { label: 'Edit a payment', sub: 'On Income: what it was for, or add the bill', to: '/income', icon: 'edit', words: 'change income bill copy document label' },
    { label: 'Regular costs you may be missing', sub: 'On Expenses', to: '/expenses', icon: 'receipt', words: 'snow removal lawn cleaning pest junk keys locks batteries stamps driving legal management' },
    { label: 'Add other income', to: '/income?do=other-income', icon: 'cash', words: 'parking laundry bill share utilities' },
    { label: 'Send a receipt', sub: 'Open a payment on Income', to: '/income', icon: 'mail', words: 'rent receipt email resend' },
    { label: 'Notify tenants of a visit', to: '/paperwork/notices?visit=new', icon: 'calendar', words: 'inspection maintenance repair entry notice' },
    { label: 'Find a tenant', to: '/find', icon: 'search', words: 'vacant listing application form advertise' },
    { label: 'Send the application form', to: '/find', icon: 'send', words: 'apply applicant rental application' },
    { label: 'Leases', to: '/paperwork/leases', icon: 'paper', words: 'lease signed contract view' },
    { label: 'Forms and notices', to: '/paperwork/forms', icon: 'paper', words: 'ltb n4 n1 n12 form notice eviction' },
    { label: 'Notices and letters sent', to: '/paperwork/notices', icon: 'mail', words: 'history letters reminders' },
    { label: 'Taxes', to: '/paperwork/taxes', icon: 'percent', words: 't776 tax return cra year' },
    { label: 'Cash flow', to: '/portfolio/cash-flow', icon: 'chart', words: 'profit money summary' },
    { label: 'Portfolio', to: '/portfolio', icon: 'chart', words: 'value worth equity net' },
    { label: 'Tenants', to: '/tenants', icon: 'users', words: 'people renters' },
    { label: 'Add a tenant', to: '/tenants', icon: 'plus', words: 'new tenant renter' },
    { label: 'Rentals', to: '/rentals', icon: 'home', words: 'properties units' },
    { label: 'Home', to: '/today', icon: 'home', words: 'today dashboard setup' },
    { label: 'Profile', to: '/settings/profile', icon: 'user', words: 'name email phone address account settings' },
    { label: 'Preferences', to: '/settings/preferences', icon: 'sparkle', words: 'settings reminders grace' },
    { label: 'Two-step sign-in', to: '/settings/preferences#two-step', icon: 'lock', words: 'security 2fa authenticator passkey password' },
    { label: 'Appearance', to: '/settings/preferences#appearance', icon: 'sun', words: 'dark mode light theme' },
    { label: 'Plan and billing', to: '/settings/billing', icon: 'cash', words: 'upgrade subscription price pay' },
    { label: 'Help', to: '/help', icon: 'message', words: 'support question contact write' },
  ];
  for (const p of state.properties.filter((x) => !x.archived)) {
    const at = p.nickname || p.address;
    a.push(
      { label: `Open ${at}`, sub: p.address, to: `/rent/property/${p.id}`, icon: 'home', words: `property ${p.address}` },
      { label: `Add a unit to ${at}`, to: `/rent/property/${p.id}?do=add-unit`, icon: 'plus', words: 'new unit room apartment' },
      { label: `Mortgage and property tax · ${at}`, to: `/rent/property/${p.id}/mortgage`, icon: 'bank', words: 'loan payment rate renew' },
      { label: `Value · ${at}`, to: `/rent/property/${p.id}/value`, icon: 'chart', words: 'worth estimate price' },
    );
  }
  for (const t of state.tenants) {
    const lease = state.leases.filter((l) => l.tenantId === t.id).sort((x, y) => y.start.localeCompare(x.start))[0];
    const live = !!lease && (!lease.end || lease.end >= today);
    const who = t.names.join(' & ');
    const go = (d?: string) => `/rent/tenant/${t.id}${d ? `?do=${d}` : ''}`;
    a.push({ label: who, sub: 'Tenant', to: go(), icon: 'user', words: `tenant ${t.email ?? ''}` });
    a.push({ label: `Ledger · ${who}`, to: `/rent/tenant/${t.id}?ledger=1`, icon: 'chart', words: 'history payments balance' });
    a.push({ label: `Statement · ${who}`, to: go('statement'), icon: 'print', words: 'print rent statement' });
    if (!live) continue;
    a.push(
      { label: `Confirm rent · ${who}`, to: go('pay'), icon: 'check', words: 'log rent paid mark payment' },
      { label: `Lease · ${who}`, sub: 'Prepare, view, sign or download', to: go('lease'), icon: 'paper', words: 'prepare lease view sign signature download pdf' },
      { label: `Raise rent · ${who}`, to: go('raise'), icon: 'trend', words: 'increase n1 rent' },
      { label: `Inspection · ${who}`, sub: 'Move-in or move-out', to: go('inspect'), icon: 'check', words: 'inspect property move in move out condition report photos' },
      { label: `Notify of a visit · ${who}`, to: `/paperwork/notices?visit=${lease.unitId}`, icon: 'calendar', words: 'inspection maintenance' },
      { label: `Notify tenant · ${who}`, to: go('notify'), icon: 'send', words: 'message email tell notice other' },
      { label: `Request bill payment · ${who}`, to: go('bill'), icon: 'receipt', words: 'request a bill invoice charge hydro water gas utility share parking nsf' },
      { label: `Outstanding balance · ${who}`, to: go('balance'), icon: 'cash', words: 'owing owed balance bill arrears partial' },
      { label: `Apply credit to a bill · ${who}`, to: go('credit'), icon: 'cash', words: 'overpaid overpayment credit bill' },
      { label: `Forms and notices · ${who}`, to: go('forms'), icon: 'paper', words: 'n4 late notice form' },
      { label: `End lease · ${who}`, to: go('end'), icon: 'door', words: 'move out terminate' },
    );
  }
  return a;
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ');

/** Every word typed must start a word of the action; the label counts more than its hidden words. */
export function searchActions(list: Action[], q: string, max = 12): Action[] {
  const qs = norm(q).split(/\s+/).filter(Boolean);
  if (!qs.length) return [];
  const scored: [number, Action][] = [];
  for (const x of list) {
    const label = norm(x.label).split(/\s+/).filter(Boolean);
    const words = norm(`${x.sub ?? ''} ${x.words ?? ''}`).split(/\s+/).filter(Boolean);
    let score = 0, ok = true;
    for (const w of qs) {
      if (label.some((l) => l.startsWith(w))) score += 3;
      else if (words.some((l) => l.startsWith(w))) score += 1;
      else if (norm(x.label).includes(w)) score += 1;
      else { ok = false; break; }
    }
    if (!ok) continue;
    if (norm(x.label).startsWith(norm(q).trim())) score += 4;
    scored.push([score, x]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].label.length - b[1].label.length).slice(0, max).map(([, x]) => x);
}

/** The `?do=` action a page was opened with (read once, then taken off the address so Back doesn't reopen it). */
export function useDo(): string | null {
  const loc = useLocation();
  const nav = useNavigate();
  const [v] = useState(() => new URLSearchParams(loc.search).get('do'));
  useEffect(() => {
    if (!v) return;
    const q = new URLSearchParams(loc.search); q.delete('do');
    nav({ pathname: loc.pathname, search: q.toString() ? `?${q}` : '', hash: loc.hash }, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}
