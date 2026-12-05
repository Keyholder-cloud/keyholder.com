import { StatusPill } from './Guide';
import { Avatar } from './Art';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Lease, Unit } from '../data/types';
import { currentLine, receiptToSend, useStore } from '../data/store';
import { addDays, addMonths, fmtDay, fmtPeriod, periodOf } from '../lib/dates';
import { activeLease, byRoom, leasePlace, openRooms, paidOn, roomsLine, roomsPaid, roomsPill } from '../lib/finance';
import { allJourneyCards, hasMoveInInspection, isHidden, journeyLeases, leaseStep, openStep, prefKey, propertySteps, unitStep, type JourneyCard } from '../lib/journey';
import { keyholderScore, scoreKey } from '../lib/score';
import { inspectionWindowOpen } from '../lib/inspection';
import { banksOn, twoStepFlag } from '../data/api';
import { hasSilver, type Level } from '../lib/levels';
import { fmt } from '../lib/money';
import { bankToSort } from '../lib/bankrules';
import { FormWizard, SituationPicker } from './FormWizard';
import { LevelUpForm, ScoreRing } from './levels';
import { MarkRentPaid } from './forms';
import { Icon } from './Icon';
import { FloatMenu, type MenuItem } from './FloatMenu';
import { useNotifyItem } from './Notify';
import { MatchDrawer } from '../screens/Tray';
import { LateRentDrawer } from '../screens/Rentals';

// Home: one row per unit with a status and ONE button for the next step. The tenant journey
// (applied → approved → lease → moved in → paying → renewal → moving out) is tracked behind the scenes.

/** "⋯" menu: hide for a while, or ignore for good. */
function RowMenu({ k, extra = [] }: { k: string; extra?: MenuItem[] }) {
  const { act, today } = useStore();
  const pick = (pref: { hiddenUntil?: string; ignored?: boolean }) => act.setTodoPref(k, pref);
  return <FloatMenu items={[
    ...extra,
    { label: 'Hide for a day', icon: 'clock', onClick: () => pick({ hiddenUntil: addDays(today, 1) }) },
    { label: 'Hide for a week', icon: 'calendar', onClick: () => pick({ hiddenUntil: addDays(today, 7) }) },
    { label: 'Hide until next month', icon: 'calendar', onClick: () => pick({ hiddenUntil: `${periodOf(addMonths(today, 1))}-01` }) },
    { label: 'Ignore', icon: 'close', onClick: () => pick({ ignored: true }) },
  ]} />;
}

const shortLabel = (c: JourneyCard): string => {
  const s = c.step;
  switch (s.kind) {
    case 'confirm-payment': return 'Confirm';
    case 'send-receipt': return 'Send receipt';
    case 'reminder': return 'Send reminder';
    case 'form': return /inspection/i.test(s.text) ? 'Inspect property' : /lease/i.test(s.text) ? 'Prepare lease' : c.stage === 'renewal' ? 'Raise rent' : s.text;
    case 'deposit': return 'Settle deposit';
    case 'list-unit': return 'List unit';
    case 'send-form': return 'Send form';
    case 'review': return 'Review';
    case 'make-tenant': return 'Set up tenant';
    case 'mortgage': return 'See mortgage';
    case 'not-rent': return 'Not rent';
    case 'credit-bill': return 'Apply to a bill';
    case 'request-payment': return 'Request payment';
    case 'portal': return 'Invite to portal';
  }
};

/** Runs a journey step: inline when it can, otherwise opens the right form or page. */
export function StepButton({ c, noAdd }: { c: JourneyCard; noAdd?: boolean }) {
  const { act } = useStore();
  const nav = useNavigate();
  const [form, setForm] = useState(false);
  const [match, setMatch] = useState(false);
  const s = c.step;
  const run = () => {
    switch (s.kind) {
      case 'confirm-payment': if (s.leaseId) act.confirmMatch(s.txn.id, s.leaseId, s.period, true); else setMatch(true); break;
      case 'not-rent': act.ignoreTxn(s.txn.id); break;
      case 'send-receipt': act.approveMessage(s.message.id); break;
      case 'reminder': act.sendReminder(s.lease, s.line.period, s.tone); break;
      case 'form': setForm(true); break;
      case 'deposit': act.markDepositReturned(s.lease.id); break;
      case 'list-unit': case 'send-form': case 'review': case 'make-tenant': nav(`/rent/property/${s.unit.propertyId}/find`); break;
      case 'mortgage': nav(`/rent/property/${s.mortgage.propertyId}/mortgage`); break;
      case 'credit-bill': nav(`/rent/tenant/${s.lease.tenantId}?do=credit`); break;
      case 'request-payment': nav(`/rent/tenant/${s.lease.tenantId}?do=balance`); break;
      case 'portal': nav(`/rent/tenant/${s.lease.tenantId}?do=portal`); break;
    }
  };
  return (
    <>
      <button className={`btn ${c.urgent || s.kind !== 'mortgage' ? 'primary' : ''}`} onClick={run}>{shortLabel(c)}</button>
      {/* A vacant unit or room: list it, or add the tenant you already found. */}
      {(s.kind === 'list-unit' || s.kind === 'send-form' || s.kind === 'review') && !noAdd && <button className="btn add-tenant-quick" onClick={() => nav(`/rent/property/${s.unit.propertyId}/add-tenant?unit=${s.unit.id}`)}><Icon name="plus" size={16} />Add tenant</button>}
      {form && s.kind === 'form' && <FormWizard lease={s.lease} formId={s.formId} onClose={() => setForm(false)} />}
      {match && s.kind === 'confirm-payment' && <MatchDrawer item={{ kind: 'match', id: s.txn.id, txn: s.txn, suggestion: null }} onClose={() => setMatch(false)} />}
    </>
  );
}

function statusFor(state: ReturnType<typeof useStore>['state'], lease: Lease | undefined, c: JourneyCard | null, today: string, free?: number): { label: string; tone: string } {
  if (!lease) {
    if (c?.step.kind === 'review') return { label: `${c.step.count} application${c.step.count > 1 ? 's' : ''}`, tone: 'due' };
    if (c?.step.kind === 'make-tenant') return { label: 'Offer accepted', tone: 'paid' };
    if (free) return { label: `${free} room${free > 1 ? 's' : ''} free`, tone: 'vacant' };
    if (c?.step.kind === 'send-form') return { label: 'Empty · listed', tone: 'vacant' };
    return { label: 'Empty', tone: 'vacant' };
  }
  // Paid (this month, or the first month paid ahead): say so, whatever the next step is.
  const paidLine = currentLine(state, lease, today)!;
  // "Rent paid" once the receipt has gone out; until then the receipt is the thing to do.
  if (paidLine.state === 'paid' && receiptToSend(state, paidLine)) return { label: 'Receipt to send', tone: 'due' };
  if (paidLine.state === 'paid') { const d = paidOn(paidLine); return { label: d ? `Rent paid · ${fmtDay(d)}` : 'Rent paid', tone: 'paid' }; }
  if (c?.stage === 'lease' || c?.stage === 'moved-in') return { label: 'Moving in', tone: 'due' };
  if (c?.stage === 'moving-out') return { label: 'Moving out', tone: 'due' };
  if (c?.step.kind === 'confirm-payment') return { label: 'Rent to confirm', tone: 'due' };
  // A lease that starts later (moving in next month): no rent is due yet.
  if (lease.start > today && periodOf(lease.start) > periodOf(today)) return { label: `Rent starts ${fmtDay(lease.start)}`, tone: 'due' };
  const line = currentLine(state, lease, today)!;
  if (line.state === 'paid') { const d = paidOn(line); return { label: d ? `Rent paid · ${fmtDay(d)}` : 'Rent paid', tone: 'paid' }; }
  if (line.state === 'late') return { label: `Rent late · ${line.daysLate} day${line.daysLate === 1 ? '' : 's'}`, tone: 'late' };
  if (line.state === 'partial') return { label: `${fmt(line.charge - line.paid)} rent owed`, tone: line.daysLate > 0 ? 'late' : 'partial' };
  if (line.state === 'due') return { label: 'Rent due today', tone: 'due' };
  return { label: `Rent due ${fmtDay(line.due)}`, tone: 'due' };
}

/**
 * One unit on Home. A unit rented as a whole is one line, however many people share the lease.
 * A unit rented by the room has a line for the unit, with a line per rented room underneath (each works like a
 * whole unit: Mark paid, Send receipt, Rent paid), plus one for its free rooms.
 */
function UnitLine({ unit }: { unit: Unit }) {
  const { state, today } = useStore();
  if (!byRoom(unit)) return <RentLine unit={unit} lease={activeLease(state, unit.id, today)} card={unitStep(state, unit, today)} />;
  const leases = journeyLeases(state, unit, today);
  const running = leases.filter((l) => !l.end || l.end >= today);
  const free = openRooms(state, unit, today);
  // A room whose tenant just left can still have move-out steps; they show on the free-rooms line.
  const freeCard = leases.filter((l) => l.end && l.end < today).map((l) => leaseStep(state, l, today)).find(Boolean) ?? openStep(state, unit, today);
  const prop = state.properties.find((p) => p.id === unit.propertyId);
  const sum = roomsPaid(state, unit, today);
  const pill = roomsPill(sum, fmtDay);
  // Rooms fold under their unit (closed at first, so Home stays short); the arrow opens them.
  const [open, setOpen] = useState(false);
  const rooms = running.length + (free.length > 0 ? 1 : 0);
  // Receipts waiting in the folded rooms: say so on the unit's line, so they are not missed.
  const toSend = state.messages.filter((m) => m.kind === 'receipt' && m.status === 'draft' && running.some((l) => l.id === m.leaseId)).length;
  return (
    <>
      <li className={`rent-row unit-head${sum.late ? ' late' : ''}${open ? ' open' : ''}`}>
        <Link to={`/rent/property/${unit.propertyId}`} className="who-link">
          <span className="unit-ic" aria-hidden><Icon name="door" size={20} /></span>
          <span className="who-text" title={`${prop?.nickname} · ${roomsLine(state, unit, today)}`}><span className="who">Unit {unit.label} · by the room</span></span>
        </Link>
        <StatusPill tone={pill.tone} meaning={sum.rented ? "Each room's rent is tracked on its own row underneath." : undefined}>{pill.tone === 'paid' && <Icon name="check" size={16} />}{pill.label}</StatusPill>
        <span className="row-act">
          {!open && toSend > 0 && <button type="button" className="btn primary rooms-send" id={`rooms-send-${unit.id}`} onClick={() => setOpen(true)}><Icon name="send" size={15} />{toSend === 1 ? '1 receipt to send' : `${toSend} receipts to send`}</button>}
          {free.length > 0 && (open || !toSend) && <Link className="btn add-tenant-quick" id={`home-add-${unit.id}`} to={`/rent/property/${unit.propertyId}/add-tenant?unit=${unit.id}`}><Icon name="plus" size={16} />Add tenant</Link>}
          <button type="button" className="rooms-toggle" id={`rooms-${unit.id}`} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the ${rooms} rooms of Unit ${unit.label}`} title={open ? 'Hide the rooms' : 'Show the rooms'} onClick={() => setOpen((x) => !x)}><Icon name="next" size={16} /></button>
        </span>
      </li>
      {open && running.map((l) => <RentLine key={l.id} unit={unit} lease={l} card={leaseStep(state, l, today)} room />)}
      {open && free.length > 0 && <RentLine unit={unit} card={freeCard} free={free.length} room />}
    </>
  );
}

/** `room`: a room of a unit rented by the room, shown underneath the unit's line. */
function RentLine({ unit, lease, card, free, room }: { unit: Unit; lease?: Lease; card: JourneyCard | null; free?: number; room?: boolean }) {
  const { state, act, today } = useStore();
  const nav = useNavigate();
  const [pay, setPay] = useState(false);
  const [late, setLate] = useState(false);
  const [inspect, setInspect] = useState(false);
  const tenant = lease ? state.tenants.find((t) => t.id === lease.tenantId) : undefined;
  const prop = state.properties.find((p) => p.id === unit.propertyId);
  const visible = card && !isHidden(state, prefKey(card), today) ? card : null;
  const st = statusFor(state, lease, card, today, free);
  const line = lease ? currentLine(state, lease, today) : undefined;
  // Fallback when nothing is due or the step is hidden: the plain rent action.
  let fallback: React.ReactNode = null;
  if (!visible && lease && line) {
    if (line.state === 'late' || (line.state === 'partial' && line.daysLate > 0)) fallback = <button className="btn" onClick={() => setLate(true)}>Late rent options</button>;
    else if (line.state !== 'paid') fallback = <button className="btn" onClick={() => setPay(true)}>Mark paid</button>;
    else { const r = receiptToSend(state, line); if (r) fallback = <button className="btn primary" onClick={() => act.resendReceipt(r.id)}>Send receipt</button>; }
  }
  // Paid and nothing left to do (the receipt is sent): the pill says so, with the day it was paid.
  const done = line?.state === 'paid' && !visible && !receiptToSend(state, line);
  const doneReceipt = line?.state === 'paid' ? line.payments.map((p) => state.receipts.find((r) => r.paymentId === p.id && r.status !== 'superseded')).find(Boolean) : undefined;
  // ⋯ Notify tenant: a visit, the balance owing, or any other message.
  const [notifyItems, notifyDrawer] = useNotifyItem(lease);
  const visitItem: MenuItem = notifyItems[0] ?? { label: 'Notify of a visit', icon: 'calendar', onClick: () => nav(`/paperwork/notices?visit=${unit.id}`) };
  const billItems: MenuItem[] = notifyItems.slice(1);
  // A new tenancy's lease and move-in inspection can be skipped for this property only.
  const newSteps = visible && lease && (visible.stepKey === 'lease' || visible.stepKey === 'move-in-inspection' || visible.stepKey === 'portal');
  const skipItems: MenuItem[] = newSteps && lease ? [
    ...(!lease.skipInspection && visible!.stepKey !== 'portal' ? [{ label: 'Skip inspection', icon: 'next', onClick: () => act.saveLease({ ...lease, skipInspection: true }) }] : []),
    ...(!lease.skipLease && visible!.stepKey === 'lease' ? [{ label: 'Skip lease', icon: 'next', onClick: () => act.saveLease({ ...lease, skipLease: true }) }] : []),
    ...(visible!.stepKey === 'portal' ? [{ label: 'Skip portal invite', icon: 'next', onClick: () => act.saveLease({ ...lease, skipPortal: true }) }] : []),
  ] : [];
  // A new tenancy's move-in inspection: beside Prepare lease (both are next), and in ⋯ once skipped, so it can still be done
  // (for a month after the tenancy starts, or until it is done).
  const inspectionOpen = !!lease && inspectionWindowOpen(lease, today) && !hasMoveInInspection(state, lease.id);
  const inspectBeside = inspectionOpen && visible?.stepKey === 'lease' && !lease!.skipInspection;
  const inspectItems: MenuItem[] = inspectionOpen && !inspectBeside && visible?.stepKey !== 'move-in-inspection' ? [{ label: 'Inspect property', icon: 'check', onClick: () => setInspect(true) }] : [];
  const meaning = done ? (line.payments.length ? 'Rent for this month is in, and the receipt was sent. Nothing left to do.' : 'Rent for this month counts as paid. Nothing left to do.') : undefined;
  return (
    <li className={`rent-row${room ? ' room-row' : ''}${st.tone === 'late' ? ' late' : ''}`}>
      {tenant ? (
        <Link to={`/rent/tenant/${tenant.id}`} className="who-link">
          <Avatar name={tenant.names.join(' & ')} size={42} />
          <span className="who-text" title={`${tenant.names.join(' & ')} · ${prop?.nickname} · ${leasePlace(unit, lease)} · ${fmt(lease!.rent)}`}><span className="who">{tenant.names.map((n) => n.split(' ')[0]).join(' & ')} · {lease?.room ?? `Unit ${unit.label}`}</span></span>
        </Link>
      ) : (
        <Link to={`/rent/property/${unit.propertyId}/find`} className="who-link">
          <span className="unit-ic" aria-hidden><Icon name="door" size={20} /></span>
          <span className="who-text" title={`${prop?.nickname} · ${free ? roomsLine(state, unit, today) : 'empty'}`}><span className="who">{free ? `${unit.label} · ${free} free` : `Unit ${unit.label}`}</span></span>
        </Link>
      )}
      <StatusPill tone={st.tone} meaning={meaning}>{st.tone === 'paid' && <Icon name="check" size={16} />}{st.label}</StatusPill>
      <span className="row-act">
        {visible ? <StepButton c={visible} noAdd={room} /> : fallback}
        {inspectBeside && <button className="btn inspect-beside" onClick={() => setInspect(true)}>Inspect property</button>}
        {/* ⋯ on every rented unit: notify everyone of a visit; plus hide this step, or resend the receipt. */}
        {visible ? <RowMenu k={prefKey(visible)} extra={lease ? [...inspectItems, ...skipItems, visitItem, ...billItems] : []} />
          : lease && <FloatMenu label="More for this unit" items={[...inspectItems, ...(doneReceipt ? [{ label: 'Resend receipt', icon: 'send' as const, onClick: () => act.resendReceipt(doneReceipt.id) }] : []), visitItem, ...billItems]} />}
      </span>
      {inspect && lease && <SituationPicker lease={lease} only="inspection" onClose={() => setInspect(false)} />}
      {notifyDrawer}
      {pay && lease && <MarkRentPaid leaseId={lease.id} onClose={() => setPay(false)} />}
      {late && lease && <LateRentDrawer lease={lease} onClose={() => setLate(false)} />}
    </li>
  );
}

/** Home's rent list: one row per unit, plus property lines (mortgage) and a way back to hidden steps. */
export function RentRows() {
  const { state, act, today } = useStore();
  const units = state.units.filter((u) => state.properties.some((x) => x.id === u.propertyId && !x.archived));
  const props = propertySteps(state, today);
  const tucked = allJourneyCards(state, today).filter((c) => isHidden(state, prefKey(c), today));
  const [showTucked, setShowTucked] = useState(false);
  return (
    <section className="section" data-tour="rent">
      <h2 className="section-title">Rent · {fmtPeriod(periodOf(today))}</h2>
      <div className="sheet tight">
        <ul className="rent-list">{units.map((u) => <UnitLine key={u.id} unit={u} />)}</ul>
        {props.filter((c) => !isHidden(state, prefKey(c), today)).map((c) => (
          <div key={c.id} className="prop-line">
            <span><Icon name="bank" size={18} /> {c.subtitle} mortgage renews in {c.text.match(/\d+/)?.[0]} days</span>
            <span className="row-act"><StepButton c={c} /><RowMenu k={prefKey(c)} /></span>
          </div>
        ))}
        {bankToSort(state).length > 0 && (
          <div className="prop-line">
            <span><Icon name="bank" size={18} /> {bankToSort(state).length} bank transaction{bankToSort(state).length > 1 ? 's' : ''} to sort (bills, mortgage)</span>
            <span className="row-act"><Link className="btn primary" to="/expenses">Review</Link></span>
          </div>
        )}
      </div>
      {tucked.length > 0 && (
        <p className="small soft" style={{ marginTop: 10 }}>{tucked.length} hidden or ignored · <button className="linkish" onClick={() => setShowTucked((x) => !x)}>{showTucked ? 'Done' : 'Show'}</button></p>
      )}
      {showTucked && (
        <ul className="rows sheet" style={{ padding: '0 16px' }}>{tucked.map((c) => (
          <li key={prefKey(c)} className="row" style={{ gridTemplateColumns: '1fr auto' }}>
            <span><span className="title">{c.text}</span><span className="sub" style={{ display: 'block' }}>{c.title} · {state.todoPrefs[prefKey(c)]?.ignored ? 'Ignored' : `Hidden until ${state.todoPrefs[prefKey(c)]?.hiddenUntil}`}</span></span>
            <button className="btn small" onClick={() => act.setTodoPref(prefKey(c), null)}>Bring back</button>
          </li>
        ))}</ul>
      )}
    </section>
  );
}

/** Keyholder score: a list to choose from — top items first, the rest one tap away. */
export function ScoreList() {
  const { state, today } = useStore();
  const nav = useNavigate();
  const { act } = useStore();
  const { score, todo, hidden, stage, stages } = useMemo(() => keyholderScore(state, today, banksOn(), twoStepFlag()), [state, today]);
  const [all, setAll] = useState(false);
  const now = stages.find((s) => s.n === stage);
  const [form, setForm] = useState<{ to: Level; pid: string } | null>(null);
  const p = form ? state.properties.find((x) => x.id === form.pid) : undefined;
  return (
    <section className="section" id="score">
      <h2 className="section-title">Finish setting up · {score}% done</h2>
      <div className="sheet">
        <div className="score-hero"><ScoreRing score={score} big /><div>
          <p style={{ margin: 0 }}>{score >= 100 ? <strong>All set. Keyholder is working for you in full.</strong> : now ? <><strong>Stage {now.n} of 4: {now.title}</strong><span className="small soft" style={{ display: 'block' }}>{now.sub}</span></> : null}</p>
          <ol className="stage-bar" aria-label="Stages">{stages.map((s) => (
            <li key={s.n} className={`${s.pct >= 100 ? 'done' : s.n === stage ? 'now' : 'later'}`} title={`${s.title}: ${s.pct}%`}>
              <i style={{ ['--w' as string]: `${s.pct}%` }} /><span>{s.title}</span>
            </li>
          ))}</ol>
        </div></div>
        {todo.length > 0 && <ul className="rows">{(all ? todo : todo.slice(0, 3)).map((i) => {
          const pr = i.propertyId ? state.properties.find((x) => x.id === i.propertyId) : undefined;
          return (
            <li key={i.id} className="row" style={{ gridTemplateColumns: '48px 1fr auto' }}>
              <span className="pts">+{Math.max(1, Math.round(i.points - i.earned))}</span>
              <span className="title">{i.text}</span>
              <span className="row-act">
                <button className="btn small" onClick={() => {
                  // Go there (the setup popup closes); "what you paid" opens its form on the property's Value tab.
                  if (i.levelUp && pr) nav(i.levelUp === 'gold' && hasSilver(pr) ? `/rent/property/${pr.id}/mortgage` : `/rent/property/${pr.id}/value?open=paid`);
                  else nav(i.to);
                }}>Do it</button>
                <RowMenu k={scoreKey(i)} />
              </span>
            </li>
          );
        })}</ul>}
        {todo.length > 3 && <button className="btn ghost small" onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${todo.length}`}</button>}
        {hidden.length > 0 && <p className="small soft" id="score-hidden" style={{ margin: '10px 0 0' }}>{hidden.length} step{hidden.length === 1 ? '' : 's'} hidden for now. <button className="btn ghost small" id="score-unhide" onClick={() => hidden.forEach((i) => act.setTodoPref(scoreKey(i), null))}>Show {hidden.length === 1 ? 'it' : 'them'}</button></p>}
      </div>
      {form && p && <LevelUpForm property={p} to={form.to} onClose={() => setForm(null)} />}
    </section>
  );
}
