import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError } from '../data/api';
import { shrinkPhoto } from '../data/docs';
import { fmtDate } from '../lib/dates';
import { fmt } from '../lib/money';
import { AREAS, EMERGENCIES, URGENCY_LABEL } from '../lib/repairs';
import type { RepairUrgency } from '../data/types';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';

// The tenant portal (keyholder.cloud/portal): free for tenants, no password. The landlord invites each person on the
// lease; they sign in with a link sent to their email. They see their rent, receipts and documents, send repair
// requests and upload their insurance. After they move out they can read it (not send) for 12 months.

export const isPortalPage = () => typeof window !== 'undefined' && /^\/portal\/?$/.test(window.location.pathname);

type Home = { key: string; place: string; landlord: string; access: 'active' | 'read-only' };
type Me = { email: string; homes: Home[] };
type Pay = { id: string; date: string; what: string; amount: number; method: string; receipt: { id: string; number: number } | null };
type Doc = { id: string; kind: 'lease' | 'inspection' | 'notice'; title: string; date: string; pdf: boolean };
type Repair = { id: string; title: string; details: string; area: string; urgency: RepairUrgency; urgencyLabel: string; status: 'new' | 'scheduled' | 'done' | 'declined'; statusLine: string; createdAt: string; by: string; photos: string[]; declinedReason: string; history: { at: string; text: string }[] };
type View = {
  key: string; me: string; names: string[]; access: 'active' | 'read-only'; place: string; landlord: string;
  rent: { amount: number; dueDay: number; start: string; end: string } | null;
  balance: { owing: number; next: { date: string; amount: number } | null };
  payments: Pay[]; documents: Doc[]; repairs: Repair[];
  insurance: { fileName: string; expires: string; insurer: string; fileId: string } | null;
};

const top = (right?: ReactNode) => <div className="acct-top"><span aria-label="Keyholder"><Brand size={26} /></span>{right}</div>;
const base = (key: string) => `/api/portal/homes/${encodeURIComponent(key)}`;
const when = (iso: string) => fmtDate(iso.slice(0, 10));

export function PortalPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'out' | 'in' | 'link'>('loading');
  const [err, setErr] = useState('');
  const [key, setKey] = useState('');
  const token = new URLSearchParams(window.location.search).get('k');
  const load = async () => {
    try { const m = await api<Me>('GET', '/api/portal/me'); setMe(m); setState('in'); if (m.homes.length === 1) setKey(m.homes[0].key); }
    catch (e) { if (e instanceof ApiError && e.status === 401) setState(token ? 'link' : 'out'); else { setErr((e as Error).message); setState('out'); } }
  };
  useEffect(() => { document.title = 'Your tenant portal'; void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The link from the email: opened with a tap here (not by itself), so an email app's link checker cannot use it up.
  const openLink = async () => {
    setErr('');
    try { await api('POST', '/api/portal/session', { token }); window.history.replaceState(null, '', '/portal'); await load(); }
    catch (e) { setErr((e as Error).message); setState('out'); window.history.replaceState(null, '', '/portal'); }
  };
  const signOut = async () => { await api('POST', '/api/portal/signout').catch(() => null); setMe(null); setKey(''); setState('out'); };

  if (state === 'loading') return <div className="acct-page apply-page">{top()}<div className="acct-card"><p className="soft">Loading…</p></div></div>;
  if (state === 'link') return (
    <div className="acct-page apply-page">{top()}
      <div className="acct-card" id="pt-link"><h1>Your tenant portal</h1><p>Open your portal to see your rent, receipts and documents, and to send a repair request.</p>
        <button className="btn primary acct-login-btn" id="pt-open" onClick={() => void openLink()}>Open my portal</button></div>
    </div>
  );
  if (state === 'out' || !me) return <SignInCard err={err} />;
  const home = me.homes.find((h) => h.key === key);
  const signOutBtn = <button className="btn ghost small" id="pt-signout" onClick={() => void signOut()}><Icon name="logout" size={15} />Sign out</button>;
  if (!me.homes.length) return (
    <div className="acct-page apply-page">{top(signOutBtn)}
      <div className="acct-card" id="pt-none"><h1>Nothing here yet</h1><p>There is no rental for {me.email} in a tenant portal right now. Ask your landlord to invite you, or check that they have this email address.</p></div>
    </div>
  );
  if (!home) return (
    <div className="acct-page apply-page">{top(signOutBtn)}
      <div className="acct-card" id="pt-homes"><h1>Your rentals</h1><p className="soft">Choose one.</p>
        <ul className="pt-list">{me.homes.map((h) => <li key={h.key}><button className="pt-home" onClick={() => setKey(h.key)}><Icon name="home" size={18} /><span><strong>{h.place}</strong><small>{h.landlord}{h.access === 'read-only' ? ' · moved out' : ''}</small></span><Icon name="next" size={16} /></button></li>)}</ul>
      </div>
    </div>
  );
  return <HomeView k={home.key} many={me.homes.length > 1} back={() => setKey('')} right={signOutBtn} />;
}

function SignInCard({ err }: { err: string }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(err);
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg('');
    try { await api('POST', '/api/portal/link', { email: email.trim() }); setSent(true); } catch (x) { setMsg((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="acct-page apply-page">{top()}
      <form className="acct-card" id="pt-signin" onSubmit={(e) => void send(e)}>
        <h1>Your tenant portal</h1>
        {sent ? <p className="callout" role="status" id="pt-sent"><Icon name="mail" size={16} /> If {email.trim()} is in a tenant portal, a sign-in link is on its way. It works once, for 1 hour.</p> : <>
          <p>Free for tenants, with no password. Enter the email address your landlord has for you, and we send you a link to sign in.</p>
          <label className="field"><span>Your email</span><input className="input" id="pt-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {msg && <p className="small acct-error" role="alert">{msg}</p>}
          <button className="btn primary acct-login-btn" id="pt-send" disabled={busy || !/\S+@\S+\.\S+/.test(email)}>{busy ? 'Sending…' : 'Email me a link'}</button>
        </>}
        <p className="tiny soft" style={{ marginTop: 16 }}>Landlord? <a href="/#/today">Sign in to Keyholder</a>.</p>
      </form>
    </div>
  );
}

type Tab = 'home' | 'repairs' | 'documents' | 'payments';

function HomeView({ k, many, back, right }: { k: string; many: boolean; back: () => void; right: ReactNode }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  const [asking, setAsking] = useState(false);
  const load = () => api<View>('GET', base(k)).then(setV, (e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="acct-page apply-page">{top(right)}<div className="acct-card"><p className="callout warn" role="alert">{err}</p></div></div>;
  if (!v) return <div className="acct-page apply-page">{top(right)}<div className="acct-card"><p className="soft">Loading…</p></div></div>;
  const active = v.access === 'active';
  const open = v.repairs.filter((r) => r.status === 'new' || r.status === 'scheduled').length;
  const tabs: [Tab, string, string][] = [['home', 'Home', 'home'], ['repairs', open ? `Repairs (${open})` : 'Repairs', 'wrench'], ['documents', 'Documents', 'paper'], ['payments', 'Payments', 'receipt']];
  return (
    <div className="acct-page apply-page portal">
      {top(right)}
      <div className="pt-wrap apply-card" id="pt-home">
        <header className="pt-head">
          {many && <button className="btn ghost small pt-back" onClick={back}><Icon name="back" size={15} />Your rentals</button>}
          <h1>Hello {v.me.split(' ')[0]}</h1>
          <p className="apply-facts"><span><Icon name="pin" size={15} />{v.place}</span><span><Icon name="user" size={15} />Landlord: {v.landlord}</span></p>
        </header>
        <nav className="pt-tabs" role="tablist" aria-label="Your portal">{tabs.map(([id, label, icon]) => <button key={id} role="tab" aria-selected={tab === id} id={`pt-tab-${id}`} className={tab === id ? 'on' : ''} onClick={() => { setTab(id); setAsking(false); }}><Icon name={icon} size={18} /><span>{label}</span></button>)}</nav>
        {!active && <p className="callout warn" id="pt-readonly"><Icon name="info" size={16} /> Your tenancy has ended. You can read and download everything here for 12 months after you moved out.</p>}

        {tab === 'home' && <div className="pt-stack">
          <div className="pt-cards">
            <section className={`pt-panel pt-card ${v.balance.owing > 0 ? 'owing' : 'ok'}`} id="pt-balance">
              <small>Rent</small>
              {v.balance.owing > 0 ? <strong>{fmt(v.balance.owing)} owing</strong> : <strong><Icon name="check" size={20} /> Paid up</strong>}
              {v.balance.next && <span>Next: {fmt(v.balance.next.amount)} due {fmtDate(v.balance.next.date)}</span>}
              {v.rent && <span className="soft small">{fmt(v.rent.amount)} a month, due on day {v.rent.dueDay}. Started {fmtDate(v.rent.start)}{v.rent.end ? `, ends ${fmtDate(v.rent.end)}` : ''}.</span>}
            </section>
            <Insurance k={k} v={v} reload={load} />
          </div>
          {active && <section className="pt-panel pt-action">
            <span className="pt-action-icon"><Icon name="wrench" size={22} /></span>
            <div><h2>Something needs fixing?</h2><p className="soft small">Send a request with photos. You can follow it here.</p></div>
            <button className="btn primary" id="pt-new-repair" onClick={() => { setTab('repairs'); setAsking(true); }}>Ask for a repair</button>
          </section>}
        </div>}

        {tab === 'repairs' && (asking && active
          ? <section className="pt-panel"><h2 className="pt-h">Ask for a repair</h2><RepairForm k={k} cancel={() => setAsking(false)} done={() => { setAsking(false); void load(); }} /></section>
          : <Repairs k={k} v={v} ask={() => setAsking(true)} />)}

        {tab === 'documents' && <section className="pt-panel" id="pt-docs">
          <h2 className="pt-h">Documents</h2>
          {!v.documents.length ? <p className="soft">No documents yet. Your lease, inspection reports and any notices from {v.landlord} show here.</p>
            : <ul className="pt-rows">{v.documents.map((d) => (
              <li key={d.id}><span className="pt-row-icon"><Icon name={d.kind === 'lease' ? 'key' : d.kind === 'inspection' ? 'check' : 'paper'} size={18} /></span>
                <span><strong>{d.title}</strong><small>{fmtDate(d.date)}</small></span>
                {d.pdf ? <a className="btn small" href={`${base(k)}/documents/${encodeURIComponent(d.id)}`} target="_blank" rel="noopener"><Icon name="download" size={14} />PDF</a> : <small className="soft">Paper copy</small>}</li>))}</ul>}
        </section>}

        {tab === 'payments' && <section className="pt-panel" id="pt-payments">
          <h2 className="pt-h">Payments</h2>
          {!v.payments.length ? <p className="soft">No payments recorded yet.</p>
            : <ul className="pt-rows">{v.payments.map((p) => (
              <li key={p.id}><span className="pt-row-icon"><Icon name="cash" size={18} /></span>
                <span><strong>{fmt(p.amount)} · {months(p.what)}</strong><small>{fmtDate(p.date)} · {p.method}</small></span>
                {p.receipt ? <a className="btn small" href={`${base(k)}/receipts/${encodeURIComponent(p.receipt.id)}`} target="_blank" rel="noopener"><Icon name="download" size={14} />Receipt #{p.receipt.number}</a> : <small className="soft">No receipt yet</small>}</li>))}</ul>}
        </section>}

        <p className="pt-foot">Your tenant portal, sent by Keyholder for {v.landlord}. Only you can see it ({v.me}). To change your contact details, ask {v.landlord}.</p>
      </div>
    </div>
  );
}

/** Dates in a repair's notes (2026-12-08) read as dates (Dec 8, 2026). */
const days = (text: string) => text.replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (x) => fmtDate(x));
/** A month in a payment (2026-12) reads as December 2026. */
const months = (text: string) => text.replace(/\b(\d{4})-(\d{2})\b(?!-)/g, (_x, y: string, m: string) => `${new Date(Number(y), Number(m) - 1, 1).toLocaleString('en-CA', { month: 'long' })} ${y}`);

function Repairs({ k, v, ask }: { k: string; v: View; ask: () => void }) {
  return (
    <section id="pt-repairs" className="pt-stack">
      <div className="pt-section-head"><h2 className="pt-h">Repair requests</h2>
        {v.access === 'active' && <button className="btn primary" id="pt-ask" onClick={ask}><Icon name="plus" size={16} />Ask for a repair</button>}</div>
      {!v.repairs.length ? <p className="pt-panel soft">No repair requests yet.</p> : <ul className="pt-repairs pt-stack">{v.repairs.map((r) => (
        <li key={r.id} className={`pt-panel pt-repair ${r.status}`}>
          <div className="pt-repair-head"><strong>{r.title}</strong><span className={`status ${r.status === 'done' ? 'paid' : r.status === 'declined' ? 'vacant' : 'due'}`}>{r.status === 'new' ? 'Sent' : r.status === 'scheduled' ? 'Scheduled' : r.status === 'done' ? 'Fixed' : 'Declined'}</span></div>
          <p className="small soft pt-repair-meta">{r.area} · {r.urgencyLabel} · sent {when(r.createdAt)}{r.by !== v.me ? ` by ${r.by}` : ''}</p>
          <p className="pt-repair-now">{days(r.statusLine)}.{r.declinedReason ? ` ${r.declinedReason}` : ''}</p>
          {!!r.photos.length && <div className="in-photos">{r.photos.map((p) => <a key={p} className="in-thumb" href={`${base(k)}/files/${p}`} target="_blank" rel="noopener"><img src={`${base(k)}/files/${p}`} alt="Repair photo" /></a>)}</div>}
          <details className="pt-history"><summary>History ({r.history.length})</summary>
            <ol className="pt-timeline">{r.history.map((h, i) => <li key={i}><span>{when(h.at)}</span>{days(h.text)}</li>)}</ol></details>
        </li>))}</ul>}
    </section>
  );
}

/** A photo (made smaller) or a PDF, uploaded to the landlord's files. */
async function upload(k: string, file: File): Promise<string> {
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  let mime = 'image/jpeg', data: string;
  if (pdf) {
    if (file.size > 4.5 * 1024 * 1024) throw new Error(`${file.name} is over 4.5 MB. Use a smaller file or a photo.`);
    mime = 'application/pdf';
    data = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(new Error('That file could not be read.')); r.readAsDataURL(file); });
  } else data = (await shrinkPhoto(file, 1600, 0.82)).split(',')[1];
  return (await api<{ id: string }>('POST', `${base(k)}/files`, { name: file.name.slice(0, 150), mime, data })).id;
}

function RepairForm({ k, cancel, done }: { k: string; cancel: () => void; done: () => void }) {
  const [f, setF] = useState({ title: '', area: '', details: '', urgency: '' as RepairUrgency | '', enterOk: null as boolean | null, availability: '' });
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const set = (x: Partial<typeof f>) => { setF((v) => ({ ...v, ...x })); setMsg(''); };
  const ok = f.title.trim().length >= 3 && !!f.area && !!f.urgency && f.enterOk !== null;
  const add = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true); setMsg('');
    try { for (const file of [...files].slice(0, 6 - photos.length)) { const id = await upload(k, file); setPhotos((p) => [...p, { id, url: URL.createObjectURL(file) }]); } }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); if (pick.current) pick.current.value = ''; }
  };
  const send = async (e: FormEvent) => {
    e.preventDefault(); if (!ok || busy) return;
    setBusy(true); setMsg('');
    try { await api('POST', `${base(k)}/repairs`, { ...f, urgency: f.urgency, enterOk: !!f.enterOk, photos: photos.map((p) => p.id) }); done(); }
    catch (x) { setMsg((x as Error).message); setBusy(false); }
  };
  return (
    <form id="pt-repair-form" onSubmit={(e) => void send(e)}>
      <div className="callout warn pt-emergency" id="pt-emergency" role="note">
        <strong><Icon name="alert" size={16} /> An emergency? Call first, then send this.</strong>
        <ul>{EMERGENCIES.map((x) => <li key={x.what}><strong>{x.what}:</strong> {x.call}</li>)}</ul>
      </div>
      <label className="field"><span>What is wrong?</span><input className="input" id="pt-r-title" maxLength={120} placeholder="e.g. The kitchen tap drips" value={f.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <label className="field"><span>Where?</span><select className="input" id="pt-r-area" value={f.area} onChange={(e) => set({ area: e.target.value })}><option value="">Choose…</option>{AREAS.map((a) => <option key={a}>{a}</option>)}</select></label>
      <label className="field"><span>More details (optional)</span><textarea className="input" id="pt-r-details" maxLength={2000} placeholder="When did it start? What have you tried?" value={f.details} onChange={(e) => set({ details: e.target.value })} /></label>
      <div className="field"><span>Photos (optional, up to 6)</span>
        <div className="in-photos">{photos.map((p) => <span key={p.id} className="in-thumb"><img src={p.url} alt="Your photo" /></span>)}
          {photos.length < 6 && <button type="button" className="btn small" id="pt-r-photo" disabled={busy} onClick={() => pick.current?.click()}><Icon name="camera" size={15} />Add a photo</button>}</div>
        <input ref={pick} type="file" accept="image/*" multiple hidden id="pt-r-file" onChange={(e) => void add(e.target.files)} /></div>
      <fieldset className="field"><legend>How urgent?</legend>
        <div className="pt-choices">{(Object.keys(URGENCY_LABEL) as RepairUrgency[]).map((u) => <label key={u} className={`check ${f.urgency === u ? 'on' : ''}`}><input type="radio" name="urgency" value={u} checked={f.urgency === u} onChange={() => set({ urgency: u })} />{URGENCY_LABEL[u]}</label>)}</div></fieldset>
      <fieldset className="field"><legend>Can someone come in when you are not home?</legend>
        <div className="pt-choices"><label className={`check ${f.enterOk === true ? 'on' : ''}`}><input type="radio" name="enter" id="pt-r-enter-yes" checked={f.enterOk === true} onChange={() => set({ enterOk: true })} />Yes, with notice</label>
          <label className={`check ${f.enterOk === false ? 'on' : ''}`}><input type="radio" name="enter" id="pt-r-enter-no" checked={f.enterOk === false} onChange={() => set({ enterOk: false })} />No, only when I am home</label></div></fieldset>
      <label className="field"><span>When are you usually home? (optional)</span><input className="input" id="pt-r-avail" maxLength={300} placeholder="e.g. weekdays after 5, weekends" value={f.availability} onChange={(e) => set({ availability: e.target.value })} /></label>
      <p className="tiny soft">Your landlord gives you written notice before anyone comes in, as the law requires, unless it is an emergency.</p>
      {msg && <p className="small acct-error" role="alert">{msg}</p>}
      <div className="row" style={{ gap: 8 }}><button type="button" className="btn ghost" onClick={cancel}>Cancel</button>
        <button className="btn primary" id="pt-r-send" disabled={!ok || busy}>{busy ? 'Sending…' : 'Send to my landlord'}</button></div>
    </form>
  );
}

function Insurance({ k, v, reload }: { k: string; v: View; reload: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [expires, setExpires] = useState('');
  const [insurer, setInsurer] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const active = v.access === 'active';
  const save = async (e: FormEvent) => {
    e.preventDefault(); if (!file || !expires) return;
    setBusy(true); setMsg('');
    try { const fileId = await upload(k, file); await api('POST', `${base(k)}/insurance`, { fileId, fileName: file.name.slice(0, 150), expires, insurer }); setOpen(false); setFile(null); setMsg('Saved. Your landlord can see it.'); reload(); }
    catch (x) { setMsg((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className={`pt-panel pt-card ${v.insurance && v.insurance.expires >= new Date().toISOString().slice(0, 10) ? 'ok' : 'warn'}`} id="pt-ins-card">
      <small>Tenant insurance</small>
      <strong>{v.insurance ? 'On file' : 'Not on file'}</strong>
      <div id="pt-insurance">
      {v.insurance ? <p>Ends {fmtDate(v.insurance.expires)}{v.insurance.insurer ? ` · ${v.insurance.insurer}` : ''}<br /><span className="soft small">We remind you 30 days before. <a href={`${base(k)}/files/${v.insurance.fileId}`} target="_blank" rel="noopener">View your copy</a></span></p>
        : <p className="soft small">Many leases ask for it. Upload a photo or PDF of your policy.</p>}
      {msg && <p className="small" role="status" id="pt-ins-msg">{msg}</p>}
      {active && !open && <button className="btn small" id="pt-ins-open" onClick={() => setOpen(true)}><Icon name="plus" size={14} />{v.insurance ? 'Upload a new copy' : 'Upload my insurance'}</button>}
      {active && open && <form onSubmit={(e) => void save(e)} className="pt-ins-form">
        <label className="field"><span>Your policy (photo or PDF)</span><input className="input" id="pt-ins-file" type="file" accept="image/*,application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <div className="grid2"><label className="field"><span>Ends on</span><input className="input" id="pt-ins-exp" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></label>
          <label className="field"><span>Insurance company (optional)</span><input className="input" id="pt-ins-co" maxLength={120} value={insurer} onChange={(e) => setInsurer(e.target.value)} /></label></div>
        <div className="row" style={{ gap: 8 }}><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button><button className="btn primary" id="pt-ins-save" disabled={!file || !expires || busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>}
      </div>
    </section>
  );
}

// ---------------- What a contractor opens from the job email (keyholder.cloud/job/<token>) ----------------
export const jobToken = () => (typeof window !== 'undefined' && /^\/job\/[A-Za-z0-9_-]+\/?$/.test(window.location.pathname) ? window.location.pathname.slice(5).replace(/\/$/, '') : null);
type Job = { contractor: string; landlord: string; landlordEmail: string; place: string; title: string; area: string; details: string; urgency: string; when: string; availability: string; enterOk: boolean; photos: string[]; done: boolean };

export function JobPage({ token }: { token: string }) {
  const [j, setJ] = useState<Job | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<Job>('GET', `/api/job/${encodeURIComponent(token)}`).then((x) => { setJ(x); document.title = `Repair job · ${x.place}`; }, (e) => setErr((e as Error).message)); }, [token]);
  if (err) return <div className="acct-page apply-page">{top()}<div className="acct-card"><h1>Repair job</h1><p className="callout warn" role="alert">{err}</p></div></div>;
  if (!j) return <div className="acct-page apply-page">{top()}<div className="acct-card"><p className="soft">Loading…</p></div></div>;
  const src = (p: string) => `/api/job/${encodeURIComponent(token)}/files/${p}`;
  return (
    <div className="acct-page apply-page">{top()}
      <div className="acct-card apply-card" id="job">
        <h1>{j.title}</h1>
        {j.done && <p className="callout" id="job-done"><Icon name="check" size={16} /> This job is closed.</p>}
        <p className="apply-facts"><span><Icon name="pin" size={15} />{j.place}</span><span><Icon name="wrench" size={15} />{j.area} · {j.urgency}</span>{j.when && <span><Icon name="calendar" size={15} />{j.when}</span>}</p>
        {j.details && <p>{j.details}</p>}
        <ul className="pt-rows">
          <li><Icon name="clock" size={18} /><span><strong>Tenant usually home</strong><small>{j.availability || 'Not given'}</small></span></li>
          <li><Icon name="door" size={18} /><span><strong>Going in when the tenant is not home</strong><small>{j.enterOk ? 'Yes, they agreed' : 'No: only when they are home'}</small></span></li>
        </ul>
        {!!j.photos.length && <div className="in-photos" style={{ marginTop: 12 }}>{j.photos.map((p) => <a key={p} className="in-thumb" href={src(p)} target="_blank" rel="noopener"><img src={src(p)} alt="Photo of the problem" /></a>)}</div>}
        <p className="small" style={{ marginTop: 16 }}>Questions, or your invoice when it is done: {j.landlordEmail ? <a href={`mailto:${j.landlordEmail}`}>email {j.landlord}</a> : `reply to the email from ${j.landlord}`}.</p>
        <p className="tiny soft">This page is only for you ({j.contractor}). Sent by Keyholder for {j.landlord}.</p>
      </div>
    </div>
  );
}
