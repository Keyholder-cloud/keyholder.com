import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { AppState } from '../data/types';

// Search on More: every action in the app, found as you type ("add unit", "send receipt", "prepare lease").
// Each result is a link; `?do=<action>` on the link opens that form when the page loads.

export interface Action { label: string; sub?: string; to: string; icon: string; words?: string }

export function allActions(state: AppState, _today?: string): Action[] {
  const a: Action[] = [
    { label: 'Add a property', to: '/rentals?do=add-property', icon: 'plus', words: 'new house building condo address' },
    { label: 'Add an expense', to: '/expenses?do=add-expense', icon: 'receipt', words: 'bill cost receipt scan camera spend repair' },
    { label: 'Upload a bank statement', sub: 'On Expenses, in ⋯', to: '/expenses', icon: 'download', words: 'csv pdf ofx import file' },
    { label: 'Connect your bank', sub: 'On Expenses, in ⋯', to: '/expenses', icon: 'bank', words: 'link plaid account' },
    { label: 'Add income', to: '/income?do=add-income', icon: 'cash', words: 'money in payment' },
    { label: 'Log rent paid', to: '/income?do=log-rent', icon: 'check', words: 'confirm rent mark paid payment received' },
    { label: "Log last month's rent", to: '/income?do=lmr', icon: 'cash', words: 'lmr deposit last month' },
    { label: 'Request payment', sub: 'A bill for a tenant to pay', to: '/income?do=request-bill', icon: 'cash', words: 'request bill payment outstanding balance owing owed arrears invoice charge hydro water gas utility share parking nsf damage key tenant owes outstanding' },
    { label: 'Confirm rent', sub: 'Pick the tenant', to: '/tenants?pick=pay', icon: 'check', words: 'log rent paid mark payment received' },
    { label: 'Lease', sub: 'Prepare, view, sign or download · pick the tenant', to: '/tenants?pick=lease', icon: 'paper', words: 'prepare lease view sign signature download pdf' },
    { label: 'Raise rent', sub: 'Pick the tenant', to: '/tenants?pick=raise', icon: 'trend', words: 'increase n1 rent' },
    { label: 'Inspection', sub: 'Move-in or move-out · pick the tenant', to: '/tenants?pick=inspect', icon: 'check', words: 'inspect property move in move out condition report photos' },
    { label: 'Notify tenant', sub: 'A visit, a payment request or a message', to: '/tenants?pick=notify', icon: 'send', words: 'message email tell notice other visit' },
    { label: 'Apply credit to a bill', sub: 'Pick the tenant', to: '/tenants?pick=credit', icon: 'cash', words: 'overpaid overpayment credit bill' },
    { label: 'End lease', sub: 'Pick the tenant', to: '/tenants?pick=end', icon: 'door', words: 'move out terminate' },
    { label: 'Tenant ledger', sub: 'Pick the tenant', to: '/tenants?pick=ledger', icon: 'chart', words: 'history payments balance ledger' },
    { label: 'Tenant statement', sub: 'Pick the tenant', to: '/tenants?pick=statement', icon: 'print', words: 'print rent statement' },
    { label: 'Import from a spreadsheet', sub: 'Properties, units, tenants and rent received', to: '/rentals?do=import', icon: 'paper', words: 'excel xlsx csv upload onboarding import bulk portfolio template spreadsheet' },
    { label: 'Download spreadsheet template', sub: 'Blank, with required and optional columns', to: '/rentals?do=template', icon: 'paper', words: 'excel xlsx csv template blank onboarding spreadsheet' },
    { label: 'Download my portfolio', sub: 'Your properties, units, tenants and rent, as a spreadsheet', to: '/rentals?do=portfolio', icon: 'download', words: 'excel xlsx export backup spreadsheet portfolio' },
    { label: 'Bills summary', sub: 'Owed and paid, by tenant', to: '/income/bills', icon: 'receipt', words: 'bills owed paid outstanding summary utilities hydro water gas tenant' },
    { label: 'Edit a payment', sub: 'On Income: what it was for, or add the bill', to: '/income', icon: 'edit', words: 'change income bill copy document label' },
    { label: 'Regular costs you may be missing', sub: 'On Expenses', to: '/expenses', icon: 'receipt', words: 'snow removal lawn cleaning pest junk keys locks batteries stamps driving legal management' },
    { label: 'Add other income', to: '/income?do=other-income', icon: 'cash', words: 'parking laundry bill share utilities' },
    { label: 'Send a receipt', sub: 'Open a payment on Income', to: '/income', icon: 'mail', words: 'rent receipt email resend' },
    { label: 'Notify tenants of a visit', to: '/paperwork/notices?visit=new', icon: 'calendar', words: 'inspection maintenance repair entry notice' },
    { label: 'Repair requests', sub: 'From tenants, with photos', to: '/repairs', icon: 'wrench', words: 'repair fix broken maintenance request leak plumber electrician' },
    { label: 'Add a repair request', sub: 'A tenant called or texted', to: '/repairs?add=1', icon: 'wrench', words: 'repair fix broken maintenance' },
    { label: 'Contractors', sub: 'The people who fix things', to: '/repairs/contractors', icon: 'user', words: 'contractor plumber electrician handyman trades vendor' },
    { label: 'Invite to the tenant portal', sub: 'Pick the tenant', to: '/tenants?pick=portal', icon: 'mail', words: 'tenant portal invite access sign in login' },
    { label: 'Tenant insurance', sub: 'Pick the tenant', to: '/tenants?pick=insurance', icon: 'shield', words: 'insurance policy liability expiry' },
    { label: 'Find a tenant', to: '/find', icon: 'search', words: 'vacant listing application form advertise' },
    { label: 'Send the application form', to: '/find', icon: 'send', words: 'apply applicant rental application' },
    { label: 'Leases', to: '/paperwork/leases', icon: 'paper', words: 'lease signed contract view' },
    { label: 'Forms and notices', to: '/paperwork/forms', icon: 'paper', words: 'ltb n4 n1 n12 form notice eviction' },
    { label: 'Notices and letters sent', to: '/paperwork/notices', icon: 'mail', words: 'history letters reminders' },
    { label: 'Taxes', to: '/paperwork/taxes', icon: 'percent', words: 't776 tax return cra year' },
    { label: 'Returns', sub: 'Portfolio: rent left over and mortgage paid off', to: '/portfolio/returns', icon: 'chart', words: 'cash flow profit money summary return month by month where rent goes' },
    { label: 'Net worth', sub: 'Portfolio: today and in 10 years', to: '/portfolio', icon: 'trend', words: 'equity value projection worth future' },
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
    const who = t.names.join(' & ');
    const go = (d?: string) => `/rent/tenant/${t.id}${d ? `?do=${d}` : ''}`;
    a.push({ label: who, sub: 'Tenant', to: go(), icon: 'user', words: `tenant ${t.email ?? ''}` });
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
