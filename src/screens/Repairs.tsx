import { useState } from 'react';
import { NavLink, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useStore, uid } from '../data/store';
import { api, ApiError, serverMode } from '../data/api';
import * as sync from '../data/sync';
import { photoSrc, saveBillFile, DOC_ACCEPT } from '../data/docs';
import type { AppState, CCAClass, Cents, Contractor, Repair, RepairUrgency } from '../data/types';
import { AREAS, STATUS_LABEL, TRADES, URGENCY_SHORT, openRepairs } from '../lib/repairs';
import { CCA_CLASSES } from '../lib/jurisdiction';
import { fmtDate } from '../lib/dates';
import { fmt } from '../lib/money';
import { tenantPeople } from '../lib/people';
import { activeLeases } from '../lib/finance';
import { BackToMore, PageSub } from '../components/Guide';
import { Drawer, Field, MoneyInput, Seg, SlideToConfirm } from '../components/ui';
import { Icon } from '../components/Icon';
import { VisitNoticeDrawer } from '../components/VisitNotice';

// Repairs (the landlord's side): requests tenants send from their portal (or that the landlord adds after a call),
// each with its dated record, and the contractors the landlord trusts. Nothing is emailed until the landlord slides.

/** "Maya Chen · 12 Faraday · Unit 2" */
export function repairWhere(state: AppState, r: Repair) {
  const t = state.tenants.find((x) => x.id === r.tenantId);
  const u = state.units.find((x) => x.id === r.unitId); const p = state.properties.find((x) => x.id === u?.propertyId);
  const l = state.leases.find((x) => x.id === r.leaseId);
  return [t?.names.join(' & '), p?.nickname || p?.address, l?.room ?? (u ? (/^[A-Z0-9]{1,3}$/i.test(u.label) ? `Unit ${u.label}` : u.label) : '')].filter(Boolean).join(' · ');
}
const ago = (iso: string, today: string) => { const d = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(iso)) / 86400_000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
const pill = (r: Repair) => (r.status === 'done' ? 'paid' : r.status === 'declined' ? 'vacant' : r.status === 'new' && r.urgency === 'urgent' ? 'late' : 'due');

/** Calls a send route once the latest changes are saved (the server reads what is saved). */
export async function afterSave<T>(fn: () => Promise<T>): Promise<T> {
  for (let k = 0; ; k++) {
    await new Promise((ok) => setTimeout(ok, k ? 800 : 50));
    await sync.flush();
    try { return await fn(); } catch (e) { if (!(e instanceof ApiError && e.status === 404) || k >= 6) throw e; }
  }
}

export function RepairsPage() {
  const { tab = 'requests' } = useParams();
  const { state, today } = useStore();
  const loc = useLocation();
  const nav = useNavigate();
  const openId = new URLSearchParams(loc.search).get('id');
  const [adding, setAdding] = useState(new URLSearchParams(loc.search).has('add'));
  const list = state.repairs ?? [];
  const waiting = openRepairs(state);
  const scheduled = list.filter((r) => r.status === 'scheduled').sort((a, b) => (a.scheduledOn ?? '').localeCompare(b.scheduledOn ?? ''));
  const closed = list.filter((r) => r.status === 'done' || r.status === 'declined').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const open = list.find((r) => r.id === openId);
  const row = (r: Repair) => (
    <li key={r.id}><button className="rp-row" id={`rp-${r.id}`} onClick={() => nav(`/repairs?id=${r.id}`)}>
      <span className={`tile-ic ${r.urgency === 'urgent' && r.status === 'new' ? 'rose' : 'peach'}`}><Icon name="wrench" size={18} /></span>
      <span className="rp-main"><strong>{r.title}</strong><small>{repairWhere(state, r)} · {r.area}</small></span>
      <span className="rp-side"><span className={`status ${pill(r)}`}>{r.status === 'new' ? URGENCY_SHORT[r.urgency] : STATUS_LABEL[r.status]}</span>
        <small>{r.status === 'scheduled' && r.scheduledOn ? fmtDate(r.scheduledOn) : ago(r.createdAt, today)}</small></span>
    </button></li>
  );
  return (
    <div className="page">
      <BackToMore />
      <div className="page-head"><div><h1 className="title-ic"><span className="tile-ic peach" aria-hidden><Icon name="wrench" size={22} /></span>Repairs</h1><PageSub>Requests from your tenants, and the people who fix things</PageSub></div>
        {tab === 'requests' && <button className="btn" id="rp-add" onClick={() => setAdding(true)}><Icon name="plus" size={16} />Add a request</button>}</div>
      <nav className="tabs" aria-label="Repairs sections">
        <NavLink to="/repairs" end className={tab === 'requests' ? 'active' : ''}>Requests{waiting.length ? ` (${waiting.length})` : ''}</NavLink>
        <NavLink to="/repairs/contractors" className={tab === 'contractors' ? 'active' : ''}>Contractors</NavLink>
      </nav>
      {tab === 'contractors' ? <Contractors /> : <>
        {!list.length && <div className="empty-card" id="rp-empty"><Icon name="wrench" size={28} /><p><strong>No repair requests yet.</strong> Invite your tenants to their portal (on each tenant's page): they send requests with photos, and you see them here and on Home.</p></div>}
        {!!waiting.length && <section className="section"><h2 className="section-title">Waiting on you</h2><ul className="rp-list" id="rp-new">{waiting.map(row)}</ul></section>}
        {!!scheduled.length && <section className="section"><h2 className="section-title">Scheduled</h2><ul className="rp-list" id="rp-scheduled">{scheduled.map(row)}</ul></section>}
        {!!closed.length && <section className="section"><h2 className="section-title">Done</h2><ul className="rp-list" id="rp-closed">{closed.slice(0, 30).map(row)}</ul></section>}
      </>}
      {open && <RepairDrawer r={open} onClose={() => nav('/repairs', { replace: true })} />}
      {adding && <AddRepair onClose={(id) => { setAdding(false); if (id) nav(`/repairs?id=${id}`); }} />}
    </div>
  );
}

type Step = '' | 'schedule' | 'done' | 'decline' | 'notice';

export function RepairDrawer({ r, onClose }: { r: Repair; onClose: () => void }) {
  const { state, act } = useStore();
  const [step, setStep] = useState<Step>('');
  const [busy, setBusy] = useState(false);
  const live = serverMode();
  const t = state.tenants.find((x) => x.id === r.tenantId);
  const c = state.contractors?.find((x) => x.id === r.contractorId);
  const emails = t ? tenantPeople(t).filter((p) => p.email) : [];
  const told = (what: string) => r.history.some((h) => h.what === 'tenant-told' && h.text.includes(what));
  const jobSent = r.history.some((h) => h.what === 'job-sent' && h.text.includes(r.scheduledOn ?? '~'));
  const sendJob = async () => {
    setBusy(true);
    try {
      if (live) { const x = await afterSave(() => api<{ to: string | null }>('POST', `/api/repairs/${encodeURIComponent(r.id)}/job`)); act.say(x.to ? `Job sent to ${x.to}, with a copy to you.` : 'That job was already sent.'); }
      else act.say(`On your live account, ${c?.name ?? 'the contractor'} gets the job by email.`);
      act.repairEvent(r.id, 'job-sent', `Job emailed to ${c?.company || c?.name || 'the contractor'} for ${r.scheduledOn ?? ''}`);
    } catch (e) { act.say((e as Error).message); } finally { setBusy(false); }
  };
  const tell = async () => {
    setBusy(true);
    const what = r.status === 'scheduled' ? `scheduled ${r.scheduledOn ?? ''}` : r.status === 'done' ? 'fixed' : 'declined';
    try {
      if (live) { const x = await afterSave(() => api<{ to: string[] }>('POST', `/api/repairs/${encodeURIComponent(r.id)}/tell`)); act.say(`Told ${x.to.join(', ')}.`); }
      else act.say(`On your live account, ${t?.names[0] ?? 'the tenant'} gets an email.`);
      act.repairEvent(r.id, 'tenant-told', `Tenant told: ${what}`);
    } catch (e) { act.say((e as Error).message); } finally { setBusy(false); }
  };
  const tellLabel = r.status === 'scheduled' ? `Slide to tell ${t?.names[0] ?? 'the tenant'} the date` : r.status === 'done' ? `Slide to tell ${t?.names[0] ?? 'the tenant'} it is fixed` : `Slide to tell ${t?.names[0] ?? 'the tenant'} why`;
  const tellKey = r.status === 'scheduled' ? `scheduled ${r.scheduledOn ?? ''}` : r.status === 'done' ? 'fixed' : 'declined';
  if (step === 'notice') return <VisitNoticeDrawer unitId={r.unitId} onClose={() => setStep('')}
    preset={{ date: r.scheduledOn, time: r.scheduledTime, kind: 'Maintenance or repair', notes: `${r.title} (${r.area}).${c ? ` ${c.company || c.name} will do the work.` : ''}` }}
    onSent={(vid) => act.repairEvent(r.id, 'notice', `Notice of entry given for ${r.scheduledOn ?? 'the visit'}`, { visitId: vid })} />;
  return (
    <Drawer title={r.title} onClose={onClose} wide>
      <p className="small soft" style={{ marginTop: 0 }} id="rp-where">{repairWhere(state, r)} · {r.area} · <span className={`status ${pill(r)}`}>{r.status === 'new' ? `New · ${URGENCY_SHORT[r.urgency]}` : STATUS_LABEL[r.status]}</span></p>
      {r.details && <p>{r.details}</p>}
      {!!r.photos.length && <div className="in-photos">{r.photos.map((p) => <a key={p} className="in-thumb" href={photoSrc(p)} target="_blank" rel="noopener"><img src={photoSrc(p)} alt="Photo of the problem" /></a>)}</div>}
      <ul className="pt-rows" style={{ marginTop: 8 }}>
        <li><Icon name="clock" size={18} /><span><strong>Usually home</strong><small>{r.availability || 'Not given'}</small></span></li>
        <li><Icon name="door" size={18} /><span><strong>Come in when they are not home</strong><small>{r.enterOk ? 'Yes, with notice' : 'No: only when they are home'}</small></span></li>
        {c && <li><Icon name="user" size={18} /><span><strong>{c.name}{c.company ? `, ${c.company}` : ''}</strong><small>{c.trade}{c.phone ? ` · ${c.phone}` : ''} · {c.email}</small></span></li>}
        {r.expenseId && r.cost ? <li><Icon name="receipt" size={18} /><span><strong>{fmt(r.cost)} filed as {r.work === 'upgrade' ? 'an improvement' : 'a repair'}</strong><small>In Expenses{r.invoiceFileId ? ', with the invoice' : ''}</small></span></li> : null}
      </ul>

      {step === '' && <div className="rp-actions">
        {r.status === 'new' && <><button className="btn primary" id="rp-schedule" onClick={() => setStep('schedule')}><Icon name="calendar" size={16} />Schedule</button>
          <button className="btn" id="rp-done" onClick={() => setStep('done')}><Icon name="check" size={16} />It is fixed</button>
          <button className="btn ghost" id="rp-decline" onClick={() => setStep('decline')}>Decline</button></>}
        {r.status === 'scheduled' && <>
          {c?.email && !jobSent && <div className="rp-slide" id="rp-job"><p className="small">Email the job to {c.name}: the address, what is wrong, photos, and when {t?.names[0] ?? 'the tenant'} is home.</p>
            {busy ? <p className="soft small">Sending…</p> : <SlideToConfirm label={`Slide to send the job to ${c.name.split(' ')[0]}`} onConfirm={() => void sendJob()} />}</div>}
          {!r.visitId && <button className="btn" id="rp-notice" onClick={() => setStep('notice')}><Icon name="door" size={16} />Give 24-hour notice of entry</button>}
          <button className="btn primary" id="rp-done" onClick={() => setStep('done')}><Icon name="check" size={16} />It is fixed</button>
          <button className="btn ghost" id="rp-reschedule" onClick={() => setStep('schedule')}>Change the date</button>
        </>}
        {r.status !== 'new' && !told(tellKey) && !(r.status === 'scheduled' && c?.email && !jobSent) && (emails.length
          ? <div className="rp-slide" id="rp-tell">{busy ? <p className="soft small">Sending…</p> : <SlideToConfirm label={tellLabel} onConfirm={() => void tell()} />}</div>
          : <p className="small callout warn">{t?.names[0] ?? 'The tenant'} has no email: tell them in person.</p>)}
      </div>}
      {step === 'schedule' && <Schedule r={r} onDone={() => setStep('')} />}
      {step === 'done' && <Finish r={r} onDone={() => setStep('')} />}
      {step === 'decline' && <Decline r={r} onDone={() => setStep('')} />}

      <h3 className="section-title" style={{ marginTop: 20 }}>Record</h3>
      <ol className="pt-timeline" id="rp-history">{r.history.map((h, i) => <li key={i}><span>{fmtDate(h.at.slice(0, 10))}</span>{h.text}</li>)}</ol>
      {r.status === 'declined' && r.declinedReason && <p className="small soft">Reason: {r.declinedReason}</p>}
      <p className="tiny soft" style={{ marginTop: 16 }}>Sent {fmtDate(r.createdAt.slice(0, 10))} by {r.by}{r.byEmail ? ` (${r.byEmail})` : ''}.{' '}
        {(r.status === 'declined' || r.status === 'new') && <button className="link-btn" id="rp-delete" onClick={() => { if (confirm('Remove this request? Its record goes too.')) { act.deleteRepair(r.id); onClose(); } }}>Remove</button>}</p>
    </Drawer>
  );
}

function Schedule({ r, onDone }: { r: Repair; onDone: () => void }) {
  const { state, act, today } = useStore();
  const cs = state.contractors ?? [];
  const [cid, setCid] = useState(r.contractorId ?? cs[0]?.id ?? '');
  const [date, setDate] = useState(r.scheduledOn ?? '');
  const [time, setTime] = useState(r.scheduledTime ?? '10:00');
  const [adding, setAdding] = useState(!cs.length);
  return (
    <div className="rp-form" id="rp-schedule-form">
      {adding ? <ContractorForm onSaved={(c) => { setCid(c.id); setAdding(false); }} onCancel={cs.length ? () => setAdding(false) : undefined} title="Add the contractor" /> : <>
        <Field label="Contractor" htmlFor="rp-c"><select id="rp-c" className="input" value={cid} onChange={(e) => (e.target.value === '+' ? setAdding(true) : setCid(e.target.value))}>
          <option value="">You, or someone not on your list</option>
          {cs.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? `, ${c.company}` : ''} · {c.trade}</option>)}
          <option value="+">+ Add a contractor</option></select></Field>
        <div className="grid2"><Field label="Date" htmlFor="rp-date"><input id="rp-date" className="input" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Time" htmlFor="rp-time"><input id="rp-time" className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field></div>
        <div className="row" style={{ gap: 8 }}><button className="btn ghost" onClick={onDone}>Cancel</button>
          <button className="btn primary" id="rp-save-schedule" disabled={!date} onClick={() => { act.scheduleRepair(r.id, { contractorId: cid || undefined, date, time }); onDone(); }}>Save</button></div>
        <p className="tiny soft">Nothing is sent yet. Next you can email the job to the contractor, give the tenants notice of entry, and tell the tenant the date.</p>
      </>}
    </div>
  );
}

function Finish({ r, onDone }: { r: Repair; onDone: () => void }) {
  const { act, today } = useStore();
  const [doneOn, setDoneOn] = useState(today);
  const [cost, setCost] = useState<Cents | undefined>(undefined);
  const [work, setWork] = useState<'repair' | 'upgrade'>('repair');
  const [cca, setCca] = useState<CCAClass | ''>('');
  const [invoice, setInvoice] = useState<{ id: string; name: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="rp-form" id="rp-finish-form">
      <div className="grid2"><Field label="Fixed on" htmlFor="rp-done-on"><input id="rp-done-on" className="input" type="date" max={today} value={doneOn} onChange={(e) => setDoneOn(e.target.value)} /></Field>
        <Field label="What it cost (optional)" htmlFor="rp-cost"><MoneyInput id="rp-cost" value={cost} onChange={setCost} /></Field></div>
      {!!cost && <>
        <Field label="For your taxes" hint={work === 'upgrade' ? 'An upgrade (a new roof, new appliances) is a capital improvement: it is claimed over years (CCA), not all this year.' : 'A repair puts things back as they were: claimed in full this year.'}>
          <Seg label="Repair or upgrade" value={work} onChange={setWork} options={[{ id: 'repair', label: 'Repair' }, { id: 'upgrade', label: 'Upgrade' }]} /></Field>
        {work === 'upgrade' && <Field label="Class" htmlFor="rp-cca"><select id="rp-cca" className="input" value={cca} onChange={(e) => setCca(e.target.value as CCAClass)}><option value="">Not sure yet</option>{CCA_CLASSES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>}
        <Field label="Invoice (photo or PDF)" htmlFor="rp-invoice">
          {invoice ? <span className="chip on" id="rp-invoice-name"><Icon name="paper" size={14} />{invoice.name}</span>
            : <input id="rp-invoice" className="input" type="file" accept={DOC_ACCEPT} disabled={busy} onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setBusy(true); setErr(''); try { setInvoice({ id: await saveBillFile(f, 'receipt'), name: f.name.slice(0, 120) }); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }} />}
        </Field></>}
      {err && <p className="small acct-error" role="alert">{err}</p>}
      <div className="row" style={{ gap: 8 }}><button className="btn ghost" onClick={onDone}>Cancel</button>
        <button className="btn primary" id="rp-save-done" disabled={!doneOn || busy} onClick={() => { act.finishRepair(r.id, { doneOn, cost, invoice, work, ...(cca ? { ccaClass: cca } : {}) }); onDone(); }}>{cost ? 'Mark fixed and file the cost' : 'Mark fixed'}</button></div>
    </div>
  );
}

function Decline({ r, onDone }: { r: Repair; onDone: () => void }) {
  const { act } = useStore();
  const [why, setWhy] = useState('');
  const reasons = ['This is the tenant\'s responsibility under the lease', 'It was fixed already', 'It is not a repair: it works as it should', 'Sent twice'];
  return (
    <div className="rp-form" id="rp-decline-form">
      <div className="choices">{reasons.map((x) => <button key={x} type="button" className="choice" aria-pressed={why === x} onClick={() => setWhy(x)}><span className="t">{x}</span></button>)}</div>
      <Field label="Reason, in your words" htmlFor="rp-why"><textarea id="rp-why" className="input" rows={2} maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      <div className="row" style={{ gap: 8 }}><button className="btn ghost" onClick={onDone}>Cancel</button><button className="btn primary" id="rp-save-decline" disabled={why.trim().length < 3} onClick={() => { act.declineRepair(r.id, why.trim()); onDone(); }}>Decline</button></div>
    </div>
  );
}

/** A request the landlord adds (the tenant called or texted). */
function AddRepair({ onClose }: { onClose: (id?: string) => void }) {
  const { state, act, today } = useStore();
  const leases = state.units.flatMap((u) => activeLeases(state, u.id, today));
  const [leaseId, setLeaseId] = useState(leases[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('');
  const [details, setDetails] = useState('');
  const [urgency, setUrgency] = useState<RepairUrgency>('soon');
  const lease = leases.find((l) => l.id === leaseId);
  const t = state.tenants.find((x) => x.id === lease?.tenantId);
  const ok = !!lease && !!t && title.trim().length >= 3 && !!area;
  return (
    <Drawer title="Add a repair request" onClose={() => onClose()}
      footer={<><button className="btn ghost" onClick={() => onClose()}>Cancel</button><button className="btn primary" id="rp-add-save" disabled={!ok} onClick={() => onClose(act.addRepair({ tenantId: t!.id, leaseId: lease!.id, unitId: lease!.unitId, title: title.trim(), area, details: details.trim(), urgency, photos: [], enterOk: false, availability: '', by: t!.names[0] }))}>Add</button></>}>
      {!leases.length ? <p className="soft">No tenants yet.</p> : <>
        <Field label="Tenant" htmlFor="rp-add-t"><select id="rp-add-t" className="input" value={leaseId} onChange={(e) => setLeaseId(e.target.value)}>{leases.map((l) => { const x = state.tenants.find((y) => y.id === l.tenantId); const u = state.units.find((y) => y.id === l.unitId); return <option key={l.id} value={l.id}>{x?.names.join(' & ')} · {l.room ?? `Unit ${u?.label ?? ''}`}</option>; })}</select></Field>
        <Field label="What is wrong" htmlFor="rp-add-title"><input id="rp-add-title" className="input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Dryer not heating" /></Field>
        <Field label="Where" htmlFor="rp-add-area"><select id="rp-add-area" className="input" value={area} onChange={(e) => setArea(e.target.value)}><option value="">Choose…</option>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></Field>
        <Field label="How urgent"><Seg label="How urgent" value={urgency} onChange={setUrgency} options={(['urgent', 'soon', 'whenever'] as RepairUrgency[]).map((u) => ({ id: u, label: URGENCY_SHORT[u] }))} /></Field>
        <Field label="Details (optional)" htmlFor="rp-add-details"><textarea id="rp-add-details" className="input" rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
      </>}
    </Drawer>
  );
}

// ---------------- Trusted contractors ----------------
function Contractors() {
  const { state, act } = useStore();
  const cs = state.contractors ?? [];
  const [edit, setEdit] = useState<Contractor | null | 'new'>(null);
  const jobs = (id: string) => (state.repairs ?? []).filter((r) => r.contractorId === id).length;
  return (
    <section id="rp-contractors">
      <p className="soft" style={{ marginTop: 0 }}>People you trust to fix things. When you schedule a repair, Keyholder emails them the job. Contact is by email only.</p>
      <button className="btn primary" id="ct-add" onClick={() => setEdit('new')}><Icon name="plus" size={16} />Add a contractor</button>
      {!cs.length ? <p className="small soft" style={{ marginTop: 12 }}>No contractors yet.</p> : <ul className="rp-list" style={{ marginTop: 12 }}>{cs.map((c) => (
        <li key={c.id}><button className="rp-row" onClick={() => setEdit(c)}>
          <span className="tile-ic lilac"><Icon name="user" size={18} /></span>
          <span className="rp-main"><strong>{c.name}{c.company ? `, ${c.company}` : ''}</strong><small>{c.trade} · {c.email}{c.phone ? ` · ${c.phone}` : ''}</small></span>
          <span className="rp-side"><small>{jobs(c.id) ? `${jobs(c.id)} job${jobs(c.id) > 1 ? 's' : ''}` : ''}</small></span>
        </button></li>))}</ul>}
      {edit && <Drawer title={edit === 'new' ? 'Add a contractor' : edit.name} onClose={() => setEdit(null)}>
        <ContractorForm c={edit === 'new' ? undefined : edit} onSaved={() => setEdit(null)} onCancel={() => setEdit(null)} />
        {edit !== 'new' && <button className="link-btn" style={{ marginTop: 12 }} onClick={() => { act.removeContractor(edit.id); setEdit(null); }}>Remove {edit.name}</button>}
      </Drawer>}
    </section>
  );
}

function ContractorForm({ c, onSaved, onCancel, title }: { c?: Contractor; onSaved: (c: Contractor) => void; onCancel?: () => void; title?: string }) {
  const { act } = useStore();
  const [f, setF] = useState<Contractor>(c ?? { id: uid('ctr'), name: '', company: '', trade: TRADES[0], email: '', phone: '', notes: '' });
  const set = (x: Partial<Contractor>) => setF((v) => ({ ...v, ...x }));
  const ok = f.name.trim().length > 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  return (
    <div className="rp-form" id="ct-form">
      {title && <h3 className="section-title" style={{ marginTop: 0 }}>{title}</h3>}
      <div className="grid2"><Field label="Name" htmlFor="ct-name"><input id="ct-name" className="input" maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Company (optional)" htmlFor="ct-co"><input id="ct-co" className="input" maxLength={80} value={f.company} onChange={(e) => set({ company: e.target.value })} /></Field></div>
      <div className="grid2"><Field label="Trade" htmlFor="ct-trade"><select id="ct-trade" className="input" value={f.trade} onChange={(e) => set({ trade: e.target.value })}>{TRADES.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Email" htmlFor="ct-email"><input id="ct-email" className="input" type="email" maxLength={120} value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field></div>
      <div className="grid2"><Field label="Phone (optional)" htmlFor="ct-phone"><input id="ct-phone" className="input" type="tel" maxLength={30} value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Notes (optional)" htmlFor="ct-notes"><input id="ct-notes" className="input" maxLength={300} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="e.g. Ask for Sam, fair prices" /></Field></div>
      <div className="row" style={{ gap: 8 }}>{onCancel && <button className="btn ghost" onClick={onCancel}>Cancel</button>}
        <button className="btn primary" id="ct-save" disabled={!ok} onClick={() => { const x = { ...f, name: f.name.trim(), email: f.email.trim(), company: f.company?.trim() || undefined, phone: f.phone?.trim() || undefined, notes: f.notes?.trim() || undefined }; act.saveContractor(x); onSaved(x); }}>Save</button></div>
    </div>
  );
}
