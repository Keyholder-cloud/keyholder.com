import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../data/store';
import { api, currentLimits, currentPlan, serverMode, setUser, useConn } from '../data/api';
import type { AppState } from '../data/types';
import { Drawer } from './ui';
import { usePrices } from '../data/pricing';
import { fmtPrice, FREE_PROPERTIES, FREE_UNITS, limitsFor, PLAN_FEATURES, PLAN_NAME, planFor, PLUS_UNITS, usage, type PlanId, type Prices } from '../data/plans';
import { Icon } from './Icon';

// Plans. Free: 1 property with up to 2 units and everything day to day (rent, receipts, reminders, expenses,
// statement uploads, notices and forms, applications, taxes). Plus: up to 10 units. Pro: any number of units and
// bank connection (with Check now). Free accounts made before this change keep the old limit (2 properties).
// Card payments (Stripe) are not connected yet: "Upgrade" asks the Keyholder team to switch the account, and
// nobody is charged without agreeing.

export { FREE_PROPERTIES, FREE_UNITS };
const priceOf = (plan: PlanId, p: Prices) => (plan === 'plus' ? p.plusCents : plan === 'landlord' ? p.proCents : 0);

/** A new property is allowed on this plan. */
export const canAddProperty = (state: AppState) => usage(state).properties < currentLimits().properties;
/** This many more units are allowed on this plan. */
export const canAddUnits = (state: AppState, n = 1) => usage(state).units + n <= currentLimits().units;
/** The plan to ask for when more units (or bank connection) are needed. */
export const planNeeded = (state: AppState, moreUnits = 1, banks = false): PlanId => {
  const p = planFor(usage(state).units + moreUnits, banks);
  return p === 'starter' ? 'plus' : p;
};
/** "Adding a 3rd unit" etc.: why the plan is too small, in plain words. */
export const limitWhy = (what: 'property' | 'unit') => {
  const l = currentLimits();
  return what === 'property' ? `Your plan covers ${l.properties} propert${l.properties === 1 ? 'y' : 'ies'}` : `Your plan covers ${l.units} units`;
};

/** "Part of Plus/Pro": what it adds, and a way to ask for it (card payments are not open yet). */
export function useUpgrade(): [(why: string, plan?: PlanId) => void, React.ReactNode] {
  const [ask, setAsk] = useState<{ why: string; plan: PlanId } | null>(null);
  return [(why, plan = 'landlord') => setAsk({ why, plan }), ask && <UpgradeDrawer why={ask.why} plan={ask.plan} onClose={() => setAsk(null)} />];
}
function UpgradeDrawer({ why, plan, onClose }: { why: string; plan: PlanId; onClose: () => void }) {
  const prices = usePrices();
  const name = PLAN_NAME[plan];
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | string>('idle');
  const ask = async () => {
    setState('busy');
    try { await api('POST', '/api/support/tickets', { subject: `Upgrade to ${name}`, message: `Please switch my account to the ${name} plan. (Asked from: ${why})`, category: 'billing' }); setState('sent'); }
    catch (x) { setState((x as Error).message); }
  };
  const limits = limitsFor(plan);
  return (
    <Drawer title={`Part of ${name}`} onClose={onClose} footer={state === 'sent' ? <button className="btn primary" onClick={onClose}>Done</button> : <><button className="btn ghost" onClick={onClose}>Not now</button><button className="btn primary" id="upgrade-ask" disabled={state === 'busy'} onClick={ask}>Upgrade to {name}</button></>}>
      <p style={{ marginTop: 0 }}><strong>{why}</strong>: {name} has it ({fmtPrice(priceOf(plan, prices))} a month{limits.units === Infinity ? ', any number of units' : `, up to ${limits.units} units`}).</p>
      <ul className="billing-features">{PLAN_FEATURES[plan].map((f) => <li key={f}><Icon name="check" size={16} />{f}</li>)}</ul>
      {state === 'sent' ? <p className="callout pine" role="status" id="upgrade-sent"><Icon name="check" size={16} /> Request sent. We will switch your account and confirm by email. You are not charged until card payments open, and we ask first.</p>
        : typeof state === 'string' && !['idle', 'busy'].includes(state) ? <p className="small acct-error" role="alert">{state}</p>
        : <p className="small soft">Your first {FREE_UNITS} units stay free. <Link to="/settings/billing" onClick={onClose}>See your plan</Link></p>}
    </Drawer>
  );
}

export function Billing() {
  const { state } = useStore();
  const { user } = useConn();
  const prices = usePrices();
  const use = usage(state);
  // The live account's plan comes from the server; the browser-only preview shows Pro (and can switch, to try it).
  const [previewPlan, setPreviewPlan] = useState<PlanId>('landlord');
  const plan: PlanId = serverMode() ? currentPlan() : previewPlan;
  const lim = limitsFor(plan, !!user?.legacyFree);
  const [upgrade, upgradeScreen] = useUpgrade();
  const [cancel, setCancel] = useState<'ask' | 'busy' | string | null>(null);
  const doCancel = async () => {
    if (!serverMode()) { setPreviewPlan('starter'); setCancel(null); return; }
    setCancel('busy');
    try { await api('POST', '/api/billing/cancel'); if (user) setUser({ ...user, plan: 'starter' }); setCancel(null); }
    catch (x) { setCancel((x as Error).message); }
  };
  const order: PlanId[] = ['starter', 'plus', 'landlord'];
  const tier = (id: PlanId) => {
    const on = plan === id;
    const up = order.indexOf(id) > order.indexOf(plan);
    return (
      <div key={id} className={`bill-tier${id === 'landlord' ? ' best' : ''}${on ? ' on' : ''}`} id={`tier-${id}`}>
        {on ? <span className="bill-flag on"><Icon name="check" size={13} />Your plan</span> : id === 'landlord' ? <span className="bill-flag">Banks</span> : null}
        <span className={`bill-ic ${id === 'landlord' ? 'lilac' : id === 'plus' ? 'sky' : 'mint'}`}><Icon name={id === 'starter' ? 'home' : 'users'} size={22} /></span>
        <h3>{PLAN_NAME[id]}</h3>
        <p className="bill-amt">{id === 'starter' ? 'Free' : <>{fmtPrice(priceOf(id, prices))}<span>a month</span></>}</p>
        <p className="bill-per">{id === 'starter' ? (on && user?.legacyFree ? 'Free for good: 2 properties, as when you joined' : `1 property, up to ${FREE_UNITS} units, free for good`) : id === 'plus' ? `Up to ${PLUS_UNITS} units` : 'Any number of units, plus your banks'}</p>
        <ul>{PLAN_FEATURES[id].map((f) => <li key={f}><Icon name="check" size={15} />{f}</li>)}</ul>
        {on ? (id !== 'starter'
          ? <button className="btn ghost" id="billing-cancel" onClick={() => setCancel('ask')}>Switch to Free</button>
          : <button className="btn" disabled>Current plan</button>)
          : up
            ? <button className={`btn${id === 'landlord' ? ' primary' : ''}`} id={id === 'landlord' ? 'billing-upgrade' : 'billing-upgrade-plus'} onClick={() => (serverMode() ? upgrade(id === 'landlord' ? 'Any number of units and bank connection' : `Up to ${PLUS_UNITS} units`, id) : setPreviewPlan(id))}>Upgrade to {PLAN_NAME[id]}</button>
            : <button className="btn" id={id === 'starter' ? 'billing-downgrade' : 'billing-downgrade-plus'} onClick={() => (id === 'starter' ? setCancel('ask') : serverMode() ? upgrade('Switching to Plus', 'plus') : setPreviewPlan('plus'))}>Switch to {PLAN_NAME[id]}</button>}
      </div>
    );
  };
  const of = (n: number) => (n === Infinity ? null : <small> of {n}</small>);
  const over = use.properties > lim.properties || use.units > lim.units;
  return (
    <section className="section billing" id="billing">
      <div className="bill-summary" id="billing-usage">
        <div><span>Plan</span><strong>{PLAN_NAME[plan]}</strong></div>
        <div><span>Properties</span><strong>{use.properties}{of(lim.properties)}</strong></div>
        <div><span>Units</span><strong>{use.units}{of(lim.units)}</strong></div>
        <div><span>Monthly</span><strong>{plan === 'starter' ? 'Free' : fmtPrice(priceOf(plan, prices))}</strong></div>
      </div>
      {over && <p className="small soft bill-note">{PLAN_NAME[plan]} covers {lim.properties === Infinity ? '' : `${lim.properties} propert${lim.properties === 1 ? 'y' : 'ies'}, `}{lim.units === Infinity ? 'any number of units' : `${lim.units} units`}: everything you have stays, and adding more needs {PLAN_NAME[planFor(use.units + 1) === 'starter' ? 'plus' : planFor(use.units + 1)]}.</p>}
      <h2 className="section-title">Plans</h2>
      <div className="bill-tiers three" id="billing-plan">{order.map(tier)}</div>
      {upgradeScreen}
      {cancel && (
        <Drawer title="Switch to Free?" onClose={() => setCancel(null)} footer={<><button className="btn ghost" onClick={() => setCancel(null)}>Keep {PLAN_NAME[plan]}</button><button className="btn primary" id="billing-cancel-go" disabled={cancel === 'busy'} onClick={doCancel}>{cancel === 'busy' ? 'Switching…' : 'Switch to Free'}</button></>}>
          <p style={{ marginTop: 0 }}>You move to the Free plan straight away. Everything you have stays.</p>
          <ul className="billing-features locked">{(plan === 'landlord' ? PLAN_FEATURES.landlord.slice(1) : PLAN_FEATURES.plus.slice(1)).map((f) => <li key={f}><Icon name="lock" size={16} />{f}</li>)}</ul>
          <p className="small soft">These stop: {plan === 'landlord' ? 'connected banks stay as they are, but you can\'t add a new one or press Check now, and ' : ''}you can't add more than {FREE_PROPERTIES} property or {FREE_UNITS} units. You can upgrade again any time.</p>
          {!['ask', 'busy'].includes(cancel) && <p className="small acct-error" role="alert">{cancel}</p>}
        </Drawer>
      )}

      <h2 className="section-title">Payment</h2>
      <div className="bill-pay" id="billing-pay">
        <span className="bill-pay-ic"><Icon name="cash" size={20} /></span>
        <div><strong>No card on file</strong><p>You won't be charged until card payments open, and Keyholder will ask you first. Your card and invoices will show here then.</p></div>
        <span className="bill-pill">Nothing due</span>
      </div>
    </section>
  );
}
