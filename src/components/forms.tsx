import { DOC_ACCEPT, saveBillFile } from '../data/docs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AddressField, addressLookupOn, type PickedAddress } from './AddressField';
import type {
  CCAClass, Expense, ExpenseCategory, IncomeKind, Lease, Mortgage, MortgageFrequency, PayMethod, Payment, Person, Property, PropertyType, Tenant, Unit, Valuation,
} from '../data/types';
import { uid, useStore } from '../data/store';
import { propertyLevel } from '../lib/levels';
import { addMonths, fmtDate, fmtPeriod, periodOf, periodRange } from '../lib/dates';
import { activeLeases, byRoom, defaultPeriod, hasSpace, leaseBalance, leaseLedger, mortgagePayment, openRooms, rentalPortion } from '../lib/finance';
import { hasLastName, splitName, withPeople } from '../lib/people';
import { ApplyCreditDrawer, BillPayFields, emptyChoice, useRecordBill, type BillChoice } from './BillPay';
import { CATEGORIES, CCA_CLASSES, PROVINCES, category, province } from '../lib/jurisdiction';
import { fmt } from '../lib/money';
import { Icon } from './Icon';
import { ResendReceipt } from './More';
import { INCOME_KINDS } from '../lib/receiptData';
import { canReadReceipts, readReceiptPhoto } from '../lib/ocr';
import { Drawer, Field, MoneyInput, Seg, Term } from './ui';
import { clearToolDraft, type ToolDraft } from '../lib/toolDraft';
import { track } from '../lib/analytics';

// =====================================================================================
// Log a payment by hand (RL-2)
// =====================================================================================
export function PaymentForm({ leaseId, onClose, correct }: { leaseId?: string; onClose: () => void; correct?: Payment }) {
  const { state, act, today } = useStore();
  const leases = state.leases.filter((l) => !l.end || l.end >= addMonths(today, -3));
  const [lid, setLid] = useState(correct?.leaseId ?? leaseId ?? leases[0]?.id ?? '');
  const lease = state.leases.find((l) => l.id === lid);
  const open = useMemo(() => (lease ? leaseLedger(lease, state.payments.filter((p) => p.id !== correct?.id), today, periodOf(addMonths(today, 1))) : []), [lease, state.payments, today, correct]);
  // This month while it is unpaid (not the oldest month owing: that left this month asking again).
  const [period, setPeriod] = useState(correct?.period ?? (lease ? defaultPeriod(state, lease, today) : periodOf(today)));
  const line = open.find((l) => l.period === period);
  const [amount, setAmount] = useState<number | undefined>(correct?.amount ?? (line ? line.charge - line.paid : lease?.rent));
  const [date, setDate] = useState(correct?.date ?? today);
  const [method, setMethod] = useState<PayMethod>(correct?.method ?? lease?.paymentMethod ?? 'etransfer');
  const [note, setNote] = useState(correct?.note ?? '');
  const owing = line ? line.charge - line.paid : 0;

  const submit = () => {
    if (!lease || !amount) return;
    if (correct) act.correctPayment(correct.id, { amount, date, period, method, note });
    else act.logPayment({ leaseId: lease.id, amount, date, period, method, note: note || undefined, source: 'manual' });
    onClose();
  };

  const [more, setMore] = useState(!!correct);
  return (
    <Drawer title={correct ? 'Fix a payment' : 'Mark rent paid'} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!lease || !amount} onClick={submit}>{correct ? 'Save' : 'Mark paid'}</button></>}>
      {correct && <p className="small soft">The old entry is kept and marked as replaced.</p>}
      {!leaseId && !correct && (
        <div className="field">
          <span className="label">Who paid?</span>
          <div className="choices" role="radiogroup">
            {leases.map((l) => {
              const t = state.tenants.find((x) => x.id === l.tenantId); const u = state.units.find((x) => x.id === l.unitId);
              return <button key={l.id} role="radio" aria-checked={lid === l.id} className="choice" onClick={() => { setLid(l.id); const pd = defaultPeriod(state, l, today); setPeriod(pd); const o = leaseLedger(l, state.payments, today, periodOf(addMonths(today, 1))).find((x) => x.period === pd); setAmount((o && Math.max(0, o.charge - o.paid)) || l.rent); }}>
                <span className="t">{t?.names.join(' & ')}</span><span className="s">Unit {u?.label}</span>
              </button>;
            })}
          </div>
        </div>
      )}
      {lease && (
        <>
          <div className="grid2">
            <Field label="Amount" htmlFor="pf-amt" hint={amount && owing && amount < owing ? `${fmt(owing - amount)} will still be owed` : undefined}>
              <MoneyInput id="pf-amt" value={amount} onChange={setAmount} />
            </Field>
            <Field label="Date" htmlFor="pf-date"><input id="pf-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <Field label="Rent for" htmlFor="pf-period">
            <select id="pf-period" className="input" value={period} onChange={(e) => { setPeriod(e.target.value); const l = open.find((x) => x.period === e.target.value); if (l) setAmount(Math.max(0, l.charge - l.paid) || l.charge); }}>
              {open.slice().reverse().map((l) => <option key={l.period} value={l.period}>{fmtPeriod(l.period)} {l.paid >= l.charge ? '(paid)' : l.paid > 0 ? '(part paid)' : ''}</option>)}
            </select>
          </Field>
          {more ? (
            <>
              <Field label="Paid by"><Seg label="Method" value={method} onChange={setMethod} options={[{ id: 'etransfer', label: 'e-Transfer' }, { id: 'cheque', label: 'Cheque' }, { id: 'cash', label: 'Cash' }, { id: 'direct-deposit', label: 'Deposit' }]} /></Field>
              <Field label="Note" htmlFor="pf-note"><input id="pf-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </>
          ) : <button className="btn ghost small" onClick={() => setMore(true)}>More details</button>}
          <p className="small soft" style={{ marginTop: 16 }}>{state.profile.autoSend ? 'A receipt is sent to the tenant.' : 'A receipt will be ready for you to send.'}</p>
        </>
      )}
    </Drawer>
  );
}

/**
 * Income → Mark rent paid, one step at a time: who paid, which month (each month shows what is owed), the
 * amount and date, then done, with the receipt right there to send (or already sent, with Resend).
 */
/** With `leaseId` (Home, Rentals, a tenant's page) it opens on that tenant's month to confirm; Back shows the other months. */
/** `lmr`: straight to last month's rent (a deposit) once the tenant is picked. */
export function MarkRentPaid({ onClose, leaseId, lmr }: { onClose: () => void; leaseId?: string; lmr?: boolean }) {
  const { state, act, today } = useStore();
  const leases = state.leases.filter((l) => !l.end || l.end >= addMonths(today, -3));
  const [lid, setLid] = useState(leaseId ?? (leases.length === 1 ? leases[0].id : ''));
  const lease = state.leases.find((l) => l.id === lid);
  const months = useMemo(() => (lease ? leaseLedger(lease, state.payments, today, periodOf(addMonths(today, 1))).slice().reverse().slice(0, 12) : []), [lease, state.payments, today]);
  // From a tenant's row: straight to the month due (this month while unpaid, else the next one), ready to confirm.
  const first = lease && leaseId ? defaultPeriod(state, lease, today) : '';
  const firstLine = first ? months.find((l) => l.period === first) : undefined;
  const [period, setPeriod] = useState(first);
  const line = months.find((l) => l.period === period);
  const [amount, setAmount] = useState<number | undefined>(firstLine ? Math.max(0, firstLine.charge - firstLine.paid) || firstLine.charge : lease && leaseId ? lease.rent : undefined);
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<PayMethod>(lease?.paymentMethod ?? 'etransfer');
  const [step, setStep] = useState<'who' | 'month' | 'confirm' | 'done'>(leaseId || (lmr && leases.length === 1) ? 'confirm' : leases.length === 1 ? 'month' : 'who');
  // Log last month's rent with one tenant: straight to it.
  useEffect(() => { if (lmr && lease && (leaseId || leases.length === 1)) { setPeriod('LMR'); setAmount(lease.lmrDeposit || lease.rent); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [before, setBefore] = useState<Set<string> | null>(null);
  const tenant = lease ? state.tenants.find((t) => t.id === lease.tenantId) : undefined;
  const unit = lease ? state.units.find((u) => u.id === lease.unitId) : undefined;
  const who = tenant ? `${tenant.names.join(' & ')} · ${lease?.room ?? `Unit ${unit?.label ?? ''}`}` : '';
  // Last month's rent, paid in advance: a deposit (held, not rent for a month), with its own receipt.
  const lmrPaid = lease ? (state.income ?? []).find((i) => !i.voided && i.kind === 'deposit' && i.leaseId === lease.id) : undefined;
  const isLmr = period === 'LMR';
  const [lmrId, setLmrId] = useState('');
  // Paid more than the month's rent: the extra is a credit toward next rent, or it was for a bill.
  const [extraUse, setExtraUse] = useState<'credit' | 'bill'>('credit');
  const [billPick, setBillPick] = useState<BillChoice>(emptyChoice);
  const [billIncome, setBillIncome] = useState('');
  // The split as it was when saved (the month is paid afterwards, so the extra would read differently).
  const [split, setSplit] = useState(0);
  const [applyCredit, setApplyCredit] = useState(false);
  const recordBill = useRecordBill();
  const owedNow = line ? Math.max(0, line.charge - line.paid) : 0;
  const extra = !isLmr && line && amount ? Math.max(0, amount - owedNow) : 0;
  const creditNow = lease ? Math.max(0, -leaseBalance(lease, state.payments, today)) : 0;
  const billOk = extra <= 0 || extraUse === 'credit' || (!!billPick.pick && !!billPick.label.trim());
  const pickMonth = (p: string) => { const l = months.find((x) => x.period === p); setPeriod(p); setAmount(p === 'LMR' ? (lease?.lmrDeposit || lease?.rent) : l ? Math.max(0, l.charge - l.paid) || l.charge : lease?.rent); setMethod(lease?.paymentMethod ?? 'etransfer'); setStep('confirm'); };
  const submit = () => {
    if (!lease || !amount || !period) return;
    if (isLmr) {
      const u = state.units.find((x) => x.id === lease.unitId);
      setLmrId(act.logIncome({ kind: 'deposit', label: "Last month's rent deposit", amount, date, method, leaseId: lease.id, propertyId: u?.propertyId, source: 'manual' }));
      setStep('done'); return;
    }
    setBefore(new Set(state.payments.map((p) => p.id)));
    if (extra > 0 && extraUse === 'bill') {
      // The rent part is rent; the rest is other income for the bill, with its own receipt.
      if (amount - extra > 0) act.logPayment({ leaseId: lease.id, amount: amount - extra, date, period, method, source: 'manual' });
      setSplit(extra);
      setBillIncome(recordBill(lease, billPick, extra, date, method));
    } else act.logPayment({ leaseId: lease.id, amount, date, period, method, source: 'manual' });
    setStep('done');
  };
  // The receipt made just now for this payment.
  const receipt = step === 'done' && lease ? (isLmr ? state.receipts.find((r) => r.incomeId === lmrId && r.status !== 'superseded')
    : state.payments.filter((p) => p.leaseId === lease.id && p.period === period && !p.voided && !before?.has(p.id))
      .map((p) => state.receipts.find((r) => r.paymentId === p.id && r.status !== 'superseded')).find(Boolean)) : undefined;
  const back = step === 'month' && leases.length > 1 && !leaseId ? () => setStep('who') : step === 'confirm' ? () => setStep('month') : undefined;
  const title = step === 'who' ? 'Who paid?' : step === 'month' ? 'Which month is it for?' : step === 'confirm' ? (isLmr ? "Log last month's rent deposit" : `Mark ${fmtPeriod(period)} paid`) : isLmr ? 'Deposit logged' : 'Rent marked paid';
  if (applyCredit && lease) return <ApplyCreditDrawer lease={lease} onClose={() => setApplyCredit(false)} />;
  return (
    <Drawer title={title} onClose={onClose} footer={step === 'done' ? <button className="btn primary" onClick={onClose}>Done</button>
      : step === 'confirm' ? <><button className="btn ghost" onClick={back}>Other month</button><button className="btn primary" id="mrp-go" disabled={!amount || !billOk} onClick={submit}>{isLmr ? 'Log deposit' : 'Mark paid'}</button></>
      : back ? <button className="btn ghost" onClick={back}>Back</button> : <button className="btn ghost" onClick={onClose}>Cancel</button>}>
      <ol className="mrp-steps" aria-label="Steps">{['Tenant', 'Month', 'Amount', 'Receipt'].map((t, i) => <li key={t} className={i <= ['who', 'month', 'confirm', 'done'].indexOf(step) ? 'on' : ''}>{t}</li>)}</ol>
      {step !== 'who' && who && <p className="small soft" style={{ marginTop: 0 }}><Icon name="user" size={14} /> {who}</p>}
      {step === 'who' && (
        <div className="choices" role="radiogroup" aria-label="Who paid?">
          {leases.map((l) => {
            const t = state.tenants.find((x) => x.id === l.tenantId); const u = state.units.find((x) => x.id === l.unitId);
            return <button key={l.id} role="radio" aria-checked={lid === l.id} className="choice" onClick={() => { setLid(l.id); if (lmr) { setPeriod('LMR'); setAmount(l.lmrDeposit || l.rent); setMethod(l.paymentMethod ?? 'etransfer'); setStep('confirm'); } else setStep('month'); }}><span className="t">{t?.names.join(' & ')}</span><span className="s">{l.room ?? `Unit ${u?.label}`} · {fmt(l.rent)} a month</span></button>;
          })}
        </div>
      )}
      {step === 'month' && lease && (
        <div className="mrp-months" role="radiogroup" aria-label="Month">
          {months.map((l) => {
            const paid = l.paid >= l.charge; const due = defaultPeriod(state, lease, today) === l.period;
            return (
              <button key={l.period} role="radio" aria-checked={false} disabled={paid} className={`mrp-month${paid ? ' paid' : ''}${due ? ' due' : ''}`} onClick={() => pickMonth(l.period)}>
                <strong>{fmtPeriod(l.period)}</strong>
                <span>{paid ? <><Icon name="check" size={13} /> Paid</> : l.paid > 0 ? `${fmt(l.charge - l.paid)} still owed` : `${fmt(l.charge)} due ${fmtDate(l.due)}`}</span>
              </button>
            );
          })}
          <button role="radio" aria-checked={false} id="mrp-lmr" disabled={!!lmrPaid} className={`mrp-month mrp-lmr${lmrPaid ? ' paid' : ''}`} onClick={() => pickMonth('LMR')}>
            <strong>Last month's rent</strong>
            <span>{lmrPaid ? <><Icon name="check" size={13} /> Deposit received {fmtDate(lmrPaid.date)}</> : `Deposit${lease.lmrDeposit ? ` of ${fmt(lease.lmrDeposit)}` : ''}, paid in advance`}</span>
          </button>
        </div>
      )}
      {step === 'confirm' && lease && isLmr && <p className="small soft" style={{ marginTop: 0 }} id="mrp-lmr-note">Kept as a deposit for the last month of the tenancy, not as this month's rent or this year's income. The receipt says what it is for.</p>}
      {step === 'confirm' && lease && (
        <>
          <div className="grid2">
            <Field label="Amount received" htmlFor="pf-amt" hint={line && amount && amount < line.charge - line.paid ? `${fmt(line.charge - line.paid - amount)} will still be owed` : undefined}><MoneyInput id="pf-amt" value={amount} onChange={setAmount} autoFocus /></Field>
            <Field label="Date received" htmlFor="pf-date"><input id="pf-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <Field label="Paid by"><Seg label="Method" value={method} onChange={setMethod} options={[{ id: 'etransfer', label: 'e-Transfer' }, { id: 'cheque', label: 'Cheque' }, { id: 'cash', label: 'Cash' }, { id: 'direct-deposit', label: 'Deposit' }]} /></Field>
          {extra > 0 && (
            <div className="callout mrp-extra" id="mrp-extra">
              <p style={{ margin: '0 0 8px' }}><strong>{fmt(extra)} more than {owedNow > 0 ? `the rent owed for ${fmtPeriod(period)}` : 'what is owed'}.</strong> What is it for?</p>
              <Seg label="What the extra is for" value={extraUse} onChange={setExtraUse} options={[{ id: 'credit', label: 'Credit toward next rent' }, { id: 'bill', label: 'A bill' }]} />
              {extraUse === 'bill' && <div style={{ marginTop: 10 }}><BillPayFields lease={lease} value={billPick} onChange={setBillPick} idp="mrp-bill" /></div>}
            </div>
          )}
          {creditNow > 0 && !isLmr && (
            <p className="small callout" id="mrp-credit"><Icon name="cash" size={14} /> {fmt(creditNow)} credit on the account. Was it for a bill? <button type="button" className="btn small" id="mrp-credit-apply" onClick={() => setApplyCredit(true)}>Apply to a bill</button></p>
          )}
        </>
      )}
      {step === 'done' && (
        <div className="mrp-done" id="mrp-done">
          <p className="callout pine" role="status" style={{ marginTop: 0 }}><Icon name="check" size={16} /> {billIncome ? `${fmt((amount ?? 0) - split)} rent for ${fmtPeriod(period)} and ${fmt(split)} for ${billPick.label || 'the bill'} are recorded.` : `${fmt(amount ?? 0)} ${isLmr ? "last month's rent deposit" : `for ${fmtPeriod(period)}`} is recorded.`}</p>
          {billIncome && (() => { const r = state.receipts.find((x) => x.incomeId === billIncome && x.status !== 'superseded'); return r ? (
            <div className="mrp-receipt" id="mrp-bill-receipt"><span><Icon name="receipt" size={16} /> Bill receipt #{r.number} · {fmt(split)}{r.status === 'sent' ? ' · sent' : ' · ready to send'}</span>
              <ResendReceipt receiptId={r.id} label={r.status === 'sent' ? 'Resend' : 'Send receipt'} primary={r.status !== 'sent'} /></div>) : null; })()}
          {receipt ? (
            <div className="mrp-receipt"><span><Icon name="receipt" size={16} /> Receipt #{receipt.number}{receipt.status === 'sent' ? ' · sent to the tenant' : ' · ready to send'}</span>
              <ResendReceipt receiptId={receipt.id} label={receipt.status === 'sent' ? 'Resend' : 'Send receipt'} primary={receipt.status !== 'sent'} /></div>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}

/**
 * Income → Add other income: money in that is not rent. A tenant's share of a bill (pick the bill: the amount is
 * split between the tenants who share it), parking, laundry, storage, a late fee, or anything else. From a tenant,
 * the receipt is made right away and can be sent from the done step.
 */
export function OtherIncomeForm({ onClose, prefill }: { onClose: () => void; prefill?: { amount?: number; date?: string; leaseId?: string; kind?: IncomeKind; txnId?: string; source?: 'bank' | 'statement' } }) {
  const { state, act, today } = useStore();
  const leases = state.leases.filter((l) => !l.end || l.end >= addMonths(today, -3));
  const [kind, setKind] = useState<IncomeKind>(prefill?.kind ?? 'bill');
  const [lid, setLid] = useState(prefill?.leaseId ?? '');
  const lease = state.leases.find((l) => l.id === lid);
  const leaseProp = lease ? state.units.find((u) => u.id === lease.unitId)?.propertyId : undefined;
  const props = state.properties.filter((p) => !p.archived);
  const [propId, setPropId] = useState(props.length === 1 ? props[0].id : '');
  const pid = leaseProp ?? propId;
  // Bills to share: utilities and other running costs of that property, newest first.
  const bills = state.expenses.filter((e) => e.kind !== 'capital' && (!pid || e.propertyId === pid) && ['utilities', 'insurance', 'repairs', 'other'].includes(e.category) && e.date >= addMonths(today, -6)).sort((a, b) => Number(b.category === 'utilities') - Number(a.category === 'utilities') || b.date.localeCompare(a.date)).slice(0, 12);
  const [billId, setBillId] = useState('');
  const bill = state.expenses.find((e) => e.id === billId);
  // The share: the bill split evenly between the tenants on that property (the landlord can change it).
  const sharers = pid ? state.leases.filter((l) => (!l.end || l.end >= today) && state.units.find((u) => u.id === l.unitId)?.propertyId === pid).length : 1;
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState<number | undefined>(prefill?.amount);
  const [date, setDate] = useState(prefill?.date ?? today);
  const [method, setMethod] = useState<PayMethod>(lease?.paymentMethod ?? 'etransfer');
  const [done, setDone] = useState<string | null>(null);
  const pickBill = (id: string) => {
    setBillId(id); const e = state.expenses.find((x) => x.id === id); if (!e) return;
    setLabel(`${e.vendor || category(e.category).label}, ${fmtPeriod(periodOf(e.date))}`);
    if (!prefill?.amount) setAmount(Math.round(e.amount / Math.max(1, sharers)));
  };
  const words = INCOME_KINDS.find((k) => k.id === kind)!.label;
  const finalLabel = label.trim() || (kind === 'bill' ? 'Shared bill' : words);
  const ok = !!amount && amount > 0 && (kind !== 'bill' || !!lid);
  const save = () => {
    if (!ok) return;
    const id = act.logIncome({ kind, label: finalLabel, amount: amount!, date, method, propertyId: pid || undefined, leaseId: lid || undefined, expenseId: bill?.id, source: prefill?.source ?? 'manual', txnId: prefill?.txnId });
    // A bank deposit is marked as filed when this step closes (filing it at once would close the deposit's drawer
    // before the receipt can be sent).
    setDone(id);
  };
  const receipt = done ? state.receipts.find((r) => r.incomeId === done && r.status !== 'superseded') : undefined;
  const tenant = lease ? state.tenants.find((t) => t.id === lease.tenantId) : undefined;
  const finish = () => { if (done && prefill?.txnId) act.txnIsIncome(prefill.txnId, done); onClose(); };
  if (done) return (
    <Drawer title="Income recorded" onClose={finish} footer={<button className="btn primary" onClick={finish}>Done</button>}>
      <div className="mrp-done" id="oi-done">
        <p className="callout pine" role="status" style={{ marginTop: 0 }}><Icon name="check" size={16} /> {fmt(amount ?? 0)} · {finalLabel}{tenant ? ` from ${tenant.names.join(' & ')}` : ''} is recorded.</p>
        {receipt ? (
          <div className="mrp-receipt"><span><Icon name="receipt" size={16} /> Receipt #{receipt.number}{receipt.status === 'sent' ? ' · sent to the tenant' : ' · ready to send'}</span>
            <ResendReceipt receiptId={receipt.id} label={receipt.status === 'sent' ? 'Resend' : 'Send receipt'} primary={receipt.status !== 'sent'} /></div>
        ) : <p className="small soft">No tenant chosen, so there is no receipt to send.</p>}
      </div>
    </Drawer>
  );
  return (
    <Drawer title="Add other income" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" id="oi-save" disabled={!ok} onClick={save}>Save</button></>}>
      <Field label="What is it?">
        <div className="oi-kinds" role="radiogroup" aria-label="Type of income">
          {INCOME_KINDS.filter((k) => k.id !== 'deposit').map((k) => <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className={`oi-kind${kind === k.id ? ' on' : ''}`} onClick={() => setKind(k.id)}><Icon name={k.icon} size={16} />{k.label}</button>)}
        </div>
      </Field>
      <Field label={kind === 'bill' ? 'Whose share is it?' : 'Who paid? (optional)'} htmlFor="oi-who" hint={kind === 'bill' ? 'The tenant gets a receipt for it.' : 'Pick a tenant to send them a receipt.'}>
        <select id="oi-who" className="input" value={lid} onChange={(e) => setLid(e.target.value)}>
          <option value="">{kind === 'bill' ? 'Choose a tenant' : 'No one in particular'}</option>
          {leases.map((l) => { const t = state.tenants.find((x) => x.id === l.tenantId); const u = state.units.find((x) => x.id === l.unitId); return <option key={l.id} value={l.id}>{t?.names.join(' & ')} · {l.room ?? `Unit ${u?.label}`}</option>; })}
        </select>
      </Field>
      {!lid && props.length > 1 && (
        <Field label="Property" htmlFor="oi-prop"><select id="oi-prop" className="input" value={propId} onChange={(e) => setPropId(e.target.value)}><option value="">All properties</option>{props.map((p) => <option key={p.id} value={p.id}>{p.nickname}</option>)}</select></Field>
      )}
      {kind === 'bill' && (
        <Field label="Which bill?" htmlFor="oi-bill" hint={bills.length ? `The share is the bill split between ${sharers} tenant${sharers === 1 ? '' : 's'}. Change it if needed.` : 'No recent bills for this property yet: describe it below.'}>
          <select id="oi-bill" className="input" value={billId} onChange={(e) => pickBill(e.target.value)}>
            <option value="">Choose a bill</option>
            {bills.map((e) => <option key={e.id} value={e.id}>{e.vendor || category(e.category).label} · {fmtDate(e.date)} · {fmt(e.amount)}</option>)}
          </select>
        </Field>
      )}
      <Field label="What for" htmlFor="oi-label"><input id="oi-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={kind === 'bill' ? 'Enbridge Gas, November' : kind === 'parking' ? 'Parking spot, December' : words} maxLength={80} /></Field>
      <div className="grid2">
        <Field label="Amount received" htmlFor="oi-amt"><MoneyInput id="oi-amt" value={amount} onChange={setAmount} /></Field>
        <Field label="Date received" htmlFor="oi-date"><input id="oi-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Paid by"><Seg label="Method" value={method} onChange={setMethod} options={[{ id: 'etransfer', label: 'e-Transfer' }, { id: 'cheque', label: 'Cheque' }, { id: 'cash', label: 'Cash' }, { id: 'direct-deposit', label: 'Deposit' }]} /></Field>
    </Drawer>
  );
}

// =====================================================================================
// Expense capture (EX-1, EX-3, EX-5) — under 15 seconds
// =====================================================================================
async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } finally { URL.revokeObjectURL(url); }
}

export function ExpenseForm({ onClose, expense, prefill, fromTxn }: { onClose: () => void; expense?: Expense; prefill?: Partial<Expense>; fromTxn?: string }) {
  const { state, act, today } = useStore();
  const props = state.properties.filter((p) => !p.archived);
  const [e, setE] = useState<Expense>(() => expense ?? {
    id: uid('exp'), propertyId: props[0]?.id ?? '', date: today, amount: 0, vendor: '', category: 'repairs', kind: 'current',
    scope: category('repairs').sharedByDefault ? 'shared' : 'direct', createdAt: new Date().toISOString(), ...prefill,
  });
  const [flash, setFlash] = useState(false);
  // The form first; "Add receipt photo" in it opens the camera and reads the receipt (owner, 2026-11-22).
  const [step, setStep] = useState<'snap' | 'reading' | 'details'>('details');
  // Reading the receipt photo on the device: progress, then which fields it filled in.
  const [progress, setProgress] = useState<{ step: string; pct: number }>({ step: 'Getting the reader ready', pct: 0 });
  const [filled, setFilled] = useState<string[]>([]);
  const [readNote, setReadNote] = useState<'none' | null>(null);
  const readRun = useRef(0);
  const [more, setMore] = useState(!!expense?.unitId);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileErr, setFileErr] = useState('');
  const set = (p: Partial<Expense>) => setE((x) => ({ ...x, ...p }));
  const prop = props.find((p) => p.id === e.propertyId);
  const units = state.units.filter((u) => u.propertyId === e.propertyId);
  const part = prop && prop.rentalSharePct < 100;
  const deductible = prop ? rentalPortion(e, prop.rentalSharePct) : e.amount;

  const onPhoto = async (f?: File) => {
    if (!f) return;
    const data = await compress(f);
    setFlash(true); setTimeout(() => setFlash(false), 320);
    set({ receiptImage: data });
    if (!canReadReceipts()) { setStep('details'); return; }
    // Read the receipt and fill in only what is still empty (never over something already typed).
    const run = ++readRun.current;
    setStep('reading'); setReadNote(null); setFilled([]);
    try {
      const g = await readReceiptPhoto(f, today, (st, pct) => { if (run === readRun.current) setProgress({ step: st, pct }); });
      if (run !== readRun.current) return;
      const got: string[] = [];
      setE((x) => {
        const n = { ...x };
        if (g.amount && !x.amount) { n.amount = g.amount; got.push('amount'); }
        if (g.date && (x.date === today && !prefill?.date && !expense)) { n.date = g.date; got.push('date'); }
        if (g.vendor && !x.vendor.trim()) { n.vendor = g.vendor; got.push('store'); }
        if (g.category && !expense && !prefill?.category && x.category === 'repairs') { n.category = g.category; n.scope = part ? (category(g.category).sharedByDefault ? 'shared' : 'direct') : x.scope; got.push('type'); }
        return n;
      });
      setFilled(got);
      if (!g.found.length) setReadNote('none');
    } catch { if (run === readRun.current) setReadNote('none'); }
    if (run === readRun.current) setStep('details');
  };

  if (!props.length) {
    return <Drawer title="Snap a receipt" onClose={onClose}><p>Add a property first, so Keyholder knows where to file it.</p></Drawer>;
  }

  if (step === 'snap') {
    return (
      <Drawer title="Add an expense" onClose={onClose}>
        <label className={`capture-frame${flash ? ' flash' : ''}`} style={{ cursor: 'pointer' }}>
          <div className="edges" />
          <div style={{ textAlign: 'center', zIndex: 1 }}>
            <Icon name="camera" size={40} />
            <div style={{ marginTop: 8, fontSize: 'var(--t-20)' }}>Take a photo of the receipt</div>
            {canReadReceipts() && <div className="small" style={{ marginTop: 4, opacity: .8 }}>Keyholder reads it and fills in the details</div>}
          </div>
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(ev) => onPhoto(ev.target.files?.[0])} />
        </label>
        <div className="btn-row" style={{ justifyContent: 'center' }}>
          <button className="btn" onClick={() => setStep('details')}>No photo, just type it</button>
          <button className="btn" onClick={() => { set({ cashNoReceipt: true }); setStep('details'); }}>Paid in cash, no receipt</button>
        </div>
      </Drawer>
    );
  }

  if (step === 'reading') {
    return (
      <Drawer title="Add an expense" onClose={onClose}>
        <div className="reading">
          {e.receiptImage && <img src={e.receiptImage} alt="Your receipt" className="photo" />}
          <p className="reading-step" role="status"><span className="spinner" aria-hidden />{progress.step}…</p>
          <div className="rent-bar" aria-hidden><i style={{ width: `${Math.max(6, progress.pct)}%` }} /></div>
          <p className="small soft">Keyholder reads the receipt on this device and fills in the amount, date and store. You check it before saving.</p>
          <button className="btn ghost" onClick={() => { readRun.current++; setStep('details'); }}>Type it instead</button>
        </div>
      </Drawer>
    );
  }

  const auto = (f: string) => (filled.includes(f) ? ' autofilled' : '');
  const valid = e.amount > 0 && e.propertyId && e.date;
  return (
    <Drawer title={expense ? 'Edit expense' : prefill?.note ? `Add an expense: ${prefill.note}` : 'Add an expense'} onClose={onClose}
      footer={<>
        {expense && <button className="btn ghost danger" onClick={() => { act.deleteExpense(expense.id); onClose(); }}><Icon name="trash" size={16} />Delete</button>}
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!valid} onClick={() => { act.saveExpense(e, fromTxn); onClose(); }}>Save</button>
      </>}>
      {e.receiptImage ? (
        <div style={{ position: 'relative', marginBottom: 16 }}>
          <img src={e.receiptImage} alt="Receipt photo" className="photo" />
          <button className="btn small" style={{ position: 'absolute', right: 8, top: 8 }} onClick={() => set({ receiptImage: undefined })}>Remove photo</button>
        </div>
      ) : (
        <div className="cash-row">
          <label className="btn" title={canReadReceipts() ? 'Keyholder reads it and fills in the form' : undefined}><Icon name="camera" size={16} />Add receipt photo<input id="ex-photo" type="file" accept="image/*" capture="environment" className="sr-only" onChange={(ev) => onPhoto(ev.target.files?.[0])} /></label>
          {e.receiptFile ? <span className="chip on" id="ex-file-name"><Icon name="paper" size={14} />{e.receiptFile.name}<button type="button" className="btn ghost small" aria-label="Remove the receipt file" onClick={() => set({ receiptFile: undefined })}><Icon name="close" size={12} /></button></span>
            : <label className="btn" htmlFor="ex-file"><Icon name="paper" size={16} />{fileBusy ? 'Saving…' : 'Add a document (e.g. PDF, image or Excel)'}<input id="ex-file" type="file" accept={DOC_ACCEPT} className="sr-only" onChange={async (ev) => {
              const f = ev.target.files?.[0]; ev.target.value = ''; if (!f) return; setFileBusy(true); setFileErr('');
              try { set({ receiptFile: { id: await saveBillFile(f, 'receipt'), name: f.name.slice(0, 120) }, cashNoReceipt: undefined }); } catch (x) { setFileErr((x as Error).message); } finally { setFileBusy(false); }
            }} /></label>}
          <label className="check"><input id="ex-cash" type="checkbox" checked={!!e.cashNoReceipt} onChange={(x) => set({ cashNoReceipt: x.target.checked || undefined })} /> <span>Paid in cash, no receipt</span></label>
        </div>
      )}
      {fileErr && <p className="small acct-error" role="alert">{fileErr}</p>}
      {e.cashNoReceipt && !e.receiptImage && (
        <p className="callout cash-note"><strong>That's OK.</strong> You can still count it if you keep a record: the date, who you paid, what for and how much. Keyholder saves this as your record. A short signed note from the person you paid is even better (you can add a photo of it).</p>
      )}
      {filled.length > 0 && <p className="callout read-note" role="status"><Icon name="sparkle" size={16} /><span><strong>Filled in from your receipt:</strong> {filled.join(', ')}. Please check before you save.</span></p>}
      {readNote === 'none' && <p className="callout warn read-note" role="status"><span>Keyholder couldn't read this receipt. Please type the details. The photo is kept.</span></p>}
      <div className="grid2">
        <Field label="Amount" htmlFor="ex-amt"><span className={`af${auto('amount')}`}><MoneyInput id="ex-amt" value={e.amount || undefined} onChange={(c) => set({ amount: c ?? 0 })} autoFocus /></span></Field>
        <Field label="Date" htmlFor="ex-date"><input id="ex-date" type="date" className={`input${auto('date')}`} value={e.date} onChange={(x) => set({ date: x.target.value })} /></Field>
      </div>
      <div className="grid2">
        <Field label="Paid to" htmlFor="ex-vendor"><input id="ex-vendor" className={`input${auto('store')}`} value={e.vendor} onChange={(x) => set({ vendor: x.target.value })} placeholder={e.cashNoReceipt ? 'The person or business you paid' : 'Home Depot, a plumber, the city…'} /></Field>
        <Field label="Paid for" htmlFor="ex-note"><input id="ex-note" className="input" value={e.note ?? ''} onChange={(x) => set({ note: x.target.value || undefined })} placeholder="Snow removal, a new tap…" /></Field>
      </div>
      <div className="grid2">
        <Field label="Property" htmlFor="ex-prop">
          <select id="ex-prop" className="input" value={e.propertyId} onChange={(x) => set({ propertyId: x.target.value, unitId: undefined })}>
            {props.map((p) => <option key={p.id} value={p.id}>{p.nickname}</option>)}
          </select>
        </Field>
        <Field label="Category" htmlFor="ex-cat">
          <select id="ex-cat" className={`input${auto('type')}`} value={e.category} onChange={(x) => { const c = x.target.value as ExpenseCategory; set({ category: c, scope: part ? (category(c).sharedByDefault ? 'shared' : 'direct') : e.scope }); }}>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
      </div>

      {(

        <div className="field">
          <span className="label">Was it a fix or an upgrade?</span>
          <div className="choices two" role="radiogroup">
            <button type="button" role="radio" className="choice" aria-checked={e.kind === 'current'} onClick={() => set({ kind: 'current', ccaClass: undefined })}>
              <span className="t">A fix</span><span className="s">Repaired or replaced like for like</span>
            </button>
            <button type="button" role="radio" className="choice" aria-checked={e.kind === 'capital'} onClick={() => set({ kind: 'capital' })}>
              <span className="t">An upgrade</span><span className="s">Made it better or last longer</span>
            </button>
          </div>
        </div>
      )}

      {e.kind === 'capital' && prop && propertyLevel(state, prop) === 'gold' && (
        <Field label={<>Which <Term def="Capital Cost Allowance: CRA's depreciation classes for capital items">CCA class</Term>?</>} htmlFor="ex-cca">
          <select id="ex-cca" className="input" value={e.ccaClass ?? ''} onChange={(x) => set({ ccaClass: (x.target.value || undefined) as CCAClass | undefined })}>
            <option value="">Not sure yet</option>
            {CCA_CLASSES.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.ratePct}%) — {c.examples}</option>)}
          </select>
        </Field>
      )}

      {part && (
        <div className="field">
          <span className="label">Who was it for?</span>
          <Seg label="Scope" value={e.scope} onChange={(scope) => set({ scope })} options={[{ id: 'shared', label: 'Whole house' }, { id: 'direct', label: 'Rental only' }, { id: 'personal', label: 'My part only' }]} />
          {e.amount > 0 && <span className="hint">Counts for the rental: <strong className="mono">{fmt(deductible)}</strong></span>}
        </div>
      )}
      {more ? (
        <>
          <Field label="Which unit?" htmlFor="ex-unit">
            <select id="ex-unit" className="input" value={e.unitId ?? ''} onChange={(x) => set({ unitId: x.target.value || undefined })}>
              <option value="">Whole property</option>
              {units.map((u) => <option key={u.id} value={u.id}>Unit {u.label}</option>)}
            </select>
          </Field>
          <label className="check"><input type="checkbox" checked={!!e.recurring} onChange={(x) => set({ recurring: x.target.checked })} /> <span>This bill repeats</span></label>
        </>
      ) : <button className="btn ghost small" onClick={() => setMore(true)}>More details</button>}
    </Drawer>
  );
}

// =====================================================================================
// Property (PS-1, PS-3, PS-5) — extra detail is optional and raises the property's level
// =====================================================================================
const listWords = (w: string[]) => { const x = w.filter(Boolean); return x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`; };

/** A calculator's numbers as property fields (cents). The mortgage is the simple one: balance and monthly payment. */
function fromDraft(d: ToolDraft, profileCity: string): Partial<Property> {
  const c = (n?: number) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : undefined);
  const loan = Math.max(0, d.price - d.down);
  const city = d.city ? (d.province === 'ON' ? 'Toronto' : d.province === 'QC' ? 'Montréal' : profileCity) : province(d.province).cities.includes(profileCity) ? profileCity : province(d.province).cities[0];
  return {
    province: d.province, city,
    purchasePrice: c(d.price), closingCosts: c(d.closingCosts), landTransferTax: c(d.landTransferTax),
    annualPropertyTax: c(d.propertyTax), annualInsurance: c(d.insurance),
    approxMortgageBalance: c(loan), approxMortgagePayment: loan > 0 && d.ratePct !== undefined ? mortgagePayment(c(loan)!, d.ratePct, d.amortYears, 'monthly') : undefined,
    mortgageFree: loan === 0 ? true : undefined,
  };
}

export function PropertyForm({ onClose, property, draft }: { onClose: () => void; property?: Property; draft?: ToolDraft }) {
  const { state, act } = useStore();
  const [p, setP] = useState<Property>(() => property ?? {
    id: uid('p'), nickname: '', address: '', city: state.profile.city, province: state.profile.province, type: 'house',
    rentalSharePct: state.profile.setup === 'part-home' ? 40 : 100, ownerOccupied: state.profile.setup === 'part-home', ownershipPct: 100, claimCCA: false,
    // From a website calculator: the numbers the landlord worked out there (dollars become cents).
    ...(draft ? fromDraft(draft, state.profile.city) : {}),
  });
  const save = () => {
    act.saveProperty(p);
    if (draft && !property) {
      // Its rent becomes the first unit's rent; the landlord adds the tenant next.
      if (draft.rent && draft.rent > 0) act.saveUnit({ id: uid('u'), propertyId: p.id, label: 'Unit 1', rent: Math.round(draft.rent * 100), bedrooms: 1, utilitiesIncluded: [], status: 'vacant' });
      clearToolDraft();
      track('tool_property_added', { tool: draft.from });
    }
    onClose();
  };
  const [sqRented, setSqRented] = useState<number | ''>('');
  const [sqTotal, setSqTotal] = useState<number | ''>('');
  const set = (x: Partial<Property>) => setP((o) => ({ ...o, ...x }));
  // A city the address lookup found that is not in the province's list is offered too.
  const cities = province(p.province).cities.includes(p.city) || !p.city ? province(p.province).cities : [p.city, ...province(p.province).cities];
  const valid = p.nickname.trim() && p.address.trim();
  const picked = (a: PickedAddress) => {
    const prov = PROVINCES.find((x) => x.code === a.province)?.code;
    set({ address: a.street || p.address, ...(prov ? { province: prov } : {}), ...(a.city ? { city: a.city } : {}), postalCode: a.postalCode || undefined, geo: a.lat !== null && a.lng !== null ? { lat: a.lat, lng: a.lng } : undefined });
  };
  return (
    <Drawer title={property ? 'Edit property' : 'Add a property'} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!valid} onClick={save}>Save property</button></>}>
      {draft && !property && <p className="small soft" id="pp-from-tool"><Icon name="check" size={14} /> Filled in from your calculator: {listWords(['the price', draft.rent ? 'rent' : '', draft.down < draft.price ? 'mortgage' : '', draft.propertyTax ? 'property tax' : '', draft.insurance ? 'insurance' : '', draft.closingCosts ? 'closing costs' : ''])}. Add a name and the address.</p>}
      <Field label="What do you call it?" htmlFor="pp-nick" hint='For example "Maple duplex" or "Home"'><input id="pp-nick" className="input" value={p.nickname} onChange={(e) => set({ nickname: e.target.value })} /></Field>
      <Field label="Street address" htmlFor="pp-addr" hint={addressLookupOn() ? 'Pick your address from the list: the city, province and postal code fill in.' : undefined}>
        <AddressField id="pp-addr" value={p.address} onChange={(address) => set({ address, geo: undefined })} onPick={picked} />
      </Field>
      <div className="grid2">
        <Field label="Province" htmlFor="pp-prov">
          <select id="pp-prov" className="input" value={p.province} onChange={(e) => set({ province: e.target.value as Property['province'], city: province(e.target.value as Property['province']).cities[0] })}>
            {PROVINCES.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="City" htmlFor="pp-city">
          <select id="pp-city" className="input" value={cities.includes(p.city) ? p.city : 'Other'} onChange={(e) => set({ city: e.target.value })}>
            {cities.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Postal code" htmlFor="pp-postal" hint="Optional"><input id="pp-postal" className="input" value={p.postalCode ?? ''} onChange={(e) => set({ postalCode: e.target.value.toUpperCase() || undefined })} autoComplete="postal-code" maxLength={7} /></Field>
      <Field label="Type">
        <Seg<PropertyType> label="Type" value={p.type} onChange={(type) => set({ type })} options={[{ id: 'house', label: 'House' }, { id: 'duplex', label: 'Duplex' }, { id: 'triplex', label: 'Triplex' }, { id: 'condo', label: 'Condo' }, { id: 'townhouse', label: 'Town' }]} />
      </Field>
      <label className="check"><input type="checkbox" checked={p.ownerOccupied} onChange={(e) => set({ ownerOccupied: e.target.checked, rentalSharePct: e.target.checked ? Math.min(p.rentalSharePct, 50) : 100, claimCCA: e.target.checked ? false : p.claimCCA })} /><span>I live in part of this property</span></label>
      {p.ownerOccupied && (
        <div className="sheet" style={{ padding: 16 }}>
          <Field label="What share of the property is rented out?" htmlFor="pp-share" hint="Shared costs (mortgage interest, property tax, insurance, heat) are split by this share. You can change it any time.">
            <div className="spread"><input id="pp-share" type="range" min={5} max={95} value={p.rentalSharePct} onChange={(e) => set({ rentalSharePct: Number(e.target.value) })} /><span className="figure sm" style={{ minWidth: 80, textAlign: 'right' }}>{p.rentalSharePct}%</span></div>
          </Field>
          <div className="small soft" style={{ marginBottom: 8 }}>Or work it out from square footage:</div>
          <div className="grid3">
            <Field label="Rented part (sq ft)" htmlFor="pp-sq1"><input id="pp-sq1" className="input" inputMode="numeric" value={sqRented} onChange={(e) => setSqRented(e.target.value ? Number(e.target.value) : '')} /></Field>
            <Field label="Whole home (sq ft)" htmlFor="pp-sq2"><input id="pp-sq2" className="input" inputMode="numeric" value={sqTotal} onChange={(e) => setSqTotal(e.target.value ? Number(e.target.value) : '')} /></Field>
            <div className="field"><span className="label">&nbsp;</span><button className="btn" disabled={!sqRented || !sqTotal || sqRented >= sqTotal} onClick={() => set({ rentalSharePct: Math.round((Number(sqRented) / Number(sqTotal)) * 100) })}>Use {sqRented && sqTotal ? Math.round((Number(sqRented) / Number(sqTotal)) * 100) : '—'}%</button></div>
          </div>
        </div>
      )}
      <Field label="Your ownership share" htmlFor="pp-own" hint="100% unless you co-own it"><input id="pp-own" type="number" min={1} max={100} className="input" value={p.ownershipPct} onChange={(e) => set({ ownershipPct: Number(e.target.value) || 100 })} /></Field>

      {property && (
        <details className="more" open={!!p.purchasePrice}>
          <summary>What you paid (for Silver)</summary>
          <div className="grid2" style={{ paddingTop: 4 }}>
            <Field label="Purchase date" htmlFor="pp-pd"><input id="pp-pd" type="date" className="input" value={p.purchaseDate ?? ''} onChange={(e) => set({ purchaseDate: e.target.value || undefined })} /></Field>
            <Field label="Purchase price" htmlFor="pp-pp"><MoneyInput id="pp-pp" value={p.purchasePrice} onChange={(c) => set({ purchasePrice: c })} /></Field>
          </div>
          {!state.mortgages.some((m) => m.propertyId === p.id) && (
            <div className="grid2">
              <Field label="Mortgage still owed (rough)" htmlFor="pp-mb"><MoneyInput id="pp-mb" value={p.approxMortgageBalance} onChange={(c) => set({ approxMortgageBalance: c })} /></Field>
              <Field label="Monthly mortgage payment (rough)" htmlFor="pp-mp"><MoneyInput id="pp-mp" value={p.approxMortgagePayment} onChange={(c) => set({ approxMortgagePayment: c })} /></Field>
            </div>
          )}
        </details>
      )}
      {property && (
        <details className="more" open={p.closingCosts !== undefined}>
          <summary>Purchase costs and taxes (for Gold)</summary>
          <div className="grid2">
            <Field label="Closing costs" htmlFor="pp-cc" hint="Legal fees, title insurance, inspection"><MoneyInput id="pp-cc" value={p.closingCosts} onChange={(c) => set({ closingCosts: c })} /></Field>
            <Field label="Land transfer tax" htmlFor="pp-ltt"><MoneyInput id="pp-ltt" value={p.landTransferTax} onChange={(c) => set({ landTransferTax: c })} /></Field>
            <Field label="Improvements at purchase" htmlFor="pp-imp" hint="Work done before the first tenant"><MoneyInput id="pp-imp" value={p.improvementsAtPurchase} onChange={(c) => set({ improvementsAtPurchase: c })} /></Field>
            <Field label={<><Term def="Land cannot be depreciated, so CCA applies only to the building share of the price">Land share of price</Term> (%)</>} htmlFor="pp-land" hint="Your property tax assessment shows land vs building"><input id="pp-land" type="number" className="input" min={0} max={95} value={p.landValuePct ?? 30} onChange={(e) => set({ landValuePct: Number(e.target.value) })} /></Field>
            <Field label="Annual property tax" htmlFor="pp-tax"><MoneyInput id="pp-tax" value={p.annualPropertyTax} onChange={(c) => set({ annualPropertyTax: c })} /></Field>
            <Field label="Annual insurance" htmlFor="pp-ins"><MoneyInput id="pp-ins" value={p.annualInsurance} onChange={(c) => set({ annualInsurance: c })} /></Field>
          </div>
          <label className="check"><input type="checkbox" checked={p.claimCCA} onChange={(e) => set({ claimCCA: e.target.checked })} />
            <span>Claim depreciation (CCA) on this property
              <span className="tiny soft" style={{ display: 'block' }}>{p.ownerOccupied ? 'Off for a home you live in. It can affect tax when you sell. Ask your accountant first.' : 'Lowers tax now, but some is usually paid back when you sell.'}</span>
            </span>
          </label>
        </details>
      )}
    </Drawer>
  );
}

// =====================================================================================
// Unit (PS-4)
// =====================================================================================
const UTILS = ['Heat', 'Hydro', 'Water', 'Internet', 'Parking'];
export function UnitForm({ propertyId, unit, onClose }: { propertyId: string; unit?: Unit; onClose: () => void }) {
  const { state, act, today } = useStore();
  const [u, setU] = useState<Unit>(() => unit ?? { id: uid('u'), propertyId, label: '', rent: 0, bedrooms: 1, utilitiesIncluded: ['Water'], status: 'vacant' });
  const set = (x: Partial<Unit>) => setU((o) => ({ ...o, ...x }));
  const leases = unit ? activeLeases(state, unit.id, today) : [];
  const occupied = leases.length > 0;
  const rooms = u.rentedBy === 'room';
  // Occupied: someone lives there now; their details come next (the Add a tenant form for this unit).
  const [askTenant, setAskTenant] = useState(false);
  // Rooms already rented can't be taken away; a unit with several room leases can't become one lease.
  const minRooms = Math.max(1, ...leases.map((l) => Number(l.room?.replace(/\D/g, '') || 1)));
  const tooFew = rooms && (u.rooms ?? 0) < minRooms;
  const splitLeases = !rooms && leases.length > 1;
  if (askTenant) return <TenancyForm unitId={u.id} propertyId={propertyId} onClose={onClose} />;
  return (
    <Drawer title={unit ? `Unit ${unit.label}` : 'Add a unit'} onClose={onClose}
      footer={<>
        {unit && !state.leases.some((l) => l.unitId === unit.id) && <button className="btn ghost danger" id="uf-delete" onClick={() => { act.deleteUnit(unit.id); onClose(); }}>Delete unit</button>}
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" id="uf-save" disabled={!u.label.trim() || tooFew || splitLeases} onClick={() => { act.saveUnit(u); if (u.status === 'occupied' && !occupied) setAskTenant(true); else onClose(); }}>{u.status === 'occupied' && !occupied ? 'Save and add the tenant' : 'Save unit'}</button>
      </>}>
      {unit && state.leases.some((l) => l.unitId === unit.id) && !occupied && <p className="tiny soft" style={{ marginTop: 0 }}>This unit has had tenants, so it can't be deleted: its rent history stays for your taxes. If the property was sold, archive the property.</p>}
      <div className="grid2">
        <Field label="Door label" htmlFor="uf-l" hint='"A", "Upper", "Basement"'><input id="uf-l" className="input" value={u.label} onChange={(e) => set({ label: e.target.value })} /></Field>
        <Field label="Bedrooms" htmlFor="uf-b"><input id="uf-b" type="number" min={0} className="input" value={u.bedrooms} onChange={(e) => set({ bedrooms: Number(e.target.value) })} /></Field>
      </div>
      <Field label="How is it rented?" hint={rooms ? 'Each room has its own tenant, lease and rent.' : 'One lease and one rent, shared by everyone on it (a couple, a family or roommates).'}>
        <Seg label="How is it rented?" value={rooms ? 'room' : 'whole'} onChange={(v) => set(v === 'room' ? { rentedBy: 'room', rooms: Math.max(u.rooms ?? u.bedrooms ?? 1, minRooms, 1) } : { rentedBy: 'whole' })} options={[{ id: 'whole', label: 'As a whole' }, { id: 'room', label: 'By the room' }]} />
      </Field>
      {splitLeases && <div className="callout warn">This unit has {leases.length} room leases running. End all but one before renting it as a whole.</div>}
      {rooms && (
        <Field label="Rooms for rent" htmlFor="uf-rooms" hint={tooFew ? `Room ${minRooms} is rented, so keep at least ${minRooms} rooms.` : undefined}>
          <input id="uf-rooms" type="number" min={minRooms} max={12} className="input" value={u.rooms ?? ''} onChange={(e) => set({ rooms: Math.min(12, Number(e.target.value) || 0) })} />
        </Field>
      )}
      <Field label={rooms ? 'Usual rent for one room' : 'Asking or current rent'} htmlFor="uf-r"><MoneyInput id="uf-r" value={u.rent || undefined} onChange={(c) => set({ rent: c ?? 0 })} /></Field>
      <div className="field"><span className="label">Included in rent</span>
        <div className="btn-row">{UTILS.map((x) => <label key={x} className="check" style={{ paddingRight: 12 }}><input type="checkbox" checked={u.utilitiesIncluded.includes(x)} onChange={(e) => set({ utilitiesIncluded: e.target.checked ? [...u.utilitiesIncluded, x] : u.utilitiesIncluded.filter((y) => y !== x) })} />{x}</label>)}</div>
      </div>
      {!occupied && <Field label="Status" hint={u.status === 'occupied' ? 'Next, add the tenant who lives there now.' : undefined}><Seg label="Status" value={u.status} onChange={(status) => set({ status })} options={[{ id: 'vacant', label: 'Vacant' }, { id: 'occupied', label: 'Occupied' }, { id: 'notice', label: 'Notice given' }]} /></Field>}
    </Drawer>
  );
}

/** A person's name as two fields, first and last (as at signup). `id`: the first name's input id; the last name's is `id` with "-last". */
export function NameFields({ id, value, onChange, autoFocus }: { id: string; value: string; onChange: (full: string) => void; autoFocus?: boolean }) {
  const [first, setFirst] = useState(() => splitName(value)[0]);
  const [last, setLast] = useState(() => splitName(value)[1]);
  const put = (f: string, l: string) => { setFirst(f); setLast(l); onChange(`${f.trim()} ${l.trim()}`.trim()); };
  return (
    <div className="grid2">
      <Field label="First name" htmlFor={id}><input id={id} className="input" value={first} onChange={(e) => put(e.target.value, last)} autoComplete="off" autoCapitalize="words" autoFocus={autoFocus} /></Field>
      <Field label="Last name" htmlFor={`${id}-last`}><input id={`${id}-last`} className="input" value={last} onChange={(e) => put(first, e.target.value)} autoComplete="off" autoCapitalize="words" /></Field>
    </div>
  );
}

// =====================================================================================
// Tenant + lease (TL-1, TL-2) — includes the email-notice consent the PRD requires
// =====================================================================================
/**
 * Add a tenant to a vacant unit or room. `propertyId`: only that property's vacant units. `inline`: on the page (the
 * property's "Add tenant" tab) instead of in a drawer.
 */
export function TenancyForm({ unitId, onClose, propertyId, inline }: { unitId?: string; onClose: () => void; propertyId?: string; inline?: boolean }) {
  const { state, act, today } = useStore();
  const free = state.units.filter((u) => hasSpace(state, u, today) && (!propertyId || u.propertyId === propertyId));
  const [uId, setUId] = useState(unitId ?? free[0]?.id ?? '');
  const unit = state.units.find((u) => u.id === uId);
  const rooms = unit && byRoom(unit) ? openRooms(state, unit, today) : [];
  const [room, setRoom] = useState(rooms[0] ?? '');
  const [people, setPeople] = useState<Person[]>([{ name: '', email: '', phone: '' }]);
  const setPerson = (i: number, x: Partial<Person>) => setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, ...x } : p)));
  const email = people[0].email;
  const [consent, setConsent] = useState(true);
  const [start, setStart] = useState(`${periodOf(addMonths(today, 1))}-01`);
  const [rent, setRent] = useState<number | undefined>(unit?.rent || undefined);
  const [dueDay, setDueDay] = useState(1);
  const [method, setMethod] = useState<PayMethod>('etransfer');
  const [lmr, setLmr] = useState<number | undefined>(unit?.rent || undefined);
  const [parking, setParking] = useState(false);
  const [pets, setPets] = useState(false);
  const [utilities, setUtilities] = useState('');
  // A lease that started before this month: is the tenant in good standing, and when did they last pay?
  const thisPeriod = periodOf(today);
  const older = !!start && periodOf(start) < thisPeriod;
  const lastDue = today >= `${thisPeriod}-${String(Math.min(dueDay, 28)).padStart(2, '0')}` ? thisPeriod : periodOf(addMonths(today, -1));
  const [standing, setStanding] = useState<'yes' | 'no'>('yes');
  const [paidThrough, setPaidThrough] = useState('');
  const months = older ? periodRange(periodOf(start), thisPeriod).reverse() : [];
  const lastPaid = paidThrough && months.includes(paidThrough) ? paidThrough : standing === 'yes' ? (months.includes(lastDue) ? lastDue : months[0]) : '';
  // Everyone named needs a first and a last name (the first person is required).
  const valid = unit && hasLastName(people[0].name) && people.every((p) => !p.name.trim() || hasLastName(p.name)) && rent && start && (!byRoom(unit) || room) && (!older || !!lastPaid);

  const save = () => {
    if (!unit || !rent) return;
    const tid = uid('t');
    const base: Tenant = { id: tid, unitId: unit.id, names: [], email: '', phone: '', noticeMethod: consent && email ? 'email' : 'hand', emailConsent: consent && !!email, emailConsentDate: consent && email ? today : undefined, aliases: [] };
    const t = withPeople(base, people);
    const l: Lease = { id: uid('l'), unitId: unit.id, tenantId: tid, room: byRoom(unit) ? room : undefined, start, rent, dueDay, paymentMethod: method, lmrDeposit: lmr ?? 0, utilities, parking, pets, emailNoticeConsent: consent && !!email,
      ...(older ? { paidThrough: lastPaid, standingChecked: true } : {}) };
    act.addTenancy(t, l);
    onClose();
  };

  if (!state.units.length) return <Drawer title="Add a tenant" onClose={onClose}><p>Add a property and a unit first.</p></Drawer>;

  const footer = <><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" id="tf-save" disabled={!valid} onClick={save}>Save tenant and lease</button></>;
  // A plain function (not a component), so the inputs keep their focus while typing.
  const wrap = (children: React.ReactNode) => (inline
    ? <div className="sheet tenancy-inline">{children}<div className="btn-row tenancy-foot">{footer}</div></div>
    : <Drawer title="Add a tenant" onClose={onClose} footer={footer}>{children}</Drawer>);
  return wrap(
    <>
      <Field label={propertyId ? 'Vacant unit' : 'Unit'} htmlFor="tf-u">
        <select id="tf-u" className="input" value={uId} onChange={(e) => { setUId(e.target.value); const u = state.units.find((x) => x.id === e.target.value); setRent(u?.rent); setLmr(u?.rent); setRoom(u && byRoom(u) ? openRooms(state, u, today)[0] ?? '' : ''); }}>
          {(free.length ? free : state.units).map((u) => <option key={u.id} value={u.id}>{state.properties.find((p) => p.id === u.propertyId)?.nickname} — Unit {u.label}{byRoom(u) ? ` (${openRooms(state, u, today).length} free of ${u.rooms ?? 1} rooms)` : ''}</option>)}
        </select>
      </Field>
      {unit && byRoom(unit) && (rooms.length
        ? <Field label="Which room?"><Seg label="Which room?" value={room} onChange={setRoom} options={rooms.map((r) => ({ id: r, label: r }))} /></Field>
        : <div className="callout warn">Every room in Unit {unit.label} is rented. Add a room in the unit's settings first.</div>)}
      <h3 style={{ margin: '8px 0 4px' }}>Who is on the lease</h3>
      <p className="small soft" style={{ margin: '0 0 12px' }}>{unit && byRoom(unit) ? 'Usually one person per room.' : 'Add everyone who signs: a couple or roommates share one lease and one rent.'} Receipts and reminders go to everyone's email.</p>
      {people.map((p, i) => (
        <fieldset key={i} className="person-fields">
          <legend>{people.length > 1 ? `Person ${i + 1}` : 'Tenant'}{i > 0 && <button type="button" className="btn small ghost" onClick={() => setPeople(people.filter((_, j) => j !== i))} aria-label={`Remove person ${i + 1}`}><Icon name="close" size={14} />Remove</button>}</legend>
          <NameFields id={`tf-n${i}`} value={p.name} onChange={(name) => setPerson(i, { name })} />
          <div className="grid2">
            <Field label="Email" htmlFor={`tf-e${i}`}><input id={`tf-e${i}`} type="email" className="input" value={p.email} onChange={(e) => setPerson(i, { email: e.target.value })} /></Field>
            <Field label="Phone" htmlFor={`tf-p${i}`}><input id={`tf-p${i}`} type="tel" className="input" value={p.phone} onChange={(e) => setPerson(i, { phone: e.target.value })} /></Field>
          </div>
        </fieldset>
      ))}
      <button className="btn small ghost" onClick={() => setPeople([...people, { name: '', email: '', phone: '' }])} style={{ marginBottom: 16 }}><Icon name="plus" size={14} />Add another person</button>
      <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{people.length > 1 ? 'Everyone on the lease agreed' : 'The tenant agreed'} in the lease to receive notices by email<span className="tiny soft" style={{ display: 'block' }}>Stored with the lease as evidence. Without consent, legal notices fall back to print and hand delivery.</span></span>
      </label>
      <h3 style={{ margin: '20px 0 12px' }}>Lease</h3>
      <div className="grid2">
        <Field label="Start date" htmlFor="tf-s"><input id="tf-s" type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Monthly rent" htmlFor="tf-r"><MoneyInput id="tf-r" value={rent} onChange={setRent} /></Field>
        <Field label="Rent due on day" htmlFor="tf-d"><input id="tf-d" type="number" min={1} max={28} className="input" value={dueDay} onChange={(e) => setDueDay(Number(e.target.value) || 1)} /></Field>
        <Field label={<Term def="Ontario allows a deposit of up to one month's rent, applied to the last month. Interest is owed yearly at the guideline rate.">Last month's rent deposit</Term>} htmlFor="tf-lmr"><MoneyInput id="tf-lmr" value={lmr} onChange={setLmr} /></Field>
      </div>
      <Field label="How will they pay?"><Seg label="Method" value={method} onChange={setMethod} options={[{ id: 'etransfer', label: 'e-Transfer' }, { id: 'cheque', label: 'Cheque' }, { id: 'cash', label: 'Cash' }, { id: 'direct-deposit', label: 'Deposit' }]} /></Field>
      <Field label="Utilities arrangement" htmlFor="tf-ut"><input id="tf-ut" className="input" value={utilities} onChange={(e) => setUtilities(e.target.value)} placeholder="Tenant pays hydro; heat and water included" /></Field>
      <div className="btn-row"><label className="check"><input type="checkbox" checked={parking} onChange={(e) => setParking(e.target.checked)} />Parking</label><label className="check"><input type="checkbox" checked={pets} onChange={(e) => setPets(e.target.checked)} />Pets</label></div>
      {older && (
        <div className="sheet standing-q" id="tf-standing">
          <strong>{people[0].name.trim().split(' ')[0] || 'This tenant'} has rented since {fmtPeriod(periodOf(start))}. Are they in good standing?</strong>
          <Seg label="In good standing?" value={standing} onChange={(v) => { setStanding(v); setPaidThrough(''); }} options={[{ id: 'yes', label: 'Yes, all rent is paid' }, { id: 'no', label: 'No, they owe rent' }]} />
          <Field label="Last month they paid rent in full" htmlFor="tf-paid" hint="Rent up to and including this month counts as paid. Keyholder tracks rent from the month after.">
            <select id="tf-paid" className="input" value={lastPaid} onChange={(e) => setPaidThrough(e.target.value)}>
              {standing === 'no' && <option value="" disabled>Choose a month</option>}
              {months.map((m) => <option key={m} value={m}>{fmtPeriod(m)}</option>)}
            </select>
          </Field>
        </div>
      )}
      <p className="small soft">The rent schedule is created from these terms: one charge per month, due on the {dueDay}{dueDay === 1 ? 'st' : 'th'}.</p>
    </>,
  );
}

// =====================================================================================
// Mortgage (Phase 3, PS-2)
// =====================================================================================
export function MortgageForm({ propertyId, mortgage, prefill, onClose }: { propertyId: string; mortgage?: Mortgage; prefill?: Partial<Mortgage>; onClose: () => void }) {
  const { act, today } = useStore();
  const [m, setM] = useState<Mortgage>(() => mortgage ?? { ...newMortgage(propertyId, today), ...prefill });
  return (
    <Drawer title={mortgage ? 'Edit mortgage' : 'Add a mortgage'} onClose={onClose}
      footer={<>
        {mortgage && <button className="btn ghost danger" onClick={() => { act.removeMortgage(mortgage.id); onClose(); }}>Remove</button>}
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!m.lender || !m.principal} onClick={() => { act.saveMortgage(m); onClose(); }}>Save mortgage</button>
      </>}>
      <MortgageFields m={m} onChange={setM} isNew={!mortgage} />
    </Drawer>
  );
}

export function newMortgage(propertyId: string, today: string, balance = 0): Mortgage {
  return { id: uid('m'), propertyId, lender: '', principal: balance, startDate: today, ratePct: 4.5, amortYears: 25, termEnd: addMonths(today, 60), frequency: 'monthly', rateType: 'fixed', termYears: 5, prepayments: [] };
}

const FREQS: { id: string; label: string; freq: MortgageFrequency; accelerated: boolean }[] = [
  { id: 'monthly', label: 'Every month', freq: 'monthly', accelerated: false },
  { id: 'semi-monthly', label: 'Twice a month', freq: 'semi-monthly', accelerated: false },
  { id: 'biweekly', label: 'Every two weeks', freq: 'biweekly', accelerated: false },
  { id: 'acc-biweekly', label: 'Every two weeks, accelerated', freq: 'biweekly', accelerated: true },
  { id: 'weekly', label: 'Every week', freq: 'weekly', accelerated: false },
  { id: 'acc-weekly', label: 'Every week, accelerated', freq: 'weekly', accelerated: true },
];

/** Shared mortgage fields (Mortgage tab and the Gold step). Plain choices, worked-out dates and payments. */
export function MortgageFields({ m, onChange, isNew }: { m: Mortgage; onChange: (m: Mortgage) => void; isNew?: boolean }) {
  const { today } = useStore();
  const [mode, setMode] = useState<'today' | 'renewal'>(isNew ? 'today' : 'renewal');
  const set = (x: Partial<Mortgage>) => {
    const next = { ...m, ...x };
    if (mode === 'renewal' && (x.startDate || x.termYears)) next.termEnd = addMonths(next.startDate, 12 * (next.termYears ?? 5));
    // Accelerated payments are a share of the monthly payment.
    if (next.accelerated) next.paymentOverride = Math.round(mortgagePayment(next.principal, next.ratePct, next.amortYears, 'monthly') / (next.frequency === 'weekly' ? 4 : 2));
    else if ('accelerated' in x || 'frequency' in x) next.paymentOverride = undefined;
    onChange(next);
  };
  const freqId = FREQS.find((f) => f.freq === m.frequency && f.accelerated === !!m.accelerated)?.id ?? 'monthly';
  const computed = m.principal > 0 ? (m.paymentOverride ?? mortgagePayment(m.principal, m.ratePct, m.amortYears, m.frequency)) : 0;
  const extras = m.prepayments ?? [];
  return (
    <>
      <Field label="Which do you know?">
        <Seg label="Starting point" value={mode} onChange={(v) => { setMode(v); if (v === 'today') onChange({ ...m, startDate: today }); }} options={[{ id: 'today', label: 'What I owe today' }, { id: 'renewal', label: 'What I owed at my last renewal' }]} />
      </Field>
      <Field label="Bank or lender" htmlFor="mf-l"><input id="mf-l" className="input" value={m.lender} onChange={(e) => set({ lender: e.target.value })} placeholder="RBC, TD, a credit union…" /></Field>
      <div className="grid2">
        <Field label={mode === 'today' ? 'Amount owed today' : 'Amount owed at renewal'} htmlFor="mf-p" hint="On your mortgage statement or banking app"><MoneyInput id="mf-p" value={m.principal || undefined} onChange={(c) => set({ principal: c ?? 0 })} /></Field>
        {mode === 'renewal'
          ? <Field label="Renewal date" htmlFor="mf-s"><input id="mf-s" type="date" className="input" value={m.startDate} max={today} onChange={(e) => set({ startDate: e.target.value })} /></Field>
          : <Field label="Years left to pay it off" htmlFor="mf-a" hint="Your amortization"><input id="mf-a" type="number" min={1} max={40} className="input" value={m.amortYears} onChange={(e) => set({ amortYears: Number(e.target.value) || 25 })} /></Field>}
        <Field label="Interest rate (%)" htmlFor="mf-r"><input id="mf-r" type="number" step="0.01" className="input mono" value={m.ratePct} onChange={(e) => set({ ratePct: Number(e.target.value) })} /></Field>
        <Field label="Rate type"><Seg label="Rate type" value={m.rateType ?? 'fixed'} onChange={(rateType) => set({ rateType })} options={[{ id: 'fixed', label: 'Fixed' }, { id: 'variable', label: 'Variable' }]} /></Field>
        {mode === 'renewal' && <Field label="Years left to pay it off (at renewal)" htmlFor="mf-a2"><input id="mf-a2" type="number" min={1} max={40} className="input" value={m.amortYears} onChange={(e) => set({ amortYears: Number(e.target.value) || 25 })} /></Field>}
        <Field label="Term length" htmlFor="mf-tl"><select id="mf-tl" className="input" value={m.termYears ?? 5} onChange={(e) => set({ termYears: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 7, 10].map((y) => <option key={y} value={y}>{y} year{y > 1 ? 's' : ''}</option>)}</select></Field>
        <Field label="Next renewal date" htmlFor="mf-t" hint={mode === 'renewal' ? 'Worked out from the term; change it if different' : undefined}><input id="mf-t" type="date" className="input" value={m.termEnd} onChange={(e) => onChange({ ...m, termEnd: e.target.value })} /></Field>
        <Field label="Payments" htmlFor="mf-f">
          <select id="mf-f" className="input" value={freqId} onChange={(e) => { const f = FREQS.find((x) => x.id === e.target.value)!; set({ frequency: f.freq, accelerated: f.accelerated }); }}>
            {FREQS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
        </Field>
      </div>
      {computed > 0 && <p className="small">Each payment: <strong className="mono">{fmt(computed)}</strong>{m.accelerated ? ' (accelerated pays it off years sooner)' : ''}. <button className="linkish" onClick={() => onChange({ ...m, paymentOverride: computed })}>My bank's amount is different</button></p>}
      {m.paymentOverride !== undefined && !m.accelerated && <Field label="Payment from your statement" htmlFor="mf-pay"><MoneyInput id="mf-pay" value={m.paymentOverride} onChange={(c) => onChange({ ...m, paymentOverride: c })} /></Field>}

      <h3 style={{ margin: '16px 0 8px' }}>Extra payments</h3>
      <p className="small soft" style={{ marginTop: 0 }}>Lump sums go straight to what you owe.</p>
      {extras.map((x, i) => (
        <div key={i} className="grid3" style={{ alignItems: 'end' }}>
          <Field label="Date" htmlFor={`px-d-${i}`}><input id={`px-d-${i}`} type="date" className="input" value={x.date} onChange={(e) => onChange({ ...m, prepayments: extras.map((y, j) => (j === i ? { ...y, date: e.target.value } : y)) })} /></Field>
          <Field label="Amount" htmlFor={`px-a-${i}`}><MoneyInput id={`px-a-${i}`} value={x.amount || undefined} onChange={(c) => onChange({ ...m, prepayments: extras.map((y, j) => (j === i ? { ...y, amount: c ?? 0 } : y)) })} /></Field>
          <div className="field"><button className="btn ghost" onClick={() => onChange({ ...m, prepayments: extras.filter((_, j) => j !== i) })}>Remove</button></div>
        </div>
      ))}
      <button className="btn small" onClick={() => onChange({ ...m, prepayments: [...extras, { date: today, amount: 0 }] })}><Icon name="plus" size={14} />Add an extra payment</button>

      <h3 style={{ margin: '20px 0 8px' }}>Background <span className="small soft">(optional)</span></h3>
      <div className="grid3">
        <Field label="Original amount borrowed" htmlFor="mf-oa"><MoneyInput id="mf-oa" value={m.originalAmount} onChange={(c) => onChange({ ...m, originalAmount: c })} /></Field>
        <Field label="When you first got it" htmlFor="mf-od"><input id="mf-od" type="date" className="input" value={m.originalDate ?? ''} onChange={(e) => onChange({ ...m, originalDate: e.target.value || undefined })} /></Field>
        <Field label="Mortgage insurance" htmlFor="mf-ins"><select id="mf-ins" className="input" value={m.insurer ?? 'None'} onChange={(e) => onChange({ ...m, insurer: e.target.value })}>{['None', 'CMHC', 'Sagen', 'Canada Guaranty'].map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
    </>
  );
}

// =====================================================================================
// Valuation entries (Phase 2)
// =====================================================================================
export function OwnerEstimateForm({ propertyId, onClose }: { propertyId: string; onClose: () => void }) {
  const { act, today } = useStore();
  const [likely, setLikely] = useState<number | undefined>();
  const [low, setLow] = useState<number | undefined>();
  const [high, setHigh] = useState<number | undefined>();
  const [source, setSource] = useState<Valuation['source']>('owner');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  return (
    <Drawer title="Your own estimate" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" id="oe-save" disabled={!likely} onClick={() => {
      if (!likely) return;
      act.addValuation({ propertyId, date, source, likely, low: low ?? Math.round(likely * 0.95), high: high ?? Math.round(likely * 1.05), confidence: source === 'assessment' ? 'medium' : 'low', note: note || undefined });
      onClose();
    }}>Save to history</button></>}>
      <p className="soft" style={{ marginTop: 0 }}>What you think the property is worth today, for example from a recent appraisal. Keyholder uses your latest estimate instead of what you paid.</p>
      <Field label="Where is this number from?"><Seg label="Source" value={source} onChange={setSource} options={[{ id: 'owner', label: 'My estimate' }, { id: 'assessment', label: 'Appraisal' }]} /></Field>
      <Field label="What it is worth" htmlFor="oe-l"><MoneyInput id="oe-l" value={likely} onChange={setLikely} /></Field>
      <div className="grid2">
        <Field label="Low (optional)" htmlFor="oe-lo"><MoneyInput id="oe-lo" value={low} onChange={setLow} /></Field>
        <Field label="High (optional)" htmlFor="oe-hi"><MoneyInput id="oe-hi" value={high} onChange={setHigh} /></Field>
      </div>
      <Field label="As of" htmlFor="oe-d"><input id="oe-d" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field label="Note" htmlFor="oe-n"><input id="oe-n" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bank appraisal at refinance…" /></Field>
      <p className="small soft">Each estimate is kept with its date. Remove one any time on the Value tab.</p>
    </Drawer>
  );
}

