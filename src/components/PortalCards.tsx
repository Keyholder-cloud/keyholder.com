import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../data/store';
import { serverMode } from '../data/api';
import { invitePortal, loadPortalPeople, portalStatus, usePortalPeople } from '../data/portal';
import { photoSrc, saveBillFile } from '../data/docs';
import type { Tenant } from '../data/types';
import { addDays, fmtDate } from '../lib/dates';
import { tenantPeople } from '../lib/people';
import { portalAccess, STATUS_LABEL, URGENCY_SHORT } from '../lib/repairs';
import { afterSave } from '../screens/Repairs';
import { Field, SlideToConfirm } from './ui';
import { Icon } from './Icon';
import { track } from '../lib/analytics';

// On a tenant's page: their tenant portal (invite, and whether they signed in), their insurance, and their repairs.

export function PortalCard({ t, open }: { t: Tenant; open?: boolean }) {
  const { state, act, today } = useStore();
  const list = usePortalPeople();
  const st = portalStatus(list, t.id);
  const [asking, setAsking] = useState(!!open);
  const [busy, setBusy] = useState(false);
  const emails = tenantPeople(t).filter((p) => p.email);
  const access = portalAccess(state, t, today);
  const invite = async () => {
    setBusy(true);
    try {
      if (serverMode()) { const r = await afterSave(() => invitePortal(t.id)); track('portal_invite_sent'); act.say(`Portal invite sent to ${r.to.join(', ')}.`); await loadPortalPeople(true); }
      else act.say(`On your live account, ${emails.map((p) => p.name.split(' ')[0]).join(' and ')} get${emails.length > 1 ? '' : 's'} an email with a link to their portal.`);
      // The move-in step on Home is done.
      for (const l of state.leases.filter((x) => x.tenantId === t.id && !x.portalInvited)) act.saveLease({ ...l, portalInvited: today });
      setAsking(false);
    } catch (e) { act.say((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="sheet" id="td-portal">
      <h2 style={{ marginBottom: 6 }}>Tenant portal</h2>
      <p className="small soft" style={{ marginTop: 0 }}>Free for tenants, no password: they see their rent, receipts and documents, and send repair requests.</p>
      <p className="portal-status" id="td-portal-status"><Icon name={st.label === 'Signed in' ? 'check' : st.label ? 'mail' : 'user'} size={14} />
        {st.label === 'Signed in' ? `Signed in ${fmtDate(st.at.slice(0, 10))}` : st.label === 'Invited' ? `Invited ${fmtDate(st.at.slice(0, 10))}, not signed in yet` : 'Not invited yet'}</p>
      {!access ? <p className="small soft">This tenancy ended more than 12 months ago.</p>
        : !emails.length ? <p className="small callout warn">Add {t.names[0].split(' ')[0]}'s email address first.</p>
        : asking ? <div style={{ marginTop: 8 }} id="td-portal-slide">
            <p className="small">Emails {emails.map((p) => p.email).join(', ')} {emails.length > 1 ? 'each their own' : 'a'} sign-in link.</p>
            {busy ? <p className="soft small">Sending…</p> : <SlideToConfirm label="Slide to send the invite" onConfirm={() => void invite()} />}
            <button className="btn ghost small" onClick={() => setAsking(false)}>Cancel</button></div>
        : <button className="btn small" id="td-portal-invite" onClick={() => setAsking(true)}><Icon name="mail" size={14} />{st.label ? 'Send the invite again' : 'Invite to portal'}</button>}
    </div>
  );
}

export function InsuranceCard({ t, open }: { t: Tenant; open?: boolean }) {
  const { act, today } = useStore();
  const ins = t.insurance;
  const [edit, setEdit] = useState(!!open && !ins);
  const [file, setFile] = useState<File | null>(null);
  const [expires, setExpires] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const soon = ins && ins.expires <= addDays(today, 30);
  const save = async () => {
    if (!file || !expires) return;
    setBusy(true); setErr('');
    try { const id = await saveBillFile(file, 'receipt'); act.setInsurance(t.id, { fileId: id, fileName: file.name.slice(0, 120), expires, uploadedAt: new Date().toISOString(), by: 'You' }); setEdit(false); setFile(null); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="sheet" id="td-insurance">
      <h2 style={{ marginBottom: 6 }}>Tenant insurance</h2>
      {ins ? <p className={`small ${soon ? 'callout warn' : ''}`} id="td-ins-line">{ins.expires < today ? 'Ended' : 'Ends'} <strong>{fmtDate(ins.expires)}</strong>{ins.insurer ? ` · ${ins.insurer}` : ''} · <a href={photoSrc(ins.fileId)} target="_blank" rel="noopener">View</a>
        <span className="tiny soft" style={{ display: 'block' }}>Uploaded by {ins.by} on {fmtDate(ins.uploadedAt.slice(0, 10))}. You and the tenant get a reminder 30 days before it ends.</span></p>
        : <p className="small soft">None on file. Tenants upload it in their portal, or add a copy you were given.</p>}
      {edit ? <div className="rp-form">
        <Field label="Policy (photo or PDF)" htmlFor="td-ins-file"><input id="td-ins-file" className="input" type="file" accept="image/*,application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <Field label="Ends on" htmlFor="td-ins-exp"><input id="td-ins-exp" className="input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></Field>
        {err && <p className="small acct-error" role="alert">{err}</p>}
        <div className="row" style={{ gap: 8 }}><button className="btn ghost small" onClick={() => setEdit(false)}>Cancel</button><button className="btn primary small" id="td-ins-save" disabled={!file || !expires || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></div>
      </div> : <button className="btn small" id="td-ins-add" onClick={() => setEdit(true)}><Icon name="shield" size={14} />{ins ? 'Add a newer copy' : 'Add a copy'}</button>}
    </div>
  );
}

export function TenantRepairs({ t }: { t: Tenant }) {
  const { state } = useStore();
  const list = (state.repairs ?? []).filter((r) => r.tenantId === t.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!list.length) return null;
  return (
    <section className="section" id="td-repairs">
      <div className="spread"><h2 className="section-title">Repairs</h2><Link className="small" to="/repairs">All repairs</Link></div>
      <ul className="rp-list">{list.slice(0, 6).map((r) => (
        <li key={r.id}><Link className="rp-row" to={`/repairs?id=${r.id}`} style={{ textDecoration: 'none' }}>
          <span className="tile-ic peach"><Icon name="wrench" size={18} /></span>
          <span className="rp-main"><strong>{r.title}</strong><small>{r.area} · {fmtDate(r.createdAt.slice(0, 10))}</small></span>
          <span className="rp-side"><span className={`status ${r.status === 'done' ? 'paid' : r.status === 'declined' ? 'vacant' : 'due'}`}>{r.status === 'new' ? URGENCY_SHORT[r.urgency] : STATUS_LABEL[r.status]}</span></span>
        </Link></li>))}</ul>
    </section>
  );
}
