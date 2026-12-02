import { useMemo, useState } from 'react';
import { useStore } from '../data/store';
import type { Bill, Lease } from '../data/types';
import { toLine, tenantEmails } from '../lib/people';
import { balanceDraft, owedLines } from '../lib/templates';
import { billData, billTotal } from '../lib/billData';
import { billPdf } from '../lib/billPdf';
import { addDays, fmtDate, fmtPeriod } from '../lib/dates';
import { fmt } from '../lib/money';
import { Drawer, Field, MoneyInput } from './ui';
import { Icon } from './Icon';
import { FloatMenu, type MenuItem } from './FloatMenu';
import { VisitNoticeDrawer } from './VisitNotice';

// Notify a tenant: a visit (24 hours' written notice), the balance still owing after a partial payment, or any
// other message. Everyone on the lease gets it by email, with a copy to the landlord.

export type NotifyKind = 'visit' | 'balance' | 'other';
const CHOICES: { id: NotifyKind; label: string; sub: string; icon: string }[] = [
  { id: 'visit', label: 'A visit', sub: 'Written notice before you enter (repairs, showings, inspections)', icon: 'calendar' },
  { id: 'balance', label: 'Outstanding balance', sub: 'A bill they can pay from: rent still owing, a share of a utility bill, other charges', icon: 'cash' },
  { id: 'other', label: 'Other message', sub: 'Anything else: water shut-off, garbage day, a reminder…', icon: 'mail' },
];

/** The amount still owing on a lease (rent already due, not paid in full). */
export function useOwing(lease: Lease | undefined) {
  const { state, today } = useStore();
  return useMemo(() => (lease ? balanceDraft(state, lease, today).total : 0), [state, today, lease]);
}

/** "Notify tenant ▾": the three kinds of notice. */
export function NotifyButton({ lease, className = 'btn' }: { lease: Lease; className?: string }) {
  const [kind, setKind] = useState<NotifyKind | null>(null);
  return (
    <>
      <FloatMenu id="notify-menu" label="Notify tenant" triggerClass={className} trigger={<><Icon name="send" size={16} />Notify tenant<span aria-hidden className="notify-caret">▾</span></>}
        items={CHOICES.map((c) => ({ label: c.label, icon: c.icon, onClick: () => setKind(c.id) }))} />
      {kind && <NotifyDrawer lease={lease} kind={kind} onClose={() => setKind(null)} />}
    </>
  );
}

/** For ⋯ menus beside each tenant: one item that opens the choice. */
export function useNotifyItem(lease: Lease | undefined): [MenuItem[], React.ReactNode] {
  const [open, setOpen] = useState(false);
  if (!lease) return [[], null];
  return [[{ label: 'Notify tenant', icon: 'send', onClick: () => setOpen(true) }], open ? <NotifyDrawer lease={lease} onClose={() => setOpen(false)} /> : null];
}

/** Choose what to send (when no kind is given), then write and send it. */
export function NotifyDrawer({ lease, kind: given, onClose }: { lease: Lease; kind?: NotifyKind; onClose: () => void }) {
  const [kind, setKind] = useState<NotifyKind | undefined>(given);
  if (kind === 'visit') return <VisitNoticeDrawer unitId={lease.unitId} onClose={onClose} />;
  if (kind === 'balance' || kind === 'other') return <MessageDrawer lease={lease} kind={kind} onClose={onClose} />;
  return (
    <Drawer title="Notify tenant" onClose={onClose}>
      <p className="soft" style={{ marginTop: 0 }}>What do you want to tell them?</p>
      <div className="choices" id="notify-choices">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" className="choice" onClick={() => setKind(c.id)}>
            <span><strong><Icon name={c.icon} size={16} /> {c.label}</strong><span className="small soft" style={{ display: 'block' }}>{c.sub}</span></span>
          </button>
        ))}
      </div>
    </Drawer>
  );
}

function MessageDrawer({ lease, kind, onClose }: { lease: Lease; kind: 'balance' | 'other'; onClose: () => void }) {
  const { state, act, today } = useStore();
  const tenant = state.tenants.find((t) => t.id === lease.tenantId);
  const emails = tenant ? tenantEmails(tenant) : [];
  const paper = !!tenant && !tenant.emailConsent && tenant.noticeMethod !== 'email';
  const bill = useBillEditor(lease, kind === 'balance');
  const [subject, setSubject] = useState(kind === 'balance' ? '' : '');
  const [body, setBody] = useState(kind === 'balance' ? '' : (tenant ? `Hi ${tenant.names.map((n) => n.split(' ')[0]).join(' and ')},\n\n\n\n${state.profile.name || ''}` : ''));
  // The bill's words follow the bill until the landlord edits them.
  const [touched, setTouched] = useState(false);
  const auto = kind === 'balance' ? billMessage(state, lease, bill.value) : null;
  const subj = kind === 'balance' && !touched ? auto!.subject : subject;
  const text = kind === 'balance' && !touched ? auto!.body : body;
  const edit = (k: 'subject' | 'body', v: string) => { if (kind === 'balance' && !touched) { setSubject(auto!.subject); setBody(auto!.body); setTouched(true); } if (k === 'subject') setSubject(v); else setBody(v); };
  const nothing = kind === 'balance' && billTotal(bill.value) <= 0;
  const ok = !!emails.length && !paper && subj.trim().length > 1 && text.trim().length > 5 && !nothing && (kind !== 'balance' || bill.valid);
  const send = () => { act.sendTenantMessage(lease, kind === 'balance' ? 'balance' : 'note', subj.trim(), text.trim(), kind === 'balance' ? bill.value : undefined); onClose(); };
  const preview = async () => {
    const w = window.open('', '_blank');
    const data = billData(state, { id: 'preview', kind: 'balance', tenantId: lease.tenantId, leaseId: lease.id, subject: subj, body: text, status: 'draft', edited: true, createdAt: today, bill: bill.value }, today);
    if (!data) { w?.close(); return; }
    const url = URL.createObjectURL(new Blob([(await billPdf(data)) as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
    if (w) w.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <Drawer title={kind === 'balance' ? 'Outstanding balance' : 'Message to your tenant'} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button>{kind === 'balance' && <button className="btn" id="bill-preview" disabled={nothing} onClick={() => void preview()}><Icon name="paper" size={16} />Preview bill</button>}<button className="btn primary" id="notify-send" disabled={!ok} onClick={send}><Icon name="send" size={16} />Send</button></>}>
      <p className="small soft to-line" id="notify-to" style={{ marginTop: 0 }}>To: {toLine(tenant)} · a copy to you</p>
      {!emails.length && <p className="callout warn">No email on file for this tenant. Add it on their page, or give them a paper copy.</p>}
      {paper && <p className="callout warn" id="notify-paper">{tenant!.names[0].split(' ')[0]} has not agreed to receive notices by email, so Keyholder won't email it. Print the bill (Preview bill) and hand it to them.</p>}
      {kind === 'balance' && <BillEditor ed={bill} />}
      <Field label="Subject" htmlFor="notify-subject"><input id="notify-subject" className="input" value={subj} onChange={(e) => edit('subject', e.target.value)} maxLength={140} placeholder="e.g. Water shut-off on Friday" /></Field>
      <Field label="Message" htmlFor="notify-body"><textarea id="notify-body" className="input" rows={kind === 'balance' ? 9 : 12} value={text} onChange={(e) => edit('body', e.target.value)} maxLength={5000} /></Field>
      <p className="tiny soft">{kind === 'balance' ? 'The bill goes with the email as a PDF. ' : ''}You can change any of the words before sending. It is saved under the tenant's messages.</p>
    </Drawer>
  );
}

// ---------------- The bill: rent still owing (filled in), other charges, pay-by date and how to pay ----------------

type Charge = { label: string; amount: number | undefined };
const SUGGEST = ['Hydro (your share)', 'Water (your share)', 'Gas (your share)', 'NSF charge (returned payment)'];

function useBillEditor(lease: Lease, on: boolean) {
  const { state, today } = useStore();
  const rent = useMemo(() => (on ? owedLines(state, lease, today).map((l) => ({ label: `Rent for ${fmtPeriod(l.period)} (received ${fmt(l.paid)} of ${fmt(l.charge)})`, amount: l.charge - l.paid })) : []), [on, state, lease, today]);
  const [dropped, setDropped] = useState<number[]>([]);
  const [extra, setExtra] = useState<Charge[]>([]);
  const [payBy, setPayBy] = useState(addDays(today, 7));
  const how = lease.paymentMethod === 'etransfer' ? `Interac e-Transfer to ${state.profile.account?.email || state.profile.email || 'my email'}.` : 'The same way you pay your rent.';
  const [howToPay, setHowToPay] = useState(how);
  const sent = state.messages.filter((m) => m.kind === 'balance' && m.bill).length;
  const lines = [...rent.filter((_, i) => !dropped.includes(i)), ...extra.filter((c) => c.label.trim() && (c.amount ?? 0) > 0).map((c) => ({ label: c.label.trim(), amount: c.amount! }))];
  const value: Bill = { number: `${today.replace(/-/g, '').slice(2)}-${sent + 1}`, lines, payBy, howToPay: howToPay.trim() };
  const valid = lines.length > 0 && !!payBy && payBy >= today && howToPay.trim().length > 3 && extra.every((c) => (!c.label.trim() && !c.amount) || (c.label.trim() && (c.amount ?? 0) > 0));
  return { rent, dropped, setDropped, extra, setExtra, payBy, setPayBy, howToPay, setHowToPay, value, valid };
}

function BillEditor({ ed }: { ed: ReturnType<typeof useBillEditor> }) {
  const total = billTotal(ed.value);
  const setCharge = (i: number, c: Partial<Charge>) => ed.setExtra((x) => x.map((y, j) => (j === i ? { ...y, ...c } : y)));
  return (
    <div className="bill-ed" id="bill-editor">
      <h3 className="in-h">What is owed</h3>
      <ul className="bill-lines">
        {ed.rent.map((l, i) => !ed.dropped.includes(i) && (
          <li key={`r${i}`}><span>{l.label}</span><strong>{fmt(l.amount)}</strong><button type="button" className="btn ghost small" aria-label="Remove" onClick={() => ed.setDropped((d) => [...d, i])}><Icon name="close" size={14} /></button></li>
        ))}
        {ed.extra.map((c, i) => (
          <li key={`x${i}`} className="bill-extra">
            <input className="input" aria-label="What the charge is for" placeholder="e.g. Hydro for November (your share)" value={c.label} onChange={(e) => setCharge(i, { label: e.target.value })} />
            <MoneyInput id={`bill-amt-${i}`} value={c.amount} onChange={(v) => setCharge(i, { amount: v })} placeholder="0.00" />
            <button type="button" className="btn ghost small" aria-label="Remove" onClick={() => ed.setExtra((x) => x.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
          </li>
        ))}
      </ul>
      {!ed.rent.length && !ed.extra.length && <p className="small soft" id="notify-nothing">No rent is owing right now. Add a charge to bill (a share of a utility bill, for example).</p>}
      <div className="btn-row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className="btn small" id="bill-add" onClick={() => ed.setExtra((x) => [...x, { label: '', amount: undefined }])}><Icon name="plus" size={14} />Add a charge</button>
        {SUGGEST.map((sg) => <button key={sg} type="button" className="chip" onClick={() => ed.setExtra((x) => [...x, { label: sg, amount: sg.startsWith('NSF') ? 2000 : undefined }])}>{sg}</button>)}
      </div>
      <p className="bill-total" id="notify-owing"><span>Total due</span><strong>{fmt(total)}</strong></p>
      <div className="grid2">
        <Field label="Please pay by" htmlFor="bill-payby"><input id="bill-payby" type="date" className="input" value={ed.payBy} onChange={(e) => ed.setPayBy(e.target.value)} /></Field>
        <Field label="How to pay" htmlFor="bill-how"><input id="bill-how" className="input" value={ed.howToPay} onChange={(e) => ed.setHowToPay(e.target.value)} maxLength={300} /></Field>
      </div>
    </div>
  );
}

/** The email that goes with the bill. */
function billMessage(state: ReturnType<typeof useStore>['state'], lease: Lease, b: Bill) {
  const tenant = state.tenants.find((t) => t.id === lease.tenantId);
  const first = tenant ? tenant.names.map((n) => n.split(' ')[0]).join(' and ') : 'there';
  const total = fmt(billTotal(b));
  return {
    subject: `Bill ${b.number}: ${total} due ${fmtDate(b.payBy)}`,
    body: [`Hi ${first},`, '', `Here is your bill for ${total}, due by ${fmtDate(b.payBy)}. It is attached as a PDF.`, '',
      ...b.lines.map((l) => `- ${l.label}: ${fmt(l.amount)}`), '', `How to pay: ${b.howToPay}`, '',
      'If you have already paid, thank you, and please ignore this bill. You will get a receipt when the payment is received.', '', state.profile.name || 'Your landlord'].join('\n'),
  };
}
