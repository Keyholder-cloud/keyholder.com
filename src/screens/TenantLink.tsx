import { useEffect, useState } from 'react';
import { api } from '../data/api';
import { photoSrc } from '../data/docs';
import { fmtDate } from '../lib/dates';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';
import { LeaseSignPage, type LeaseView } from './LeaseSign';

// What a tenant opens from their email (keyholder.cloud/t/<token>): their inspection report, to say what they
// disagree with until the date shown, or their lease, to read and sign. No account; the link is theirs alone.

export const tenantToken = () => (typeof window !== 'undefined' && /^\/t\/[A-Za-z0-9_-]+\/?$/.test(window.location.pathname) ? window.location.pathname.slice(3).replace(/\/$/, '') : null);

type Room = { name: string; condition: string; note: string; photos: string[] };
type View = { kind: 'inspection' | 'lease'; person: string; landlord: string; place: string;
  inspection?: { moveType: string; date: string; present: string[]; disputeBy: string; open: boolean; rooms: Room[]; disputes: { room: string; text: string; at: string }[] };
  lease?: LeaseView };

export function TenantLinkPage({ token }: { token: string }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const load = () => api<View>('GET', `/api/t/${encodeURIComponent(token)}`).then(setV, (e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = v ? (v.kind === 'lease' ? `Your lease · ${v.place}` : `Inspection report · ${v.place}`) : 'Keyholder'; }, [v]);
  const top = <div className="acct-top"><span aria-label="Keyholder"><Brand size={26} /></span></div>;
  if (err) return <div className="acct-page apply-page">{top}<div className="acct-card"><h1>This link</h1><p className="callout warn" role="alert">{err}</p></div></div>;
  if (!v) return <div className="acct-page apply-page">{top}<div className="acct-card"><p className="soft">Loading…</p></div></div>;
  return (
    <div className="acct-page apply-page tenant-link">
      {top}
      {v.inspection ? <InspectionView token={token} v={v} reload={load} /> : v.lease ? <LeaseSignPage token={token} person={v.person} landlord={v.landlord} place={v.place} lease={v.lease} reload={load} /> : null}
    </div>
  );
}

function InspectionView({ token, v, reload }: { token: string; v: View; reload: () => void }) {
  const i = v.inspection!;
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const items = Object.entries(pick).filter(([, t]) => t.trim().length >= 3).map(([room, text]) => ({ room, text: text.trim() }));
  const send = async () => {
    setBusy(true); setMsg('');
    try { await api('POST', `/api/t/${encodeURIComponent(token)}/dispute`, { items }); setPick({}); setMsg('Sent. Your landlord has it, and it is added to the report.'); reload(); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const toggle = (room: string) => setPick((p) => { const n = { ...p }; if (room in n) delete n[room]; else n[room] = ''; return n; });
  return (
    <div className="acct-card apply-card" id="tl-inspection">
      <h1>{i.moveType} inspection</h1>
      <p className="apply-facts"><span><Icon name="pin" size={15} />{v.place}</span><span><Icon name="calendar" size={15} />{fmtDate(i.date)}</span><span><Icon name="user" size={15} />Landlord: {v.landlord}</span></p>
      <p className="small soft">Present: {i.present.join(', ')}.</p>
      <a className="btn" href={`/api/t/${encodeURIComponent(token)}/pdf`} target="_blank" rel="noopener" id="tl-pdf"><Icon name="paper" size={16} />Open the report (PDF)</a>
      <p className={`callout ${i.open ? '' : 'warn'}`} id="tl-deadline" style={{ marginTop: 16 }}><Icon name="calendar" size={16} /> {i.open
        ? <>If you disagree with anything, tell {v.landlord} by <strong>{fmtDate(i.disputeBy)}</strong>: tap <em>I disagree</em> on that room and say why.</>
        : <>The time to disagree ended on {fmtDate(i.disputeBy)}. Talk to {v.landlord} directly.</>}</p>

      <ul className="in-rooms tl-rooms">{i.rooms.map((r) => (
        <li key={r.name} className={`in-room ${r.condition.toLowerCase()}`}>
          <div className="in-room-head"><strong>{r.name}</strong><span className={`status ${r.condition === 'Good' ? 'paid' : r.condition === 'Fair' ? 'due' : 'vacant'}`}>{r.condition}</span>
            {i.open && <button type="button" className={`btn small ${r.name in pick ? 'primary' : 'ghost'}`} aria-pressed={r.name in pick} onClick={() => toggle(r.name)}>I disagree</button>}</div>
          {r.note && <p className="small" style={{ margin: '6px 0 0' }}>{r.note}</p>}
          {!!r.photos.length && <div className="in-photos">{r.photos.map((p) => <a key={p} href={photoSrc(p, token)} target="_blank" rel="noopener" className="in-thumb"><img src={photoSrc(p, token)} alt={`${r.name} photo`} /></a>)}</div>}
          {r.name in pick && <textarea className="input" style={{ marginTop: 8 }} aria-label={`What you disagree with: ${r.name}`} placeholder="What is different? e.g. the scratch on the floor was already there" value={pick[r.name]} onChange={(e) => setPick((p) => ({ ...p, [r.name]: e.target.value }))} />}
        </li>
      ))}
        {i.open && <li className="in-room"><div className="in-room-head"><strong>Something else</strong><button type="button" className={`btn small ${'Other' in pick ? 'primary' : 'ghost'}`} onClick={() => toggle('Other')}>Add</button></div>
          {'Other' in pick && <textarea className="input" style={{ marginTop: 8 }} aria-label="Something else" value={pick.Other} onChange={(e) => setPick((p) => ({ ...p, Other: e.target.value }))} />}</li>}
      </ul>

      {!!i.disputes.length && <div className="callout" id="tl-sent" style={{ marginTop: 12 }}><strong>What you sent</strong><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{i.disputes.map((x, k) => <li key={k}><strong>{x.room}</strong>: {x.text} <span className="soft">({fmtDate(x.at.slice(0, 10))})</span></li>)}</ul></div>}
      {msg && <p className="small" role="status" id="tl-msg">{msg}</p>}
      {i.open && <button className="btn primary acct-login-btn" id="tl-send" disabled={!items.length || busy} onClick={() => void send()}>{busy ? 'Sending…' : items.length ? `Send to ${v.landlord} (${items.length})` : 'Choose a room to disagree with'}</button>}
      <p className="tiny soft" style={{ marginTop: 16 }}>This link is only for you ({v.person}). Sent by Keyholder for {v.landlord}.</p>
    </div>
  );
}
