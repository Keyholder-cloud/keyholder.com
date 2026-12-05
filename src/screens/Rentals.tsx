import { canDeleteUnit, DeleteUnitDrawer } from '../components/PropertyActions';
import { DeleteTenantDrawer, EndLeaseDrawer } from '../components/TenantActions';
import { PageSub, StatusPill } from '../components/Guide';
import { OfficialPdfButton } from '../components/OfficialForm';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import type { Applicant, Lease, Listing, Notice, Tenant, Unit } from '../data/types';
import { portalStatus, usePortalPeople } from '../data/portal';
import { currentLine, receiptToSend, unitTenant, useStore } from '../data/store';
import { api, serverMode } from '../data/api';
import { canAddProperty, canAddUnits, limitWhy, planNeeded, useUpgrade } from '../components/Billing';
import { PLAN_NAME } from '../data/plans';
import { activeLeases, byRoom, currentLeases, hasSpace, leaseLedger, monthlyDue, openRooms, paidOn, roomsLine, roomsPaid, roomsPill } from '../lib/finance';
import { applicantPeople } from '../lib/people';
import { LeaseView } from '../components/Lease';
import { useDo } from '../lib/actions';
import { useSpreadsheet } from '../components/Spreadsheet';
import { addDays, daysBetween, fmtDate, fmtDay, fmtPeriod } from '../lib/dates';
import { arrears, nextNotice, propertyOf } from '../lib/notices';
import { AUTHORITY_URL, formsFor } from '../lib/forms';
import { FormWizard } from '../components/FormWizard';
import { reminderStage, trayItems } from '../lib/tray';
import { province } from '../lib/jurisdiction';
import { fmt, fmt0 } from '../lib/money';
import { propertyLevel } from '../lib/levels';
import { byValue } from '../lib/score';
import { MarkRentPaid, PropertyForm, TenancyForm, UnitForm } from '../components/forms';
import { Drawer, Empty, Field, MoneyInput, Seg, Stamp } from '../components/ui';
import { Icon } from '../components/Icon';
import { MatchDrawer, ReminderDrawer } from './Tray';
import { FloatMenu as UnitMenu, type MenuItem } from '../components/FloatMenu';
import { useNotifyItem } from '../components/Notify';
import { SceneEmptyHome } from '../components/Art';

// Rentals: every property and unit, and everything about running them.

/**
 * Money that came into a connected bank while rent is owed: "Whose rent?" or "Not rent" (remembered for that
 * sender). Shown here and on Home; never in Settings.
 */
function BankDeposits() {
  const { state, act, today } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const owed = currentLeases(state, today).some((l) => leaseLedger(l, state.payments, today).some((x) => x.paid < x.charge));
  const items = trayItems(state, today).flatMap((t) => (t.kind === 'match' ? [t] : []));
  if (!owed || !items.length) return null;
  const item = items.find((t) => t.id === open);
  return (
    <section className="section" id="bank-deposits">
      <h2 className="section-title"><span className="title-ic-inline"><Icon name="bank" size={18} />From your bank · {items.length} to check</span></h2>
      <div className="sheet tight"><ul className="unit-list">{items.map((t) => {
        const who = t.suggestion ? state.tenants.find((x) => x.id === state.leases.find((l) => l.id === t.suggestion!.leaseId)?.tenantId)?.names[0] : undefined;
        return (
          <li key={t.id} className="unit-row bank-row">
            <span className="unit-label long">{state.banks.find((b) => b.id === t.txn.bankId)?.bank ?? 'Bank'}</span>
            <span className="unit-who"><strong>{fmt(t.txn.amount)} from {t.txn.payer}</strong><span>{fmtDate(t.txn.date)} · {who ? `Looks like ${who}'s rent` : 'Is it rent?'}</span></span>
            <span />
            <span className="row-act">
              <button className="btn primary" onClick={() => setOpen(t.id)}>{who ? 'Confirm' : 'Rent or bill?'}</button>
              <button className="btn ghost" onClick={() => act.ignoreTxn(t.txn.id)}>Not rental income</button>
            </span>
          </li>
        );
      })}</ul></div>
      {item && <MatchDrawer item={item} onClose={() => setOpen(null)} />}
    </section>
  );
}

export function Rentals() {
  const { state, today } = useStore();
  const d = useDo();
  const [addProp, setAddProp] = useState(() => d === 'add-property' && canAddProperty(state));
  const props = byValue(state, today);
  // Free plan: 1 property (2 units); the button stays, greyed, and explains the upgrade.
  const [upgrade, upgradeScreen] = useUpgrade();
  const mayAdd = canAddProperty(state);
  const add = () => (mayAdd ? setAddProp(true) : upgrade(`${limitWhy('property')}. Adding another`, planNeeded(state)));
  // Spreadsheet: import (upload), or download the blank template or your portfolio (also from Home and search).
  const [sheetItems, sheetDrawer, openImport] = useSpreadsheet();
  return (
    <div className="page">
      <div className="page-head">
        <div><h1 className="title-ic"><span className="tile-ic sky" aria-hidden><Icon name="home" size={22} /></span>Rentals</h1><PageSub>Properties, units, tenants and notices</PageSub></div>
        <div className="btn-row"><UnitMenu id="sheet-menu" label="Spreadsheet" triggerClass="btn" trigger={<><Icon name="paper" size={16} />Spreadsheet<span aria-hidden className="notify-caret">▾</span></>} items={sheetItems} />
        <button className={`btn primary${mayAdd ? '' : ' locked'}`} id="add-property" title={mayAdd ? undefined : `${limitWhy('property')}. ${PLAN_NAME[planNeeded(state)]} adds more.`} onClick={add}><Icon name={mayAdd ? 'plus' : 'lock'} size={16} />Add property</button></div>
      </div>
      {upgradeScreen}
      {sheetDrawer}
      <BankDeposits />
      {!props.length && <div className="sheet"><Empty title="No properties yet." art={<SceneEmptyHome />} action={<div className="btn-row" style={{ justifyContent: 'center' }}><button className="btn primary" onClick={() => setAddProp(true)}>Add your first property</button><button className="btn" id="empty-import" onClick={openImport}><Icon name="paper" size={16} />Import from a spreadsheet</button></div>}>Start with the address. Units and tenants come next.</Empty></div>}
      {props.map((p) => <PropertyBlock key={p.id} propertyId={p.id} />)}
      <ArchivedList />
      {addProp && <PropertyForm onClose={() => setAddProp(false)} />}
    </div>
  );
}

/** Sold or no longer rented: kept for the records, with Restore. */
function ArchivedList() {
  const { state, act } = useStore();
  const gone = state.properties.filter((p) => p.archived);
  if (!gone.length) return null;
  return (
    <section className="section" id="archived">
      <h2 className="section-title">Archived properties</h2>
      <ul className="rows sheet" style={{ padding: '0 16px' }}>{gone.map((p) => (
        <li key={p.id} className="row archived-row">
          <span><span className="title">{p.nickname}</span><span className="sub" style={{ display: 'block' }}>{p.address}{p.archivedOn ? ` · ${p.archivedReason === 'not-rented' ? 'no longer rented' : 'sold'} ${fmtDate(p.archivedOn)}` : ''}</span></span>
          <span className="btn-row"><Link className="btn small ghost" to={`/rent/property/${p.id}`}>Open</Link><button className="btn small" onClick={() => act.restoreProperty(p.id)}>Restore</button></span>
        </li>
      ))}</ul>
    </section>
  );
}

function PropertyBlock({ propertyId }: { propertyId: string }) {
  const { state } = useStore();
  const p = state.properties.find((x) => x.id === propertyId)!;
  const units = state.units.filter((u) => u.propertyId === p.id);
  return (
    <section className="section">
      <Link to={`/rent/property/${p.id}`} className={`prop-strip ${propertyLevel(state, p)}`}>
        <span><strong>{p.nickname}</strong><span>{p.address}, {p.city}</span></span>
        <span className="prop-strip-go">Open <Icon name="next" size={18} /></span>
      </Link>
      <div className="sheet tight">
        {units.length === 0 ? <Empty title="No units yet." action={<Link className="btn" to={`/rent/property/${p.id}`}>Add a unit</Link>} /> : (
          <ul className="unit-list">{units.map((u) => <UnitRow key={u.id} unit={u} />)}</ul>
        )}
      </div>
    </section>
  );
}

/**
 * One row per unit: who lives there, this month's rent, and the one action that matters.
 * A unit rented by the room gets a row for the unit, with a row per rented room underneath (each works like a
 * whole unit) and one for its free rooms.
 */
export function UnitRow({ unit }: { unit: Unit }) {
  const { state, today } = useStore();
  if (!byRoom(unit)) {
    const { lease, tenant } = unitTenant(state, unit.id, today);
    return lease && tenant ? <LeaseRow unit={unit} lease={lease} tenant={tenant} /> : <VacantRow unit={unit} />;
  }
  const free = openRooms(state, unit, today);
  const sum = roomsPaid(state, unit, today);
  const pill = roomsPill(sum, fmtDay);
  return (
    <>
      <RoomsHead unit={unit} sum={sum} pill={pill} />
      {activeLeases(state, unit.id, today).map((l) => {
        const t = state.tenants.find((x) => x.id === l.tenantId);
        return t ? <LeaseRow key={l.id} unit={unit} lease={l} tenant={t} room /> : null;
      })}
      {free.length > 0 && <VacantRow unit={unit} free={free} room />}
    </>
  );
}

function RoomsHead({ unit, sum, pill }: { unit: Unit; sum: ReturnType<typeof roomsPaid>; pill: { label: string; tone: string } }) {
  const { state, today } = useStore();
  const tools = useUnitTools(unit);
  return (
    <>
      <li className={`unit-row unit-head${sum.late ? ' late' : ''}`}>
        <span className={`unit-label${unit.label.length > 2 ? ' long' : ''}`}>{unit.label}</span>
        <span className="unit-who"><strong>By the room</strong><span>{roomsLine(state, unit, today)}</span></span>
        <span className="unit-state"><StatusPill tone={pill.tone} meaning={sum.rented ? "Each room's rent is tracked on its own row underneath." : undefined}>{pill.tone === 'paid' && <Icon name="check" size={16} />}{pill.label}</StatusPill></span>
        <span className="row-act"><UnitMenu items={tools.items} /></span>
      </li>
      {tools.drawers}
    </>
  );
}

/** Edit unit and Delete unit (only a unit that never had a tenant), for a row's ⋯ menu, with their drawers. */
function useUnitTools(unit: Unit) {
  const { state } = useStore();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const items: MenuItem[] = [
    { label: 'Edit unit', icon: 'edit', onClick: () => setEditing(true) },
    canDeleteUnit(state, unit.id) ? { label: 'Delete unit', icon: 'trash', danger: true, onClick: () => setDeleting(true) } : { label: 'Delete unit', icon: 'trash', note: 'It has had tenants: its history stays for taxes' },
  ];
  const drawers = <>
    {editing && <UnitForm propertyId={unit.propertyId} unit={unit} onClose={() => setEditing(false)} />}
    {deleting && <DeleteUnitDrawer unit={unit} onClose={() => setDeleting(false)} />}
  </>;
  return { items, drawers };
}

/** The left column of a room's row: a dot under the unit's label, so rooms read as part of their unit. */
const RoomMark = () => <span className="unit-label room-mark" aria-hidden><span /></span>;

/** An empty unit, or the free rooms of a unit rented by the room (`room`: shown under the unit's row). */
function VacantRow({ unit, free, room }: { unit: Unit; free?: string[]; room?: boolean }) {
  const { state, today } = useStore();
  const nav = useNavigate();
  const tools = useUnitTools(unit);
  const listing = state.listings.find((l) => l.unitId === unit.id);
  const apps = state.applicants.filter((a) => a.unitId === unit.id && (a.status === 'new' || a.status === 'shortlisted' || a.status === 'offered'));
  const since = listing?.vacantSince ?? state.leases.filter((l) => l.unitId === unit.id && l.end).map((l) => l.end!).sort().pop();
  const days = since ? Math.max(0, daysBetween(since, today)) : 0;
  const lost = Math.round((unit.rent * (free?.length ?? 1) * 12 * days) / 365);
  const what = !free ? 'Empty' : free.length === 1 ? `${free[0]} is free` : `${free.length} rooms are free`;
  return (
    <li className={`unit-row vacant${room ? ' room-row' : ''}`}>
      {room ? <RoomMark /> : <span className={`unit-label${unit.label.length > 2 ? ' long' : ''}`}>{unit.label}</span>}
      <span className="unit-who"><strong>{what}{days ? ` for ${days} days` : ''}</strong><span>{free ? `${roomsLine(state, unit, today)} · ` : ''}{listing ? `Asking ${fmt0(listing.askingRent)}` : `Last rent ${fmt0(unit.rent)}`}{days ? ` · about ${fmt0(lost)} rent lost` : ''}</span></span>
      <span className="unit-state">{apps.length ? <span className="status due">{apps.length} application{apps.length > 1 ? 's' : ''}</span> : <span className="status vacant">No applications</span>}</span>
      <span className="row-act">
        <button className="btn primary" onClick={() => nav(`/rent/property/${unit.propertyId}/find`)}>Find a tenant</button>
        <button className="btn add-tenant-quick" onClick={() => nav(`/rent/property/${unit.propertyId}/add-tenant?unit=${unit.id}`)}><Icon name="plus" size={16} />Add tenant</button>
        <UnitMenu items={[{ label: 'Add tenant', icon: 'plus', onClick: () => nav(`/rent/property/${unit.propertyId}/add-tenant?unit=${unit.id}`) }, ...(room ? [] : tools.items)]} />
      </span>
      {tools.drawers}
    </li>
  );
}

/** A lease: the whole unit's (one or several people), or one room's (`room`: shown under the unit's row). */
function LeaseRow({ unit, lease, tenant, room, place, portal }: { unit: Unit; lease: Lease; tenant: Tenant; room?: boolean; place?: string; portal?: string }) {
  const { state, act, today } = useStore();
  const nav = useNavigate();
  const [pay, setPay] = useState(false);
  const [late, setLate] = useState<Lease | null>(null);
  const [viewLease, setViewLease] = useState(false);
  const [raise, setRaise] = useState(false);
  const [ending, setEnding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editUnit, setEditUnit] = useState(false);
  const [notifyItems, notifyDrawer] = useNotifyItem(lease);
  const line = currentLine(state, lease, today)!;
  // A deposit waiting to be confirmed for this tenant: show it instead of "late".
  const found = trayItems(state, today).some((t) => t.kind === 'match' && t.suggestion?.leaseId === lease.id);
  const isLate = !found && (line.state === 'late' || (line.state === 'partial' && line.daysLate > 0));
  const paid = line.state === 'paid' ? paidOn(line) : undefined;
  // Paid, but the receipt not sent yet: "Receipt to send" and the button, then "Rent paid" once it has gone out.
  const toSend = line.state === 'paid' ? receiptToSend(state, line) : undefined;
  return (
    <li className={`unit-row${room ? ' room-row' : ''}${isLate ? ' late' : ''}`}>
      {room ? <RoomMark /> : <span className={`unit-label${unit.label.length > 2 ? ' long' : ''}`}>{unit.label}</span>}
      <Link to={`/rent/tenant/${tenant.id}`} className="unit-who"><strong>{tenant.names.join(' & ')}</strong><span>{place ? `${place} · ` : ''}{lease.room ? `${lease.room} · ` : ''}{fmt(monthlyDue(lease))} a month{lease.charges?.length ? ` (incl. ${lease.charges.map((c) => c.label.toLowerCase()).join(', ')})` : ''}{tenant.names.length > 1 ? ' · shared lease' : ''}{portal !== undefined ? <em className="row-portal"> · {portal || 'Not invited to the portal'}</em> : null}</span></Link>
      <span className="unit-state">
        {toSend && <StatusPill tone="due" meaning="Rent is recorded. Send the receipt and this turns into Rent paid.">Receipt to send</StatusPill>}
        {line.state === 'paid' && !toSend && <StatusPill tone="paid" meaning={paid ? undefined : 'Rent for this month counts as paid.'}><Icon name="check" size={16} />{paid ? `Rent paid · ${fmtDay(paid)}` : 'Rent paid'}</StatusPill>}
        {isLate && <StatusPill tone="late">Late · {line.daysLate} days</StatusPill>}
        {line.state === 'partial' && !isLate && !found && <StatusPill tone="partial">{fmt(line.charge - line.paid)} owed</StatusPill>}
        {(line.state === 'due' || line.state === 'upcoming') && !found && <StatusPill tone="due">{lease.start > today && lease.start.slice(0, 7) > today.slice(0, 7) ? `Rent starts ${fmtDay(lease.start)}` : line.state === 'due' ? 'Rent due today' : `Rent due ${fmtDay(line.due)}`}</StatusPill>}
        {found && line.state !== 'paid' && <StatusPill tone="due">Payment found</StatusPill>}
      </span>
      <span className="row-act">
        {toSend ? <button className="btn primary" onClick={() => act.resendReceipt(toSend.id)}>Send receipt</button> : found && line.state !== 'paid' ? <button className="btn primary" onClick={() => nav('/today')}>Confirm</button> : isLate ? <button className="btn primary" onClick={() => setLate(lease)}>Late rent options</button>
          : line.state !== 'paid' ? <button className="btn" onClick={() => setPay(true)}>Mark paid</button> : null}
        <UnitMenu items={[
          ...notifyItems,
          { label: 'View lease', icon: 'paper', onClick: () => setViewLease(true) },
          { label: 'Invite to portal', icon: 'mail', onClick: () => nav(`/rent/tenant/${tenant.id}?do=portal`) },
          { label: 'Raise rent', icon: 'trend', onClick: () => setRaise(true) },
          ...(lease.end ? [] : [{ label: 'End lease', icon: 'door', onClick: () => setEnding(true) }]),
          { label: 'Delete tenant', icon: 'trash', danger: true, onClick: () => setDeleting(true) },
          ...(room ? [] : [{ label: 'Edit unit', icon: 'edit', onClick: () => setEditUnit(true) }, { label: 'Delete unit', icon: 'trash', note: 'Has a tenant: end the lease first' }]),
        ]} />
      </span>
      {ending && <EndLeaseDrawer lease={lease} onClose={() => setEnding(false)} />}
      {notifyDrawer}
      {editUnit && <UnitForm propertyId={unit.propertyId} unit={unit} onClose={() => setEditUnit(false)} />}
      {deleting && <DeleteTenantDrawer tenant={tenant} onClose={() => setDeleting(false)} onEndInstead={() => { setDeleting(false); setEnding(true); }} />}
      {raise && <RaiseRent lease={lease} onClose={() => setRaise(false)} />}
      {viewLease && <LeaseView lease={lease} onClose={() => setViewLease(false)} />}
      {pay && <MarkRentPaid leaseId={lease.id} onClose={() => setPay(false)} />}
      {late && <LateRentDrawer lease={late} onClose={() => setLate(null)} />}
    </li>
  );
}

// =====================================================================================
// Units tab (property page): the units and who lives there. Edit, delete or end a lease from each row's ⋯.
// =====================================================================================
export function UnitsTab({ propertyId }: { propertyId: string }) {
  const { state } = useStore();
  const d = useDo();
  const units = state.units.filter((u) => u.propertyId === propertyId);
  // Free: 2 units; Plus: 10. Past the plan's units, Add unit explains the upgrade.
  const mayAdd = canAddUnits(state);
  const [adding, setAdding] = useState(d === 'add-unit' && mayAdd);
  const [upgrade, upgradeScreen] = useUpgrade();
  const addUnit = () => (mayAdd ? setAdding(true) : upgrade(`${limitWhy('unit')}. Adding another`, planNeeded(state)));
  return (
    <>
      <section className="section">
        <h2 className="section-title">Units <span className="btn-row"><button className={`btn small${mayAdd ? '' : ' locked'}`} id="add-unit" title={mayAdd ? undefined : `${limitWhy('unit')}. ${PLAN_NAME[planNeeded(state)]} adds more.`} onClick={addUnit}><Icon name={mayAdd ? 'plus' : 'lock'} size={14} />Add unit</button></span></h2>
        <div className="sheet tight">
          {units.length ? <ul className="unit-list">{units.map((u) => <UnitRow key={u.id} unit={u} />)}</ul> : <Empty title="No units yet." action={<button className="btn" onClick={addUnit}>Add a unit</button>}>A whole house counts as one unit.</Empty>}
        </div>
        {units.length > 0 && <p className="tiny soft" style={{ marginTop: 8 }}>⋯ on a unit: edit or delete the unit, end a lease, delete a tenant. New tenants: the Add tenant tab.</p>}
      </section>
      {adding && <UnitForm propertyId={propertyId} onClose={() => setAdding(false)} />}
      {upgradeScreen}
    </>
  );
}

// =====================================================================================
// Add tenant tab (property page): tenants go into a vacant unit or room.
// =====================================================================================
/**
 * Tenants: everyone renting now, with their unit (and property), rent status and ⋯ actions; Add tenant and Find a
 * tenant at the side. On a property page (propertyId) or for every property (the Tenants page).
 */
export function TenantsList({ propertyId }: { propertyId?: string }) {
  const { state, today } = useStore();
  const nav = useNavigate();
  const loc = useLocation();
  const props = state.properties.filter((p) => !p.archived && (!propertyId || p.id === propertyId));
  const pids = new Set(props.map((p) => p.id));
  const units = state.units.filter((u) => pids.has(u.propertyId));
  const rows = units.flatMap((u) => activeLeases(state, u.id, today).flatMap((l) => {
    const t = state.tenants.find((x) => x.id === l.tenantId);
    return t ? [{ u, l, t, p: props.find((x) => x.id === u.propertyId)! }] : [];
  })).sort((a, b) => (a.p.nickname + a.u.label + (a.l.room ?? '')).localeCompare(b.p.nickname + b.u.label + (b.l.room ?? ''), undefined, { numeric: true }));
  const vacant = units.filter((u) => hasSpace(state, u, today));
  const want = new URLSearchParams(loc.search).get('unit');
  const asked = !!want || loc.pathname.endsWith('/add-tenant');
  const [adding, setAdding] = useState(asked && vacant.length > 0);
  useEffect(() => { if (asked && vacant.length) setAdding(true); }, [loc.pathname, loc.search]); // eslint-disable-line react-hooks/exhaustive-deps
  const [addUnit, setAddUnit] = useState(false);
  const [upgrade, upgradeScreen] = useUpgrade();
  const start = vacant.find((u) => u.id === want)?.id ?? vacant[0]?.id;
  const propName = (u: Unit) => props.find((p) => p.id === u.propertyId)?.nickname ?? '';
  const where = (u: Unit) => `${propertyId ? '' : `${propName(u)} · `}Unit ${u.label}${byRoom(u) ? ` (${openRooms(state, u, today).join(', ')})` : ''}`;
  const closeForm = () => { setAdding(false); if (asked) nav(propertyId ? `/rent/property/${propertyId}/tenants` : '/tenants', { replace: true }); };
  const findBtn = <><Icon name="search" size={16} />Find a tenant</>;
  const portalPeople = usePortalPeople();
  const portalText = (id: string) => { const st = portalStatus(portalPeople, id); return st.label === 'Signed in' ? 'Portal: signed in' : st.label === 'Invited' ? 'Portal: invited' : ''; };
  return (
    <section className="section tenants-layout" id="tenants">
      <div className="tenants-main">
        {adding && start && (
          <div className="tenants-add">
            <div className="callout vacancy-note" id="vacant-units"><Icon name="door" size={18} /> <span>Tenants are added to a <strong>vacant unit or room</strong>. Vacant: {vacant.map(where).join(' · ')}.</span></div>
            <TenancyForm key={start} inline propertyId={propertyId} unitId={start} onClose={closeForm} />
          </div>
        )}
        {rows.length ? (
          <div className="sheet tight"><ul className="unit-list">{rows.map(({ u, l, t, p }) => (
            <LeaseRow key={l.id} unit={u} lease={l} tenant={t} room={false} place={propertyId ? undefined : p.nickname} portal={portalText(t.id)} />
          ))}</ul></div>
        ) : <div className="sheet"><Empty title="No tenants yet.">Add the tenant you already have, or find one for a vacant unit.</Empty></div>}
      </div>
      <aside className="tenants-side" aria-label="Tenant actions">
        <div className="tenants-count"><Icon name="users" size={18} /><span><strong>{rows.length}</strong> tenant{rows.length === 1 ? '' : 's'}</span><span className="soft">·</span><Icon name="door" size={18} /><span><strong>{vacant.length}</strong> vacant</span></div>
        <button className="btn primary" id="tenants-add" disabled={!vacant.length || adding} onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add tenant</button>
        {!vacant.length ? (
          <div className="callout warn need-vacant" id="need-vacant"><strong>You need a vacant unit to add a tenant.</strong>
            <button className="btn small" onClick={() => (!propertyId ? nav('/rentals') : canAddUnits(state) ? setAddUnit(true) : upgrade(`${limitWhy('unit')}. Adding another`, planNeeded(state)))}><Icon name="plus" size={14} />Add a unit</button></div>
        ) : <button className="btn" id="tenants-find" onClick={() => nav(propertyId ? `/rent/property/${propertyId}/find` : '/find')}>{findBtn}</button>}
      </aside>
      {addUnit && propertyId && <UnitForm propertyId={propertyId} onClose={() => setAddUnit(false)} />}
      {upgradeScreen}
    </section>
  );
}

/** The Tenants page: every tenant at every property. */
/** What a search result opens for a tenant once one is picked (/tenants?pick=raise → that tenant's Raise rent). */
const PICK: Record<string, { title: string; all?: boolean }> = {
  pay: { title: 'Confirm rent' }, lease: { title: 'Lease' }, raise: { title: 'Raise rent' }, inspect: { title: 'Inspection' },
  notify: { title: 'Notify tenant' }, balance: { title: 'Request payment' }, credit: { title: 'Apply credit to a bill' },
  forms: { title: 'Forms and notices' }, end: { title: 'End lease' }, ledger: { title: 'Ledger', all: true }, statement: { title: 'Statement', all: true },
  portal: { title: 'Invite to the tenant portal' }, insurance: { title: 'Tenant insurance' },
};

export function TenantsPage() {
  const { state, today } = useStore();
  const nav = useNavigate();
  const loc = useLocation();
  const pick = new URLSearchParams(loc.search).get('pick') ?? '';
  const what = PICK[pick];
  const close = () => nav('/tenants', { replace: true });
  // Search results are per function: this asks which tenant, then opens it for them.
  const who = what ? state.tenants.flatMap((t) => {
    const l = state.leases.filter((x) => x.tenantId === t.id).sort((a, b) => b.start.localeCompare(a.start))[0];
    if (!l || (!what.all && l.end && l.end < today)) return [];
    const u = state.units.find((x) => x.id === l.unitId); const p = state.properties.find((x) => x.id === u?.propertyId);
    return [{ t, where: `${l.room ?? (u ? `Unit ${u.label}` : '')}${p ? ` · ${p.nickname}` : ''}${l.end && l.end < today ? ' · past tenant' : ''}` }];
  }) : [];
  return (
    <div className="page">
      <div className="page-head"><div><h1 className="title-ic"><span className="tile-ic lilac" aria-hidden><Icon name="users" size={22} /></span>Tenants</h1><PageSub>Everyone renting from you, and where</PageSub></div></div>
      <TenantsList />
      {what && (
        <Drawer title={what.title} onClose={close}>
          <p className="soft" style={{ marginTop: 0 }}>Which tenant?</p>
          {who.length ? <div className="choices" id="pick-tenant">
            {who.map(({ t, where }) => <button key={t.id} type="button" className="choice" onClick={() => nav(pick === 'ledger' ? `/rent/tenant/${t.id}?ledger=1` : `/rent/tenant/${t.id}?do=${pick}`)}><span className="t">{t.names.join(' & ')}</span><span className="s">{where}</span></button>)}
          </div> : <p className="small soft">No tenants yet.</p>}
        </Drawer>
      )}
    </div>
  );
}

// =====================================================================================
// Find a tenant: listing, application form link, applications
// =====================================================================================
const SAFE_DECLINE = ['The unit has been rented to another applicant', 'Income does not meet the rent-to-income guideline', 'Could not verify references', 'Move-in date does not work'];

/**
 * Find a tenant: its own page, for one property (/rent/property/:id/find, back to its Tenants) or for every
 * property with a vacancy (/find, back to Tenants).
 */
export function FindTenantPage({ propertyId }: { propertyId?: string }) {
  const { state, today } = useStore();
  const props = state.properties.filter((x) => !x.archived && (!propertyId || x.id === propertyId));
  const withSpace = props.filter((x) => state.units.some((u) => u.propertyId === x.id && hasSpace(state, u, today)));
  const one = propertyId ? props[0] : undefined;
  return (
    <div className="page find-page">
      <Link to={one ? `/rent/property/${one.id}/tenants` : '/tenants'} className="crumb"><Icon name="back" size={16} />Back to {one ? one.nickname : 'Tenants'}</Link>
      <div className="page-head"><div><h1 className="title-ic"><span className="tile-ic sky" aria-hidden><Icon name="search" size={22} /></span>Find a tenant</h1>
        <PageSub>{one ? `${one.nickname} · ${one.address}` : 'Every vacant unit and room, with its listing and applications'}</PageSub></div></div>
      {one ? <FindTenantTab propertyId={one.id} /> : withSpace.length ? withSpace.map((x) => (
        <section key={x.id} className="section find-prop"><h2 className="section-title"><Icon name="home" size={18} /> <Link to={`/rent/property/${x.id}/find`}>{x.nickname}</Link></h2><FindTenantTab propertyId={x.id} /></section>
      )) : <div className="sheet"><Empty title="Every unit is rented.">When a unit or room is free, list it here.</Empty></div>}
    </div>
  );
}

export function FindTenantTab({ propertyId }: { propertyId: string }) {
  const { state, today } = useStore();
  const empty = state.units.filter((u) => u.propertyId === propertyId && hasSpace(state, u, today));
  if (!empty.length) return <div className="sheet"><Empty title="Every unit is rented.">List a free unit or room here.</Empty></div>;
  return <>{empty.map((u) => <FindTenantUnit key={u.id} unit={u} />)}</>;
}

function FindTenantUnit({ unit }: { unit: Unit }) {
  const { state, act, today } = useStore();
  const existing = state.listings.find((l) => l.unitId === unit.id);
  const [l, setL] = useState<Listing>(existing ?? { unitId: unit.id, askingRent: unit.rent, available: addDays(today, 14), notes: '', vacantSince: today, slug: `${unit.propertyId}-${unit.label}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') });
  const [send, setSend] = useState(false);
  const [preview, setPreview] = useState(false);
  const [compare, setCompare] = useState(false);
  const [open, setOpen] = useState<Applicant | null>(null);
  const apps = state.applicants.filter((a) => a.unitId === unit.id).sort((a, b) => b.submitted.localeCompare(a.submitted));
  const live = apps.filter((a) => a.status !== 'declined');
  const link = `${serverMode() ? window.location.origin : 'https://keyholder.cloud'}/apply/${l.slug}`;
  const [shared, setShared] = useState('');
  const prop = state.properties.find((p) => p.id === unit.propertyId);
  // The phone's own share sheet (Messages, WhatsApp, contacts…); where there is none, the link is copied instead.
  const shareLink = async () => {
    const data = { title: `Apply for ${prop?.address ?? 'a rental'}${unit.label ? ` · Unit ${unit.label}` : ''}`, text: 'Here is the rental application form:', url: link };
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) { try { await navigator.share(data); } catch { /* closed */ } return; }
    await navigator.clipboard?.writeText(link).catch(() => undefined);
    setShared('Link copied'); setTimeout(() => setShared(''), 2500);
  };
  const days = Math.max(0, daysBetween(l.vacantSince, today));
  const free = byRoom(unit) ? openRooms(state, unit, today) : null;
  const what = !free ? 'empty' : free.length === 1 ? `${free[0]} free` : `${free.length} rooms free`;

  return (
    <section className="section">
      <h2 className="section-title">Unit {unit.label} · {what} for {days} days <span className="small urgent">about {fmt0(Math.round((unit.rent * (free?.length ?? 1) * 12 * days) / 365))} rent lost so far</span></h2>
      {free && <p className="small soft" style={{ margin: '-8px 0 16px' }}>By the room: {roomsLine(state, unit, today)}. Applications stay open until every room is taken.</p>}
      <div className="split">
        <div className="sheet">
          <h3 style={{ marginBottom: 12 }}>1. Your listing</h3>
          <div className="grid2">
            <Field label="Asking rent" htmlFor={`ls-r-${unit.id}`}><MoneyInput id={`ls-r-${unit.id}`} value={l.askingRent} onChange={(c) => setL({ ...l, askingRent: c ?? 0 })} /></Field>
            <Field label="Available from" htmlFor={`ls-d-${unit.id}`}><input id={`ls-d-${unit.id}`} type="date" className="input" value={l.available} onChange={(e) => setL({ ...l, available: e.target.value })} /></Field>
          </div>
          <Field label={free ? 'About the room' : 'About the unit'} htmlFor={`ls-n-${unit.id}`}><textarea id={`ls-n-${unit.id}`} className="input" style={{ minHeight: 80 }} value={l.notes} onChange={(e) => setL({ ...l, notes: e.target.value })} placeholder="Bedrooms, laundry, parking, what's nearby" /></Field>
          <button className="btn" onClick={() => act.saveListing(l)}>Save listing</button>
        </div>
        <div className="sheet">
          <h3 style={{ marginBottom: 8 }}>2. Send the application form</h3>
          <p className="small soft" style={{ marginTop: 0 }}>Works on any phone. No account needed.</p>
          <div className="copy-row"><code>{link}</code></div>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={() => setSend(true)}><Icon name="mail" size={16} />Send by email or text</button>
            <button className="btn" id="share-link" onClick={() => void shareLink()}><Icon name="share" size={16} />{shared || 'Share'}</button>
            <button className="btn" onClick={() => { navigator.clipboard?.writeText(link).catch(() => undefined); }}>Copy link</button>
            <button className="btn ghost" id="preview-form" onClick={() => (serverMode() ? window.open(`${link}?preview=1`, '_blank', 'noopener') : setPreview(true))}><Icon name="next" size={16} />Preview the form</button>
          </div>
          <QR text={link} />
        </div>
      </div>

      <div className="sheet tight" style={{ marginTop: 16 }}>
        <div className="sheet-head"><h3>3. Applications ({live.length})</h3>{live.length > 1 && <button className="btn small" onClick={() => setCompare(true)}>Compare side by side</button>}</div>
        {apps.length === 0 ? <Empty title="No applications yet.">Send the form to anyone who asks.</Empty> : (
          <ul className="unit-list">{apps.map((a) => (
            <li key={a.id} className="unit-row">
              <span className="unit-label"><Icon name="user" /></span>
              <button className="unit-who as-link" onClick={() => setOpen(a)}><strong>{a.names.join(' & ')}</strong><span>Applied {fmtDate(a.submitted)} · {a.names.length > 1 ? 'household income' : 'income'} {fmt0(a.monthlyIncome)}/mo ({(a.monthlyIncome / l.askingRent).toFixed(1)}× rent)</span></button>
              <span className="unit-state"><span className={`status ${a.status === 'declined' ? 'vacant' : a.status === 'offered' || a.status === 'accepted' ? 'paid' : 'due'}`}>{({ new: 'New', shortlisted: 'Shortlisted', declined: 'Declined', offered: 'Offer sent', accepted: 'Accepted' })[a.status]}</span></span>
              <button className="btn" onClick={() => setOpen(a)}>Review</button>
            </li>
          ))}</ul>
        )}
      </div>

      {send && <SendFormDrawer unit={unit} link={link} onClose={() => setSend(false)} />}
      {preview && <ApplicationFormPreview unit={unit} listing={l} onClose={() => setPreview(false)} />}
      {open && <ApplicantDrawer applicant={open} listing={l} onClose={() => setOpen(null)} />}
      {compare && (
        <Drawer title="Compare applications" onClose={() => setCompare(false)} wide>
          <div className="table-scroll"><table className="ledger">
            <tbody>
              {([['Applicants', (a: Applicant) => a.names.join(' & ')], ['People living there', (a: Applicant) => String(a.occupants ?? '—')], ['Move-in', (a: Applicant) => fmtDate(a.moveIn)], ['Rent as % of income', (a: Applicant) => `${Math.round((l.askingRent / (a.monthlyIncome + (a.otherIncome ?? 0))) * 100)}%`], ['Work', (a: Applicant) => (a.people?.length ? a.people.map((x) => `${x.name.split(' ')[0]}: ${x.jobTitle ? `${x.jobTitle}, ` : ''}${x.employer} (${fmt0(x.monthlyIncome)})`).join(' · ') : `${a.jobTitle ?? ''} ${a.employer} · ${a.employedYears ?? '?'} yrs`)], ['Current home', (a: Applicant) => `${a.yearsAtAddress} yrs · rent ${a.currentRent ? fmt0(a.currentRent) : '—'}`], ['Why moving', (a: Applicant) => a.reasonLeaving ?? '—'], ['Landlord reference', (a: Applicant) => (a.assessment?.landlordRef ? 'Checked' : 'Not yet')], ['Employer confirmed', (a: Applicant) => (a.assessment?.employerRef ? 'Yes' : 'Not yet')], ['Credit score', (a: Applicant) => (a.assessment?.creditScore ? String(a.assessment.creditScore) : '—')], ['Documents', (a: Applicant) => a.documents?.join(', ') || 'None'], ['Pets / smoking', (a: Applicant) => `${a.pets ? 'Pets' : 'No pets'} · ${a.smoking ? 'Smokes' : 'Non-smoking'}`], ['Your rating', (a: Applicant) => (a.assessment?.rating ? `${a.assessment.rating} / 5` : '—')]] as [string, (a: Applicant) => string][]).map(([k, f]) => (
                <tr key={k}><td className="soft">{k}</td>{live.map((a) => <td key={a.id}>{f(a)}</td>)}</tr>
              ))}
            </tbody>
          </table></div>
          <p className="tiny soft">Tip: many landlords look for income about 3× the rent. In Ontario a "no pets" clause can't be enforced.</p>
        </Drawer>
      )}
    </section>
  );
}

function QR({ text }: { text: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { QRCode.toString(text, { type: 'svg', margin: 1, color: { dark: '#1B2421', light: '#FFFDF8' } }).then(setSvg).catch(() => setSvg('')); }, [text]);
  if (!svg) return null;
  return (
    <div className="qr"><div className="qr-img" dangerouslySetInnerHTML={{ __html: svg }} /><span className="small soft">QR code for a sign in the window.</span></div>
  );
}

function SendFormDrawer({ unit, link, onClose }: { unit: Unit; link: string; onClose: () => void }) {
  const { act } = useStore();
  const [to, setTo] = useState('');
  const [how, setHow] = useState<'email' | 'text'>('email');
  return (
    <Drawer title={`Send the form for Unit ${unit.label}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!to.trim()} onClick={() => { act.sendApplicationLink(unit.label, to); onClose(); }}>Send</button></>}>
      <Field label="Send by"><Seg label="Send by" value={how} onChange={setHow} options={[{ id: 'email', label: 'Email' }, { id: 'text', label: 'Text message' }]} /></Field>
      <Field label={how === 'email' ? 'Their email' : 'Their mobile number'} htmlFor="sf-to"><input id="sf-to" className="input" type={how === 'email' ? 'email' : 'tel'} value={to} onChange={(e) => setTo(e.target.value)} autoFocus /></Field>
      <div className="letter"><div className="body">{`Hi,\n\nThanks for your interest in Unit ${unit.label}. You can apply here, it takes about 5 minutes:\n${link}\n\nThanks!`}</div></div>
      <p className="tiny soft" style={{ marginTop: 8 }}>Preview only: nothing is sent yet.</p>
    </Drawer>
  );
}

function ApplicationFormPreview({ unit, listing, onClose }: { unit: Unit; listing: Listing; onClose: () => void }) {
  const { state } = useStore();
  const p = state.properties.find((x) => x.id === unit.propertyId);
  const sections: [string, string[]][] = [
    ['People', ['Legal name, email and phone of every adult who will live there', 'How many people will live in the unit', 'Emergency contact']],
    ['Where you live now', ['Address and how long', 'Rent you pay now', 'Current landlord name and phone', 'Why you are moving']],
    ['Before that', ['Previous address and how long (going back 3 years)']],
    ['Work and income', ['Employer, job title and how long', 'Employer contact for verification', 'Monthly income before tax', 'Other income: amount and source']],
    ['The tenancy', ['Move-in date', 'How long you would like to stay', 'Vehicles needing parking', 'Pets: type and number', 'Smoking: yes or no']],
    ['References', ['One more reference (optional)']],
    ['Documents', ['Photo ID', 'Proof of income: recent pay stubs or an employment letter', 'Credit report, if you have one']],
    ['Consent', ['I agree the landlord may contact my references and employer', 'I agree to a credit check (your SIN is optional and never required)', 'Declined applications are deleted after 90 days']],
  ];
  return (
    <Drawer title="The application form" onClose={onClose} wide>
      <div className="letter">
        <div className="serif" style={{ fontSize: 'var(--t-20)' }}>Apply for Unit {unit.label}, {p?.address}</div>
        <p className="small">{fmt0(listing.askingRent)} a month · available {fmtDate(listing.available)}</p>
        {sections.map(([h, qs]) => <div key={h} style={{ marginBottom: 12 }}><strong>{h}</strong><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{qs.map((q) => <li key={q}>{q}</li>)}</ul></div>)}
      </div>
      <div className="callout" style={{ marginTop: 16 }}><strong>Fair by design.</strong> The form never asks about family status, children, age, religion, ethnicity, place of origin, disability or receipt of public assistance, which the Ontario Human Rights Code protects. Questions can't be added.</div>
    </Drawer>
  );
}

function ApplicantDrawer({ applicant, listing, onClose }: { applicant: Applicant; listing: Listing; onClose: () => void }) {
  const { state, act, today } = useStore();
  const a = state.applicants.find((x) => x.id === applicant.id) ?? applicant; // live, so checklist ticks show at once
  const [mode, setMode] = useState<'view' | 'decline' | 'accept'>('view');
  const [reason, setReason] = useState(SAFE_DECLINE[0]);
  const [start, setStart] = useState(a.moveIn > today ? a.moveIn : addDays(today, 7));
  const [rent, setRent] = useState<number | undefined>(listing.askingRent);
  const unit = state.units.find((u) => u.id === a.unitId);
  const free = unit && byRoom(unit) ? openRooms(state, unit, today) : [];
  const [room, setRoom] = useState(free[0] ?? '');
  const lastRoom = free.length <= 1;
  return (
    <Drawer title={a.names.join(' & ')} onClose={onClose} footer={mode === 'view' ? (
      <>
        {a.status !== 'declined' && a.status !== 'accepted' && <button className="btn ghost danger" onClick={() => setMode('decline')}>Decline</button>}
        {a.status === 'new' && <button className="btn" onClick={() => { act.setApplicantStatus(a.id, 'shortlisted'); onClose(); }}>Shortlist</button>}
        {(a.status === 'new' || a.status === 'shortlisted') && <button className="btn" onClick={() => { act.setApplicantStatus(a.id, 'offered'); onClose(); }}>Send offer</button>}
        {a.status !== 'declined' && a.status !== 'accepted' && <button className="btn primary" onClick={() => setMode('accept')}>Accept</button>}
      </>
    ) : mode === 'decline' ? (
      <><button className="btn ghost" onClick={() => setMode('view')}>Back</button><button className="btn primary" onClick={() => { act.setApplicantStatus(a.id, 'declined'); onClose(); }}>Send decline</button></>
    ) : (
      <><button className="btn ghost" onClick={() => setMode('view')}>Back</button><button className="btn primary" disabled={!rent || (free.length > 0 && !room)} onClick={() => { act.acceptApplicant(a.id, start, rent!, room || undefined); onClose(); }}>Make them the tenant</button></>
    )}>
      {mode === 'view' && <ApplicantDetails a={a} rent={listing.askingRent} />}
      {mode === 'decline' && (
        <>
          <Field label="Reason (only fair reasons are offered)">
            <div className="stack">{SAFE_DECLINE.map((r) => <label key={r} className="check"><input type="radio" name="decline" checked={reason === r} onChange={() => setReason(r)} />{r}</label>)}</div>
          </Field>
          <div className="letter"><div className="body">{`Hi ${a.names[0].split(' ')[0]},\n\nThank you for applying. ${reason}, so we won't be moving forward with your application this time.\n\nWe wish you the best in your search.`}</div></div>
        </>
      )}
      {mode === 'accept' && (
        <>
          <p style={{ marginTop: 0 }}>{free.length
            ? `${a.names.join(' & ')} ${a.names.length > 1 ? 'rent' : 'rents'} ${room || 'a room'}, with their own lease. ${lastRoom ? 'That fills the last room, so other applicants get a polite decline.' : 'Other applications stay open for the rooms still free.'}`
            : `${a.names.join(' & ')} become the tenants. A lease is drafted with these terms, and other applicants get a polite decline.`}</p>
          {free.length > 1 && <Field label="Which room?"><Seg label="Which room?" value={room} onChange={setRoom} options={free.map((r) => ({ id: r, label: r }))} /></Field>}
          <div className="grid2">
            <Field label="Lease starts" htmlFor="ac-s"><input id="ac-s" type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="Monthly rent" htmlFor="ac-r"><MoneyInput id="ac-r" value={rent} onChange={setRent} /></Field>
          </div>
        </>
      )}
    </Drawer>
  );
}

// =====================================================================================
// Late rent: reminder → notice (N4) → tribunal application (L1)
// =====================================================================================
export function LateRentDrawer({ lease, onClose }: { lease: Lease; onClose: () => void }) {
  const { state, today } = useStore();
  const [step, setStep] = useState<'menu' | 'reminder' | string>('menu');
  const tenant = state.tenants.find((t) => t.id === lease.tenantId)!;
  const prop = propertyOf(state, lease)!;
  const a = arrears(state, lease, today);
  const next = nextNotice(state, lease, today);
  const line = currentLine(state, lease, today)!;
  const st = reminderStage(Math.max(1, line.daysLate), state.profile.graceDays, state.profile.reminderTone);
  const forms = formsFor(prop.province, 'late-rent');
  const done = state.notices.filter((n) => n.leaseId === lease.id).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  if (step === 'reminder') return <ReminderDrawer lease={lease} period={a.periods[a.periods.length - 1]?.period ?? line.period} tone={st?.tone ?? 'gentle'} onClose={onClose} />;
  if (step !== 'menu') return <FormWizard lease={lease} formId={step} onClose={onClose} />;
  return (
    <Drawer title={`Late rent · ${tenant.names.join(' & ')}`} onClose={onClose}>
      <p style={{ marginTop: 0 }}><strong>{fmt(a.total)} owing</strong> for {a.periods.map((p) => fmtPeriod(p.period)).join(', ')}.</p>
      <ol className="late-steps">
        <li>
          <div><strong>Send a reminder</strong><span>Most late rent comes in after a friendly note.</span></div>
          <button className="btn" onClick={() => setStep('reminder')}>Write reminder</button>
        </li>
        {forms.map((f) => {
          const isNext = next?.form.id === f.id;
          const used = done.find((n) => n.formId === f.id);
          return (
            <li key={f.id} className={isNext ? '' : 'muted'}>
              <div><strong>{f.code} · {f.title}</strong><span>{f.plain}</span></div>
              {isNext ? <button className="btn primary" onClick={() => setStep(f.id)}>Prepare</button> : <span className="small soft">{used ? (used.status === 'voided-by-payment' ? 'Paid' : 'Done') : 'Not yet'}</span>}
            </li>
          );
        })}
      </ol>
      {done.length > 0 && (
        <>
          <h3 style={{ margin: '16px 0 8px' }}>Notices so far</h3>
          <ul className="rows">{done.map((n) => <li key={n.id} className="row"><span className="margin">{n.servedOn ? fmtDate(n.servedOn) : '—'}</span><span>{n.kind}{n.arrears ? ` · ${fmt(n.arrears)}` : ''}{n.terminationDate ? ` · by ${fmtDate(n.terminationDate)}` : ''}</span><span className="row-act"><OfficialPdfButton notice={n} /><Stamp kind={n.status === 'voided-by-payment' ? 'superseded' : 'served'}>{statusLabel(n.status, n)}</Stamp></span></li>)}</ul>
        </>
      )}
      <p className="tiny soft" style={{ marginTop: 16 }}>{province(prop.province).name} · {province(prop.province).tribunal}. Keyholder prepares documents; you decide and sign. <a href={AUTHORITY_URL[prop.province]} target="_blank" rel="noopener noreferrer">Official site</a></p>
    </Drawer>
  );
}

/** A lease is Signed only once it was prepared on the official form, previewed, sent and signed; a lease recorded
 *  without the form is 'Not prepared'. */
export const statusLabel = (s: Notice['status'], n?: Notice) => (s === 'signed' && n && !n.official && n.formId.endsWith('lease') ? 'Not prepared' : ({ served: 'Served', 'voided-by-payment': 'Paid', filed: 'Ready', signed: 'Signed', sent: 'To sign' })[s]);

// =====================================================================================
// Notices tab (property page)
// =====================================================================================
export function NoticesTab({ propertyId }: { propertyId: string }) {
  const { state, act, today } = useStore();
  const [late, setLate] = useState<Lease | null>(null);
  const unitIds = state.units.filter((u) => u.propertyId === propertyId).map((u) => u.id);
  const leases = state.leases.filter((l) => unitIds.includes(l.unitId));
  const owing = leases.filter((l) => arrears(state, l, today).total > 0);
  const notices = state.notices.filter((n) => leases.some((l) => l.id === n.leaseId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <>
      <section className="section">
        <h2 className="section-title">Rent owing</h2>
        <div className="sheet">
          {owing.length === 0 ? <p className="soft" style={{ margin: 0 }}>No one owes rent. Nothing to do.</p> : (
            <ul className="rows">{owing.map((l) => {
              const t = state.tenants.find((x) => x.id === l.tenantId)!;
              const a = arrears(state, l, today);
              return <li key={l.id} className="row" style={{ gridTemplateColumns: '1fr auto' }}><span><span className="title">{t.names.join(' & ')}</span><span className="sub" style={{ display: 'block' }}>{fmt(a.total)} owing</span></span><button className="btn primary" onClick={() => setLate(l)}>Late rent options</button></li>;
            })}</ul>
          )}
        </div>
      </section>
      <section className="section">
        <h2 className="section-title">Notices served</h2>
        <div className="sheet">
          {notices.length === 0 ? <p className="soft" style={{ margin: 0 }}>No notices yet.</p> : (
            <ul className="rows">{notices.map((n) => {
              const t = state.tenants.find((x) => x.id === n.tenantId);
              return <li key={n.id} className="row"><span className="margin">{n.servedOn ? fmtDate(n.servedOn) : '—'}</span><span><span className="title">{n.kind} · {t?.names.join(' & ')}</span><span className="sub" style={{ display: 'block' }}>{n.arrears ? `${fmt(n.arrears)} · ` : ''}{n.status === 'sent' ? `prepared by ${n.servedBy}${n.emailedAt ? ', emailed to the tenant' : ''} · waiting for signatures` : n.status === 'signed' && !n.official ? `not prepared on the official form, not sent, not signed` : `${n.serveMethod} by ${n.servedBy}${n.emailedAt ? ' · emailed' : ''}`}{n.terminationDate ? ` · ${n.arrears ? 'pay by' : 'ends'} ${fmtDate(n.terminationDate)}` : ''}</span></span><span className="row-act">{n.status === 'sent' && <button className="btn small primary" onClick={() => act.markLeaseSigned(n.id, today)}><Icon name="check" size={14} />Mark signed by tenant</button>}<OfficialPdfButton notice={n} /><Stamp kind={n.status === 'voided-by-payment' ? 'superseded' : n.status === 'sent' || (n.status === 'signed' && !n.official) ? 'draft' : 'served'}>{statusLabel(n.status, n)}</Stamp></span></li>;
            })}</ul>
          )}
        </div>
      </section>
      {late && <LateRentDrawer lease={late} onClose={() => setLate(null)} />}
    </>
  );
}

const money = (c?: number) => (c ? fmt0(c) : '—');

function PersonKV({ label, name, contact }: { label: string; name: string; contact: string }) {
  return <><div>{label}</div><div style={{ fontFamily: 'inherit' }}>{name}{contact && <><br /><span className="soft">{contact}</span></>}</div></>;
}

function ApplicantDetails({ a, rent }: { a: Applicant; rent: number }) {
  const { act } = useStore();
  const income = a.monthlyIncome + (a.otherIncome ?? 0);
  const pct = income ? Math.round((rent / income) * 100) : 0;
  const as = a.assessment ?? {};
  const setA = (p: Partial<NonNullable<Applicant['assessment']>>) => act.updateApplicant(a.id, { assessment: { ...as, ...p } });
  const checks: [keyof NonNullable<Applicant['assessment']>, string][] = [['landlordRef', 'Landlord reference checked'], ['employerRef', 'Employer confirmed income'], ['idSeen', 'Photo ID seen'], ['docsReceived', 'Proof of income received'], ['creditChecked', 'Credit checked']];
  return (
    <>
      <div className="assess-top">
        <div><span className="small soft">Rent is</span><strong className={pct > 40 ? 'urgent' : ''}>{pct}% of income</strong></div>
        <div><span className="small soft">At current home</span><strong>{a.yearsAtAddress} yrs</strong></div>
        <div><span className="small soft">In current job</span><strong>{a.employedYears ?? '—'} yrs</strong></div>
      </div>
      <h3 style={{ margin: '16px 0 6px' }}>People</h3>
      <div className="kv">
        <div>People living there</div><div>{a.occupants ?? '—'}</div>
        {applicantPeople(a).map((x, i) => (
          <PersonKV key={i} label={a.names.length > 1 ? `Applicant ${i + 1}` : 'Applicant'} name={x.name} contact={[x.email, x.phone].filter(Boolean).join(' · ')} />
        ))}
        <div>Emergency contact</div><div style={{ fontFamily: 'inherit' }}>{a.emergencyContact ?? '—'}</div>
      </div>
      <h3 style={{ margin: '16px 0 6px' }}>Rental history</h3>
      <div className="kv">
        <div>Lives at</div><div style={{ fontFamily: 'inherit' }}>{a.currentAddress} · {a.yearsAtAddress} yrs</div>
        <div>Rent there</div><div>{money(a.currentRent)}</div>
        <div>Landlord</div><div style={{ fontFamily: 'inherit' }}>{a.landlordName ? `${a.landlordName}, ${a.landlordPhone ?? ''}` : a.references}</div>
        <div>Why moving</div><div style={{ fontFamily: 'inherit' }}>{a.reasonLeaving ?? '—'}</div>
        <div>Before that</div><div style={{ fontFamily: 'inherit' }}>{a.previousAddress ? `${a.previousAddress} · ${a.previousYears ?? '?'} yrs` : '—'}</div>
      </div>
      <h3 style={{ margin: '16px 0 6px' }}>Work and income</h3>
      <div className="kv">
        {a.people?.length ? a.people.map((x) => (
          <PersonKV key={x.name} label={x.name.split(' ')[0]} name={`${x.jobTitle ? `${x.jobTitle} · ` : ''}${x.employer}`} contact={`${fmt0(x.monthlyIncome)} a month`} />
        )) : <><div>Work</div><div style={{ fontFamily: 'inherit' }}>{a.jobTitle ? `${a.jobTitle} · ` : ''}{a.employer}</div></>}
        <div>How long</div><div>{a.employedYears ? `${a.employedYears} yrs` : '—'}</div>
        <div>Employer contact</div><div style={{ fontFamily: 'inherit' }}>{a.employerContact ?? '—'}</div>
        <div>{a.people && a.people.length > 1 ? 'Household income' : 'Monthly income'}</div><div>{fmt0(a.monthlyIncome)}{a.otherIncome ? ` + ${fmt0(a.otherIncome)} (${a.otherIncomeSource})` : ''}</div>
      </div>
      <h3 style={{ margin: '16px 0 6px' }}>The tenancy</h3>
      <div className="kv">
        <div>Move in</div><div>{fmtDate(a.moveIn)}</div>
        <div>Wants to stay</div><div style={{ fontFamily: 'inherit' }}>{a.leaseTerm ?? '—'}</div>
        <div>Vehicles</div><div>{a.vehicles ?? '—'}</div>
        <div>Pets / smoking</div><div>{a.pets ? `Yes${a.notes ? ` (${a.notes})` : ''}` : 'No pets'} · {a.smoking ? 'Smokes' : 'Non-smoking'}</div>
        <div>Other reference</div><div style={{ fontFamily: 'inherit' }}>{a.references}</div>
        {a.documents?.length ? <><div>Other documents</div><div style={{ fontFamily: 'inherit' }}>{a.documents.join(', ')}</div></> : null}
        <div>Credit check</div><div style={{ fontFamily: 'inherit' }}>{a.creditConsent ? (a.ids ? 'Consent to a soft check (does not affect their score)' : 'Consent given') : 'No consent'}</div>
      </div>
      <ApplicantDocs a={a} />
      <h3 style={{ margin: '20px 0 6px' }}>Your assessment</h3>
      <div className="assess-checks">{checks.map(([k, label]) => (
        <label key={k} className="check"><input type="checkbox" checked={!!as[k]} onChange={(e) => setA({ [k]: e.target.checked })} />{label}</label>
      ))}</div>
      <div className="grid2">
        <Field label="Credit score" htmlFor={`cs-${a.id}`}><input id={`cs-${a.id}`} className="input" inputMode="numeric" value={as.creditScore ?? ''} onChange={(e) => setA({ creditScore: e.target.value ? Number(e.target.value) : undefined })} placeholder="e.g. 720" /></Field>
        <div className="field"><span className="label">Your rating</span><div className="btn-row">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={`btn small${(as.rating ?? 0) >= n ? ' primary' : ''}`} onClick={() => setA({ rating: n })} aria-label={`${n} out of 5`}>{n}</button>)}</div></div>
      </div>
      <Field label="Your notes" htmlFor={`an-${a.id}`}><textarea id={`an-${a.id}`} className="input" style={{ minHeight: 70 }} value={as.notes ?? ''} onChange={(e) => setA({ notes: e.target.value })} placeholder="Called the landlord: always paid on time" /></Field>
      <p className="tiny soft">Weigh history, references and income together. Income alone can't be the reason to say no.</p>
    </>
  );
}

/** Everyone's documents: the first applicant's from the form, each co-applicant's from their own link (or who is still waiting). */
function ApplicantDocs({ a }: { a: Applicant }) {
  const { act } = useStore();
  const [note, setNote] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const people = applicantPeople(a);
  const co = people.slice(1);
  if (!a.ids?.length && !a.creditScore && !co.length) return null;
  const done = co.filter((p) => p.docs).length;
  const ask = async (i: number, send: boolean) => {
    setBusy(i); setNote((n) => ({ ...n, [i]: '' }));
    try {
      const r = await api<{ url?: string; sent?: string; at: string }>('POST', `/api/applicants/${encodeURIComponent(a.id)}/ask`, { person: i, send });
      act.updateApplicant(a.id, { people: people.map((p, j) => (j === i ? { ...p, asked: r.at } : p)) });
      if (r.url) { await navigator.clipboard?.writeText(r.url).catch(() => undefined); setNote((n) => ({ ...n, [i]: `Link copied. It works for ${14} days: send it to ${people[i].name.split(' ')[0]} by text or email.` })); }
      else setNote((n) => ({ ...n, [i]: `Reminder sent to ${r.sent}.` }));
    } catch (x) { setNote((n) => ({ ...n, [i]: (x as Error).message })); } finally { setBusy(null); }
  };
  const stubs = (list?: { fileId: string; name: string }[]) => (list?.length ? list.map((x, k) => <FileView key={x.fileId} id={x.fileId} label={`Pay stub ${k + 1}`} text={`Stub ${k + 1}`} />) : <span className="soft">None</span>);
  return <>
    <h3 style={{ margin: '16px 0 6px' }}>Documents{co.length ? <span className="small soft" id={`ap-docs-count-${a.id}`}> · {done + (a.ids?.length ? 1 : 0)} of {people.length} people have sent theirs</span> : null}</h3>
    <div id={`ap-docs-${a.id}`}>
      {co.length > 0 && <h4 className="ap-doc-who">{people[0].name}</h4>}
      <div className="kv">
        {a.ids?.map((x, i) => <span key={x.fileId} style={{ display: 'contents' }}><div>ID {i + 1}</div><div style={{ fontFamily: 'inherit' }}>{x.type} <FileView id={x.fileId} label={x.type} /></div></span>)}
        {a.creditScore ? <><div>Credit score</div><div>{a.creditScore}{a.creditSource ? ` · ${a.creditSource}` : ''}</div></> : null}
        {a.creditReportFileId && <><div>Credit report</div><div><FileView id={a.creditReportFileId} label="Credit report" /></div></>}
        {a.ids?.length ? <><div>Pay stubs</div><div className="btn-row" style={{ gap: 4 }}>{stubs(a.payStubs)}</div></> : null}
      </div>
      {co.map((p, k) => {
        const i = k + 1;
        return <div key={i}>
          <h4 className="ap-doc-who" id={`ap-co-${a.id}-${i}`}>{p.name} {p.docs ? <span className="status paid">Documents in</span> : <span className="status due">Waiting{p.asked ? ` · asked ${fmtDate(p.asked.slice(0, 10))}` : ''}</span>}</h4>
          {p.docs ? <div className="kv">
            {p.docs.ids.map((x, j) => <span key={x.fileId} style={{ display: 'contents' }}><div>ID {j + 1}</div><div style={{ fontFamily: 'inherit' }}>{x.type} <FileView id={x.fileId} label={x.type} /></div></span>)}
            <div>Credit score</div><div>{p.docs.creditScore} · {p.docs.creditSource}</div>
            {p.docs.creditReportFileId && <><div>Credit report</div><div><FileView id={p.docs.creditReportFileId} label="Credit report" /></div></>}
            <div>Pay stubs</div><div className="btn-row" style={{ gap: 4 }}>{stubs(p.docs.payStubs)}</div>
          </div> : serverMode() ? <>
            <div className="btn-row">
              {p.email && <button type="button" className="btn small" id={`ap-remind-${a.id}-${i}`} disabled={busy === i} onClick={() => void ask(i, true)}><Icon name="send" size={14} />{p.asked ? 'Send reminder' : 'Ask for documents'}</button>}
              <button type="button" className="btn small ghost" id={`ap-copy-${a.id}-${i}`} disabled={busy === i} onClick={() => void ask(i, false)}><Icon name="share" size={14} />Copy link</button>
            </div>
            {note[i] && <p className="small soft" role="status" style={{ margin: '4px 0 0' }}>{note[i]}</p>}
          </> : <p className="small soft">Waiting for their documents.</p>}
        </div>;
      })}
    </div>
    <p className="tiny soft">Only you can see these. They are deleted with the application (90 days after you decline it).</p>
  </>;
}

/** Opens an applicant's ID or credit report (kept on the server, for the landlord only). */
function FileView({ id, label, text = 'View' }: { id: string; label: string; text?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!serverMode()) return null;
  const open = async () => {
    const w = window.open('', '_blank'); setBusy(true); setErr('');
    try {
      const r = await fetch(`/api/application-files/${id}`, { credentials: 'same-origin', headers: { 'X-Keyholder': '1' } });
      if (!r.ok) throw new Error(r.status === 404 ? 'Deleted with the application.' : 'Could not open it. Try again.');
      const url = URL.createObjectURL(await r.blob());
      if (w) w.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (x) { w?.close(); setErr((x as Error).message); } finally { setBusy(false); }
  };
  return <><button type="button" className="btn small ghost" onClick={open} aria-label={`View ${label}`} disabled={busy}><Icon name="search" size={14} />{busy ? 'Opening…' : text}</button>{err && <span className="small acct-error"> {err}</span>}</>;
}

// =====================================================================================
// Raising the rent: a suggestion when rent is below the local estimate, and always one tap away
// =====================================================================================
export function RaiseRent({ lease, onClose }: { lease: Lease; onClose: () => void }) {
  const { state } = useStore();
  const prop = propertyOf(state, lease)!;
  return <FormWizard lease={lease} formId={formsFor(prop.province, 'rent-increase')[0].id} onClose={onClose} />;
}

/**
 * The "⋯" menu on a unit row. It opens on top of the page (not inside the card, which would cut it off), next to
 * its button, upward when the button is near the bottom of the screen, and follows the button when the page
 * scrolls. Escape, a click elsewhere, or the button leaving the screen closes it.
 */
