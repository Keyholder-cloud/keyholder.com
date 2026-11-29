import { useState } from 'react';
import { api } from '../data/api';
import { fmtDate } from '../lib/dates';
import { Icon } from '../components/Icon';
import { SignaturePad, type Sig } from '../components/SignaturePad';
import { PdfFrame } from '../components/Lease';

// A tenant reads their lease (the PDF, with the landlord's signature) and signs it: type, draw or upload. When
// everyone has signed, everyone gets the signed lease by email.

export interface LeaseView {
  code: string; title: string; start: string; end: string; rent: string; complete: boolean; landlordSigned: boolean;
  signers: { name: string; signed: boolean; at: string }[]; me: number; mine: { signed: boolean; at: string } | null;
}

export function LeaseSignPage({ token, person, landlord, place, lease, reload }: { token: string; person: string; landlord: string; place: string; lease: LeaseView; reload: () => void }) {
  const [sig, setSig] = useState<Sig | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const signed = !!lease.mine?.signed;
  const sign = async () => {
    if (!sig || !agree) return;
    setBusy(true); setErr('');
    try {
      await api('POST', `/api/t/${encodeURIComponent(token)}/sign`, { how: sig.how, mime: sig.dataUrl.startsWith('data:image/png') ? 'image/png' : 'image/jpeg', data: sig.dataUrl.split(',')[1], agree: true });
      reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="acct-card apply-card" id="tl-lease">
      <h1>Your lease</h1>
      <p className="apply-facts"><span><Icon name="pin" size={15} />{place}</span><span><Icon name="cash" size={15} />{lease.rent}</span><span><Icon name="calendar" size={15} />From {fmtDate(lease.start)}{lease.end ? ` to ${fmtDate(lease.end)}` : ', month to month'}</span></p>
      <p className="small soft">{lease.code} · {lease.title}. Prepared and signed by {landlord}.</p>
      <PdfFrame id="tl-lease-pdf" title={`${lease.code} - lease`} load={async () => { const r = await fetch(`/api/t/${encodeURIComponent(token)}/pdf`); if (!r.ok) throw new Error('The lease could not be opened right now. Try again in a moment.'); return r.blob(); }} />
      <ul className="rows lease-signers" style={{ marginTop: 12 }}>
        <li className="row"><span><span className="title">{landlord} (landlord)</span><span className="sub" style={{ display: 'block' }}>{lease.landlordSigned ? 'Signed' : 'Not signed yet'}</span></span><span>{lease.landlordSigned && <Icon name="check" size={18} />}</span></li>
        {lease.signers.map((s, i) => <li key={i} className="row"><span><span className="title">{s.name}{i === lease.me ? ' (you)' : ''}</span><span className="sub" style={{ display: 'block' }}>{s.signed ? `Signed ${fmtDate(s.at.slice(0, 10))}` : 'Not signed yet'}</span></span><span>{s.signed && <Icon name="check" size={18} />}</span></li>)}
      </ul>
      {lease.complete ? <p className="callout" id="tl-lease-done" role="status"><Icon name="check" size={16} /> Everyone has signed. Your signed copy was emailed to you; you can also download it above.</p>
        : signed ? <p className="callout" id="tl-lease-signed" role="status"><Icon name="check" size={16} /> You signed on {fmtDate(lease.mine!.at.slice(0, 10))}. When everyone has signed, you'll get the signed lease by email.</p>
        : (
          <div id="tl-sign">
            <h2 className="apply-h"><Icon name="edit" size={18} />Sign the lease</h2>
            <SignaturePad name={person} onChange={setSig} id="tl-sig" />
            <label className="check-row" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 12 }}>
              <input type="checkbox" id="tl-agree" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 18, height: 18, marginTop: 2 }} />
              <span className="small">I have read this lease and I agree to sign it electronically. My signature has the same effect as signing on paper.</span>
            </label>
            {err && <p className="small acct-error" role="alert">{err}</p>}
            <button className="btn primary acct-login-btn" id="tl-sign-btn" disabled={!sig || !agree || busy} onClick={() => void sign()}>{busy ? 'Signing…' : 'Sign the lease'}</button>
          </div>
        )}
      <p className="tiny soft" style={{ marginTop: 16 }}>This link is only for you ({person}). Sent by Keyholder for {landlord}.</p>
    </div>
  );
}
