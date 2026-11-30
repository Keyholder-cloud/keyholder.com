import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../data/api';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';
import { MoneyInput } from '../components/ui';
import { blankDocs, DocsFields, docsMissing, docsOk, docsPayload, type Docs } from './Apply';

// A co-applicant's own page (keyholder.cloud/co/<token>), from the email sent when someone listed them on an
// application: they send their own ID, credit score and report, and pay stubs. No account; the link is theirs alone.

export const coToken = () => (typeof window !== 'undefined' && /^\/co\/[A-Za-z0-9_-]+\/?$/.test(window.location.pathname) ? window.location.pathname.slice(4).replace(/\/$/, '') : null);

type View = { landlord: string; place: string; rent: string; main: string; person: { name: string; employer: string; jobTitle: string; monthlyIncome: number }; done: boolean; at: string };

export function CoApplyPage({ token }: { token: string }) {
  const [v, setV] = useState<View | null>(null);
  const [missing, setMissing] = useState('');
  const [job, setJob] = useState({ employer: '', jobTitle: '', monthlyIncome: undefined as number | undefined });
  const [docs, setDocsRaw] = useState<Docs>(blankDocs);
  const [consent, setConsent] = useState({ refs: false, credit: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);
  const setDocs = (fn: (d: Docs) => Docs) => { setDocsRaw(fn); setErr(''); };
  useEffect(() => {
    api<View>('GET', `/api/co/${encodeURIComponent(token)}`).then((x) => {
      setV(x); setJob({ employer: x.person.employer, jobTitle: x.person.jobTitle, monthlyIncome: x.person.monthlyIncome || undefined });
    }, (e) => setMissing((e as Error).message));
  }, [token]);
  useEffect(() => { document.title = v ? `Your documents · ${v.place}` : 'Rental application'; }, [v]);
  const ok = docsOk(docs, true) && consent.refs && consent.credit;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!ok || busy) return;
    setBusy(true); setErr('');
    try {
      await api('POST', `/api/co/${encodeURIComponent(token)}`, {
        employer: job.employer.trim(), jobTitle: job.jobTitle.trim() || undefined, monthlyIncome: job.monthlyIncome ?? 0,
        ...docsPayload(docs), consentReferences: true, creditConsent: true,
      });
      setSent(true); window.scrollTo(0, 0);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const top = <div className="acct-top"><span aria-label="Keyholder"><Brand size={26} /></span></div>;
  if (missing) return <div className="acct-page apply-page">{top}<div className="acct-card"><h1>Your documents</h1><p className="callout warn" role="alert">{missing}</p></div></div>;
  if (!v) return <div className="acct-page apply-page">{top}<div className="acct-card"><p className="soft">Loading…</p></div></div>;
  if (sent || v.done) return (
    <div className="acct-page apply-page">{top}<div className="acct-card" id="co-sent">
      <h1><Icon name="check" size={24} /> Documents sent</h1>
      <p>{v.landlord} has your documents for {v.place}. {v.landlord} will contact {v.main.split(' ')[0]} about the application.</p>
      <p className="soft small">Your documents go only to {v.landlord}. They are deleted if the application is declined.</p>
    </div></div>
  );
  const first = v.person.name.split(' ')[0];
  return (
    <div className="acct-page apply-page">
      {top}
      <form className="acct-card apply-card" onSubmit={submit}>
        <h1>Hi {first}, send your documents</h1>
        <p className="apply-facts"><span><Icon name="pin" size={15} />{v.place}</span>{v.rent && <span><Icon name="cash" size={15} />{v.rent}</span>}</p>
        <p className="small soft" id="co-intro">{v.main} applied for this rental with {v.landlord} and listed you as someone on the lease. Send your own documents here to finish the application. It takes about 5 minutes.</p>

        <h2 className="apply-h"><Icon name="users" size={18} />Your work</h2>
        <div className="grid2">
          <label className="field"><span>Employer</span><input className="input" id="co-w" value={job.employer} onChange={(e) => setJob({ ...job, employer: e.target.value })} /></label>
          <label className="field"><span>Job title</span><input className="input" value={job.jobTitle} onChange={(e) => setJob({ ...job, jobTitle: e.target.value })} /></label>
          <label className="field"><span>Monthly income before tax</span><MoneyInput id="co-i" value={job.monthlyIncome} onChange={(c) => setJob({ ...job, monthlyIncome: c })} /></label>
        </div>

        <DocsFields d={docs} set={setDocs} p="co" needReport />

        <h2 className="apply-h"><Icon name="shield" size={18} />Consent</h2>
        <label className="check"><input type="checkbox" id="co-consent" checked={consent.refs} onChange={(e) => setConsent({ ...consent, refs: e.target.checked })} />I agree {v.landlord} may contact my references and employer.</label>
        <label className="check"><input type="checkbox" id="co-credit" checked={consent.credit} onChange={(e) => setConsent({ ...consent, credit: e.target.checked })} />I agree to a soft credit check. A soft check does not affect my credit score. My SIN is never required.</label>
        <p className="tiny soft">Sent only to {v.landlord}, through Keyholder. Your documents are not shown to {v.main.split(' ')[0]}. Declined applications are deleted after 90 days.</p>
        {err && <p className="small acct-error" role="alert">{err}</p>}
        {!docsOk(docs, true) && <p className="small soft" id="co-missing">Still needed: {docsMissing(docs, true).join(', ')}.</p>}
        <button className="btn primary acct-login-btn" id="co-send" disabled={!ok || busy}>{busy ? 'Sending…' : 'Send my documents'}</button>
      </form>
    </div>
  );
}
