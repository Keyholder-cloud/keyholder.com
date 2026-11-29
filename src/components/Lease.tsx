import { useEffect, useMemo, useState } from 'react';
import type { AppState, Lease, Notice, Signature } from '../data/types';
import { useStore } from '../data/store';
import { ApiError, serverMode } from '../data/api';
import * as sync from '../data/sync';
import { officialPdf, pdfName, testEmailForm } from '../data/officialForms';
import { completeLease, leasePdfUrl, saveDataUrl, sendLease } from '../data/docs';
import { addDays, addMonths, fmtDate } from '../lib/dates';
import { formById } from '../lib/forms';
import { province } from '../lib/jurisdiction';
import { KEYHOLDER_LEASE_VERSION, OFFICIAL, hasLeasePdf, leaseFormFor, ltbValues } from '../lib/ltbForms';
import { fmt } from '../lib/money';
import { propertyOf } from '../lib/notices';
import { tenantPeople } from '../lib/people';
import { Drawer, Field, Seg, SlideToConfirm } from './ui';
import { Icon } from './Icon';
import { SignaturePad, type Sig } from './SignaturePad';

// The lease, step by step: the province's own standard lease (Ontario 2229E, BC RTB-1) or Keyholder's lease for the
// other provinces. You read it in the app, sign it (type, draw or upload), and each tenant signs through their own
// secure link (or in person on your device). Everyone gets the signed copy.

/** The latest lease document for a tenancy. */
export const leaseDocOf = (state: AppState, leaseId: string): Notice | undefined =>
  [...state.notices].filter((n) => n.leaseId === leaseId && formById(n.formId)?.situation === 'lease').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

/** Where a lease is at, in a few words. */
export function leaseStatus(n: Notice | undefined): { label: string; tone: 'paid' | 'due' | 'vacant'; waiting?: string[] } {
  if (!n || (!n.official && !n.signing)) return { label: 'Not prepared', tone: 'vacant' };
  if (n.status === 'signed') return { label: n.tenantSignedOn ? `Signed ${fmtDate(n.tenantSignedOn)}` : 'Signed', tone: 'paid' };
  const waiting = n.signing ? n.signing.tenants.filter((t) => !t.signed).map((t) => t.name) : [];
  if (n.signing && !n.signing.landlord) return { label: 'Waiting for your signature', tone: 'due', waiting };
  return { label: waiting.length ? `Waiting for ${waiting.map((w) => w.split(' ')[0]).join(' & ')} to sign` : 'Sent to sign', tone: 'due', waiting };
}

/** A PDF shown in the app (made by the server), with a full-size button. */
export function PdfFrame({ load, title, id = 'pdf-frame', onShown }: { load: () => Promise<Blob>; title: string; id?: string; onShown?: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let u: string | null = null; let live = true;
    load().then((b) => { if (!live) return; u = URL.createObjectURL(b); setUrl(u); onShown?.(); }, (e) => live && setErr((e as Error).message));
    return () => { live = false; if (u) URL.revokeObjectURL(u); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="callout warn small" role="alert">{err}</p>;
  if (!url) return <div className="pdf-frame loading" id={id}><span className="soft small">Making the PDF…</span></div>;
  return (
    <div className="pdf-wrap" id={id}>
      <iframe className="pdf-frame" src={url} title={title} />
      <div className="btn-row" style={{ marginTop: 8 }}><a className="btn small" href={url} target="_blank" rel="noopener"><Icon name="paper" size={14} />Open full size</a><a className="btn small ghost" href={url} download={`${title}.pdf`}><Icon name="download" size={14} />Download</a></div>
    </div>
  );
}

const STEPS = ['The term', 'Rent and deposits', "What's included", 'Rules', 'Read it', 'Sign and send'] as const;

export function LeaseWizard({ lease, formId: given, onClose }: { lease: Lease; formId?: string; onClose: () => void }) {
  const { state, act, today } = useStore();
  const prop = propertyOf(state, lease)!;
  const fid = given && hasLeasePdf(given) ? given : leaseFormFor(prop.province);
  const form = formById(fid)!;
  const tenant = state.tenants.find((t) => t.id === lease.tenantId)!;
  const unit = state.units.find((u) => u.id === lease.unitId)!;
  const people = tenantPeople(tenant);
  const emails = people.filter((p) => p.email);
  const live = serverMode();
  const on = fid === 'on-lease', bc = fid === 'bc-1', kh = fid === 'gen-lease';
  const version = OFFICIAL[fid]?.version ?? KEYHOLDER_LEASE_VERSION;
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Record<string, string>>(() => ({
    termType: lease.end ? 'fixed' : 'monthly', termEnd: lease.end ?? addDays(addMonths(lease.start, 12), -1),
    condo: 'no', parkingDesc: lease.parking ? '1 parking space' : '', parkingRent: '',
    electricity: /hydro|electric/i.test(lease.utilities) && /tenant/i.test(lease.utilities) ? 'tenant' : 'landlord',
    heat: /heat|gas/i.test(lease.utilities) && /tenant/i.test(lease.utilities) ? 'tenant' : 'landlord',
    water: /water/i.test(lease.utilities) && /tenant/i.test(lease.utilities) ? 'tenant' : 'landlord',
    gas: 'no', ac: 'no', storage: 'no', laundry: 'no', guestParking: 'no', utilNote: '',
    keyDeposit: '', petDeposit: '', smoking: 'none', smokingRules: '', insurance: 'required', emailNotices: tenant.emailConsent ? 'yes' : 'no', nsf: '', extra: '',
    mailing: state.profile.mailingAddress ?? '',
  }));
  const set = (k: string, v: string) => setD((x) => ({ ...x, [k]: v }));
  const values = useMemo(() => ltbValues({ formId: fid, state, lease, details: d, servedOn: today, today }), [fid, state, lease, d, today]);
  const [read, setRead] = useState(false);
  const dKey = JSON.stringify(d);
  useEffect(() => { setRead(false); }, [dKey]);
  const [sig, setSig] = useState<Sig | null>(null);
  const [how, setHow] = useState<'email' | 'person' | 'paper'>(emails.length ? 'email' : 'person');
  const [busy, setBusy] = useState(false);
  const who = tenant.names.join(' & ');
  const name = pdfName({ kind: form.code, servedOn: today, createdAt: today }, who);

  const problems = [
    ...(d.termType === 'fixed' && !d.termEnd ? ['Add the date the fixed term ends (step 1).'] : []),
    ...(d.termType === 'fixed' && d.termEnd && d.termEnd <= lease.start ? ['The fixed term must end after it starts (step 1).'] : []),
    ...(!d.mailing.trim() ? ['Add your address for notices (step 4).'] : []),
  ];
  const cautions = on && !prop.postalCode ? ["The rental unit's postal code is blank on the lease (add it under Rentals → the property → Edit details)."] : [];
  const stepOk = [d.termType !== 'fixed' || (!!d.termEnd && d.termEnd > lease.start), true, true, !!d.mailing.trim(), problems.length === 0 && (read || !live), true];

  const finish = async () => {
    setBusy(true);
    try {
      if (d.mailing.trim() && d.mailing.trim() !== (state.profile.mailingAddress ?? '')) act.setProfile({ mailingAddress: d.mailing.trim() });
      const at = new Date().toISOString();
      const fileId = sig ? await saveDataUrl(sig.dataUrl, `Signature - ${state.profile.name}`, 'signature') : undefined;
      const landlord: Signature | undefined = how === 'paper' || !sig ? undefined : { name: state.profile.name, how: sig.how, at, fileId };
      const id = act.serveNotice({
        formId: fid, kind: form.code, leaseId: lease.id, tenantId: tenant.id, arrears: 0, periods: [],
        serveMethod: how === 'email' ? 'email' : 'hand', servedOn: today, servedBy: state.profile.name, details: d,
        official: { version, values },
        ...(how === 'paper' ? {} : { signing: { landlord, tenants: people.map((p) => ({ name: p.name, ...(p.email ? { email: p.email } : {}) })) } }),
      });
      onClose();
      if (how === 'email' && live) {
        let r: Awaited<ReturnType<typeof sendLease>> | null = null;
        for (let k = 0; !r; k++) {
          await new Promise((ok) => setTimeout(ok, k ? 800 : 50));
          await sync.flush();
          try { r = await sendLease(id); } catch (e) { if (!(e instanceof ApiError && e.status === 404) || k >= 6) throw e; }
        }
        act.markLeaseSent(id, r.to);
        act.say(`Signed by you and sent to ${r.to.join(', ')} to sign, with a copy to you.`);
      } else if (how === 'email') act.say(`Signed by you. On your live account, ${emails.map((p) => p.name.split(' ')[0]).join(' and ')} get${emails.length > 1 ? '' : 's'} a secure link to sign.`);
      else if (how === 'person') act.say('Signed by you. Open the lease (Leases, or the tenant\'s page) for each tenant to sign on this device.');
      else act.say(`${form.code} saved. Print it, sign it with the tenant, then mark it signed.`);
    } catch (e) { act.say(`The lease was saved, but not sent: ${(e as Error).message}`); } finally { setBusy(false); }
  };

  const util = (k: 'electricity' | 'heat' | 'water') => <div key={k}><span className="small">{k[0].toUpperCase() + k.slice(1)}</span><Seg label={k} value={d[k]} onChange={(v) => set(k, v)} options={[{ id: 'landlord', label: 'You' }, { id: 'tenant', label: 'Tenant' }]} /></div>;
  return (
    <Drawer title={`${form.code} · ${on || bc ? form.title : 'Residential lease'}`} onClose={onClose} wide>
      <p className="soft" style={{ marginTop: 0 }}>{on ? "Ontario's Standard Form of Lease, filled in from your records." : bc ? "British Columbia's Residential Tenancy Agreement, filled in from your records." : `Keyholder's lease for ${province(prop.province).name}, filled in from your records.`} Unit {unit.label}, {prop.address} · {who}.</p>
      <ol className="lease-steps" aria-label="Steps">{STEPS.map((s, i) => (
        <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}><button type="button" onClick={() => setStep(i)} disabled={i > step && !stepOk.slice(0, i).every(Boolean)} aria-current={i === step ? 'step' : undefined}><span className="n">{i < step ? <Icon name="check" size={12} /> : i + 1}</span><span className="t">{s}</span></button></li>
      ))}</ol>

      <div className="lease-q" id="lease-details">
        {step === 0 && (
          <>
            <p className="small"><strong>Tenants:</strong> {people.map((p) => `${p.name}${p.email ? ` (${p.email})` : ' (no email)'}`).join(', ')}</p>
            <p className="small"><strong>Starts:</strong> {fmtDate(lease.start)} <span className="soft">(change it on the tenant's page)</span></p>
            <Field label="Type of tenancy"><Seg label="Type of tenancy" value={d.termType} onChange={(v) => set('termType', v)} options={[{ id: 'monthly', label: 'Month-to-month' }, { id: 'fixed', label: 'Fixed term' }]} /></Field>
            {d.termType === 'fixed' && <Field label="Fixed term ends on" htmlFor="fw-term-end" hint="After that, the tenancy carries on month to month unless it is ended under the law."><input id="fw-term-end" type="date" className="input" min={lease.start} value={d.termEnd} onChange={(e) => set('termEnd', e.target.value)} /></Field>}
          </>
        )}
        {step === 1 && (
          <>
            <p className="small">Rent <strong>{fmt(lease.rent)}</strong> due on day {lease.dueDay}; {bc ? 'security deposit' : on ? 'rent deposit (last month\'s rent)' : 'deposit'} <strong>{lease.lmrDeposit ? fmt(lease.lmrDeposit) : 'none'}</strong>. <span className="soft">From the tenancy; change them on the tenant's page.</span></p>
            <div className="grid2">
              <Field label="Parking (spaces and where)" htmlFor="fw-park"><input id="fw-park" className="input" value={d.parkingDesc} onChange={(e) => set('parkingDesc', e.target.value)} placeholder="e.g. 1 outdoor space, driveway" /></Field>
              {!bc && <Field label="Parking rent a month (if extra)" htmlFor="fw-park-rent"><input id="fw-park-rent" className="input" inputMode="decimal" value={d.parkingRent} onChange={(e) => set('parkingRent', e.target.value.replace(/[^\d.]/g, ''))} placeholder="0.00" /></Field>}
            </div>
            <div className="grid2">
              {!bc && <Field label="Key deposit (refundable, optional)" htmlFor="fw-key"><input id="fw-key" className="input" inputMode="decimal" value={d.keyDeposit} onChange={(e) => set('keyDeposit', e.target.value.replace(/[^\d.]/g, ''))} placeholder="0.00" /></Field>}
              {bc && <Field label="Pet damage deposit (optional)" htmlFor="fw-pet"><input id="fw-pet" className="input" inputMode="decimal" value={d.petDeposit} onChange={(e) => set('petDeposit', e.target.value.replace(/[^\d.]/g, ''))} placeholder="0.00" /></Field>}
              {on && <Field label="Fee for a returned cheque (optional)" htmlFor="fw-nsf"><input id="fw-nsf" className="input" inputMode="decimal" value={d.nsf} onChange={(e) => set('nsf', e.target.value.replace(/[^\d.]/g, ''))} placeholder="20.00" /></Field>}
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <Field label="Who pays the utilities"><div className="lease-util">{util('electricity')}{util('heat')}{util('water')}</div></Field>
            <Field label="Included in the rent">
              <div className="lease-util">{([['gas', 'Gas'], ['ac', 'Air conditioning'], ['storage', 'Extra storage'], ['laundry', 'Laundry'], ['guestParking', 'Guest parking']] as const).filter(([k]) => !bc || k !== 'ac').map(([k, label]) => (
                <div key={k}><span className="small">{label}</span><Seg label={label} value={d[k]} onChange={(v) => set(k, v)} options={on && (k === 'laundry' || k === 'guestParking') ? [{ id: 'no', label: 'No' }, { id: 'free', label: 'Free' }, { id: 'pay', label: 'Pay per use' }] : [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes' }]} /></div>
              ))}</div>
            </Field>
            <Field label="Anything else about utilities or services (optional)" htmlFor="fw-util"><input id="fw-util" className="input" value={d.utilNote} onChange={(e) => set('utilNote', e.target.value)} placeholder="e.g. Tenant pays hydro directly to Hydro One" /></Field>
          </>
        )}
        {step === 3 && (
          <>
            <div className="grid2">
              <Field label="Tenant insurance"><Seg label="Tenant insurance" value={d.insurance} onChange={(v) => set('insurance', v)} options={[{ id: 'required', label: 'Required' }, { id: 'none', label: 'Not required' }]} /></Field>
              <Field label="Smoking rules"><Seg label="Smoking rules" value={d.smoking} onChange={(v) => set('smoking', v)} options={[{ id: 'none', label: 'None extra' }, { id: 'rules', label: 'Add rules' }]} /></Field>
            </div>
            {d.smoking === 'rules' && <Field label="Smoking rules" htmlFor="fw-smoke"><input id="fw-smoke" className="input" value={d.smokingRules} onChange={(e) => set('smokingRules', e.target.value)} placeholder="e.g. No smoking anywhere in the unit or on the balcony" /></Field>}
            <div className="grid2">
              <Field label="Notices and documents by email"><Seg label="Notices by email" value={d.emailNotices} onChange={(v) => set('emailNotices', v)} options={[{ id: 'yes', label: 'Both agree' }, { id: 'no', label: 'No' }]} /></Field>
              {on && <Field label="Condominium unit?"><Seg label="Condominium" value={d.condo} onChange={(v) => set('condo', v)} options={[{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes' }]} /></Field>}
            </div>
            <Field label="Your address for notices and documents" htmlFor="fw-mail" hint="Where the tenant gives you notices. Saved for next time."><input id="fw-mail" className="input" value={d.mailing} onChange={(e) => set('mailing', e.target.value)} placeholder="12 King St E, Belleville, ON K8N 1A1" /></Field>
            {kh && <Field label="Additional terms (optional)" htmlFor="fw-extra" hint="They cannot take away a right the law gives the tenant."><textarea id="fw-extra" className="input" value={d.extra} onChange={(e) => set('extra', e.target.value)} placeholder="e.g. No barbecues on the balcony." /></Field>}
          </>
        )}
        {step === 4 && (
          <>
            {problems.length || cautions.length ? <ul className="checks">{problems.map((p) => <li key={p} className="bad"><Icon name="alert" size={18} />{p}</li>)}{cautions.map((p) => <li key={p} className="warn"><Icon name="alert" size={18} />{p}</li>)}</ul> : null}
            {live ? (
              <>
                <PdfFrame key={dKey} id="lease-preview" title={name.replace(/\.pdf$/, '')} load={() => officialPdf(fid, values, name)} onShown={() => setRead(true)} />
                <button className="btn ghost small" id="fw-test-email" style={{ marginTop: 8 }} disabled={busy} title="Emails this PDF to you only. Nothing is saved or sent to the tenant." onClick={async () => {
                  setBusy(true);
                  try { const r = await testEmailForm(fid, values, name); act.say(`Test copy sent to ${r.to} only. Nothing went to the tenant.`); } catch (e) { act.say((e as Error).message); } finally { setBusy(false); }
                }}><Icon name="mail" size={14} />Email me a test copy</button>
              </>
            ) : <p className="callout small">On your live account, the {form.code} opens here, filled in, to read before you sign.</p>}
          </>
        )}
        {step === 5 && (
          <>
            <Field label="How the tenants sign">
              <Seg label="How the tenants sign" value={how} onChange={setHow} options={[...(emails.length ? [{ id: 'email' as const, label: 'Online (email a link)' }] : []), { id: 'person' as const, label: 'On this device' }, { id: 'paper' as const, label: 'On paper' }]} />
            </Field>
            <p className="small soft" id="fw-lease-send">{how === 'email'
              ? `Each tenant gets their own secure link to read and sign: ${emails.map((p) => p.email).join(', ')}. You get a copy of every email, and everyone gets the signed lease.`
              : how === 'person' ? 'You sign now; each tenant then signs on this phone or computer (open the lease from Leases or their page).'
              : 'Keyholder saves the lease. Print it, both sign it, then mark it signed.'}</p>
            {how !== 'paper' && <><h3 className="in-h">Your signature</h3><SignaturePad name={state.profile.name} onChange={setSig} id="ll-sig" /></>}
            <p className="small soft" style={{ marginTop: 12 }}><Icon name="info" size={14} /> A legal document. By signing, you agree to sign it electronically, and to give each tenant a copy.</p>
            {how === 'paper' || sig
              ? <SlideToConfirm label={how === 'email' ? 'Slide to sign and send' : how === 'person' ? 'Slide to sign' : 'Slide to save'} onConfirm={() => void finish()} />
              : <p className="small urgent">Sign above to continue.</p>}
          </>
        )}
      </div>
      {step < 5 && (
        <div className="btn-row lease-nav">
          {step > 0 && <button className="btn ghost" onClick={() => setStep(step - 1)}><Icon name="back" size={14} />Back</button>}
          <button className="btn primary" id="lease-next" disabled={!stepOk[step]} onClick={() => setStep(step + 1)}>{step === 4 ? 'Next: sign' : 'Next'}<Icon name="next" size={14} /></button>
          {step === 4 && live && !read && !problems.length && <span className="small soft" id="fw-preview-first">Read the lease above first.</span>}
        </div>
      )}
    </Drawer>
  );
}

/** The unit's lease: where it is at, who signed, the PDF (read, download), and what to do next. */
export function LeaseView({ lease, onClose }: { lease: Lease; onClose: () => void }) {
  const { state, act, today } = useStore();
  const n = leaseDocOf(state, lease.id);
  const tenant = state.tenants.find((t) => t.id === lease.tenantId);
  const unit = state.units.find((u) => u.id === lease.unitId);
  const prop = propertyOf(state, lease);
  const live = serverMode();
  const [prep, setPrep] = useState(false);
  const [signing, setSigning] = useState<number | null>(null);
  const [sig, setSig] = useState<Sig | null>(null);
  const [busy, setBusy] = useState(false);
  const st = leaseStatus(n);
  if (prep) return <LeaseWizard lease={lease} onClose={() => { setPrep(false); onClose(); }} />;
  const who = tenant?.names.join(' & ') ?? '';
  const ready = !!n && (!!n.official || !!n.signing) && hasLeasePdf(n.formId);
  const signIn = async (i: number) => {
    if (!n || !sig) return;
    setBusy(true);
    try {
      const fileId = await saveDataUrl(sig.dataUrl, `Signature - ${n.signing!.tenants[i].name}`, 'signature');
      const done = act.signLeaseInPerson(n.id, i, { name: n.signing!.tenants[i].name, how: sig.how, at: new Date().toISOString(), fileId });
      setSigning(null); setSig(null);
      if (done && live) { await sync.flush(); const r = await completeLease(n.id); act.say(`Everyone has signed. The signed lease went to ${r.to.join(', ')}.`); }
    } catch (e) { act.say((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Drawer title={`Lease · Unit ${unit?.label ?? ''}, ${prop?.nickname ?? ''}`} onClose={onClose} wide>
      <div className="spread"><div><strong>{who}</strong><div className="small soft">From {fmtDate(lease.start)}{lease.end ? ` to ${fmtDate(lease.end)}` : ', month to month'} · {fmt(lease.rent)} a month</div></div><span className={`status ${st.tone}`} id="lease-status">{st.label}</span></div>
      {!ready ? (
        <div className="sheet" style={{ marginTop: 16 }}>
          <p style={{ marginTop: 0 }}>{n ? 'This lease was only recorded, not prepared on a lease form.' : 'No lease prepared yet.'} Prepare it step by step, read it here, sign it and send it to sign.</p>
          {formById(leaseFormFor(prop?.province ?? 'ON'))?.id === 'qc-lease'
            ? <p className="small soft">Quebec leases use the Tribunal administratif du logement's mandatory form. Record its details from the tenant's page (Forms and notices).</p>
            : <button className="btn primary" id="lease-prepare" onClick={() => setPrep(true)}><Icon name="paper" size={16} />Prepare lease</button>}
        </div>
      ) : (
        <>
          {n!.signing && (
            <ul className="rows lease-signers" id="lease-signers">
              <li className="row"><span><span className="title">{n!.signing.landlord?.name ?? state.profile.name} (you)</span><span className="sub" style={{ display: 'block' }}>{n!.signing.landlord ? `Signed ${fmtDate(n!.signing.landlord.at.slice(0, 10))}` : 'Not signed'}</span></span><span>{n!.signing.landlord ? <Icon name="check" size={18} /> : null}</span></li>
              {n!.signing.tenants.map((t, i) => (
                <li key={i} className="row"><span><span className="title">{t.name}</span><span className="sub" style={{ display: 'block' }}>{t.signed ? `Signed ${fmtDate(t.signed.at.slice(0, 10))}${t.signed.how === 'type' ? ' (typed)' : t.signed.how === 'draw' ? ' (drawn)' : ' (picture)'}` : t.email ? `Link sent to ${t.email}` : 'No email: signs on this device'}</span></span>
                  <span className="row-act">{t.signed ? <Icon name="check" size={18} /> : n!.status !== 'signed' && <button className="btn small" id={`lease-sign-${i}`} onClick={() => { setSigning(i); setSig(null); }}>Sign here now</button>}</span></li>
              ))}
            </ul>
          )}
          {signing !== null && n!.signing && (
            <div className="sheet" id="in-person-sign" style={{ marginTop: 12 }}>
              <p style={{ marginTop: 0 }}><strong>{n!.signing.tenants[signing].name}</strong>: read the lease below, then sign.</p>
              <SignaturePad name={n!.signing.tenants[signing].name} onChange={setSig} id="tt-sig" />
              <p className="tiny soft">By signing, {n!.signing.tenants[signing].name.split(' ')[0]} agrees to sign this lease electronically.</p>
              <div className="btn-row"><button className="btn ghost" onClick={() => setSigning(null)}>Cancel</button><button className="btn primary" id="in-person-done" disabled={!sig || busy} onClick={() => void signIn(signing)}>{busy ? 'Saving…' : 'Sign'}</button></div>
            </div>
          )}
          {live
            ? <div style={{ marginTop: 12 }}><PdfFrame key={`${n!.id}-${JSON.stringify(n!.signing ?? {})}-${n!.status}`} id="lease-pdf" title={pdfName(n!, who).replace(/\.pdf$/, '')} load={async () => { const r = await fetch(leasePdfUrl(n!.id), { credentials: 'same-origin' }); if (!r.ok) throw new Error('The lease could not be opened right now.'); return r.blob(); }} /></div>
            : <p className="callout small" style={{ marginTop: 12 }}>On your live account, the lease opens here with every signature, ready to download.</p>}
          <div className="btn-row" style={{ marginTop: 12 }}>
            {n!.status === 'sent' && !n!.signing && <button className="btn small primary" id={`lease-signed-${n!.id}`} onClick={() => act.markLeaseSigned(n!.id, today)}><Icon name="check" size={14} />Mark signed on paper</button>}
            {n!.status === 'sent' && n!.signing?.landlord && live && n!.signing.tenants.some((t) => !t.signed && t.email) && (
              <button className="btn small" id="lease-resend" disabled={busy} onClick={async () => { setBusy(true); try { const r = await sendLease(n!.id); act.markLeaseSent(n!.id, r.to); act.say(`New signing links sent to ${r.to.join(', ')}.`); } catch (e) { act.say((e as Error).message); } finally { setBusy(false); } }}><Icon name="mail" size={14} />Send the links again</button>
            )}
            <button className="btn small ghost" onClick={() => setPrep(true)}><Icon name="edit" size={14} />Prepare a new lease</button>
          </div>
        </>
      )}
    </Drawer>
  );
}
