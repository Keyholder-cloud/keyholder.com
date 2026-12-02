import { useState } from 'react';
import { useStore } from '../data/store';
import type { IncomeKind, Lease, PayMethod } from '../data/types';
import { DOC_ACCEPT, saveBillFile } from '../data/docs';
import { BILL_TYPES, billLabel, billLeft, openBills } from '../lib/bills';
import { leaseBalance } from '../lib/finance';
import { fmt } from '../lib/money';
import { addMonths, fmtDate, fmtPeriod, periodOf } from '../lib/dates';
import { Drawer, Field, MoneyInput } from './ui';
import { Icon } from './Icon';
import { ResendReceipt } from './More';

// Money from a tenant that is not rent but a bill: one of the bills sent to them (Outstanding balance), or a
// usual kind (hydro, water, parking…). It is other income with its own receipt, and a copy of the bill can go with it.

/** `include`: earlier payments toward the same bill (separate transfers), grouped with this one under one receipt. */
export type BillChoice = { pick: string; label: string; fileId?: string; fileName?: string; include?: string[] };
export const emptyChoice = (): BillChoice => ({ pick: '', label: '', include: [] });

/** Bill payments from this tenant in the last six months that are not grouped yet (could be part of the same bill). */
export function earlierBillPayments(state: ReturnType<typeof useStore>['state'], leaseId: string, today: string) {
  const since = addMonths(today, -6);
  return (state.income ?? []).filter((i) => i.leaseId === leaseId && !i.voided && i.kind !== 'deposit' && !i.groupId && i.date >= since).sort((a, b) => b.date.localeCompare(a.date));
}

/** Pick the bill (open bills first, then the usual kinds), its words, and a copy of it (photo or PDF). */
export function BillPayFields({ lease, value, onChange, idp = 'bp' }: { lease: Lease; value: BillChoice; onChange: (v: BillChoice) => void; idp?: string }) {
  const { state, today } = useStore();
  const open = openBills(state, lease.id);
  const earlier = earlierBillPayments(state, lease.id, today);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = (p: string) => {
    const m = open.find((x) => `bill:${x.id}` === p);
    const t = BILL_TYPES.find((x) => `type:${x.label}` === p);
    onChange({ ...value, pick: p, label: m ? billLabel(m) : t ? (t.label === 'Other' ? '' : `${t.label}, ${fmtPeriod(periodOf(today))}`) : '' });
  };
  return (
    <div className="bill-pay" id={`${idp}-fields`}>
      <Field label="Which bill?" htmlFor={`${idp}-pick`}>
        <select id={`${idp}-pick`} className="input" value={value.pick} onChange={(e) => pick(e.target.value)}>
          <option value="">Choose…</option>
          {open.length > 0 && <optgroup label="Bills you sent">{open.map((m) => <option key={m.id} value={`bill:${m.id}`}>{`Bill ${m.bill!.number} · ${fmt(billLeft(m))} left`}</option>)}</optgroup>}
          <optgroup label="Other bills">{BILL_TYPES.map((t) => <option key={t.label} value={`type:${t.label}`}>{t.label}</option>)}</optgroup>
        </select>
      </Field>
      {value.pick && <Field label="What it was for" htmlFor={`${idp}-label`}><input id={`${idp}-label`} className="input" value={value.label} onChange={(e) => onChange({ ...value, label: e.target.value })} placeholder="e.g. Hydro, November (your share)" maxLength={120} /></Field>}
      {value.pick && (
        <div className="field">
          <span className="label">A copy of the bill (optional)</span>
          <label className={`apply-drop${value.fileId ? ' done' : ''}`} htmlFor={`${idp}-file`}>
            <Icon name={value.fileId ? 'check' : 'camera'} size={18} />
            <span>{busy ? 'Saving…' : value.fileId ? value.fileName ?? 'Bill added' : 'Take a photo, or choose a PDF or Excel file'}</span>
            {value.fileId && <button type="button" className="btn ghost small" onClick={(e) => { e.preventDefault(); onChange({ ...value, fileId: undefined, fileName: undefined }); }}>Remove</button>}
          </label>
          <input id={`${idp}-file`} className="apply-file" type="file" accept={DOC_ACCEPT} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            setErr(''); setBusy(true);
            try { onChange({ ...value, fileId: await saveBillFile(f), fileName: f.name }); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
          }} />
          <span className="tiny soft">Kept with the payment, and sent to the tenant with their receipt.</span>
          {err && <span className="small acct-error" role="alert">{err}</span>}
        </div>
      )}
      {value.pick && earlier.length > 0 && (
        <div className="field" id={`${idp}-also`}>
          <span className="label">Also paid toward this bill?</span>
          {earlier.map((i) => (
            <label key={i.id} className="check"><input type="checkbox" checked={(value.include ?? []).includes(i.id)} onChange={(e) => onChange({ ...value, include: e.target.checked ? [...(value.include ?? []), i.id] : (value.include ?? []).filter((x) => x !== i.id) })} />
              {fmt(i.amount)} on {fmtDate(i.date)} · {i.label}</label>
          ))}
          <span className="tiny soft">Ticked payments join this bill: one receipt for the total, listing each transfer.</span>
        </div>
      )}
    </div>
  );
}

/** Records the bill payment: other income (its receipt is made), and the sent bill marked paid. Returns the income id. */
export function useRecordBill() {
  const { state, act } = useStore();
  return (lease: Lease, v: BillChoice, amount: number, date: string, method: PayMethod, extra: { fromPaymentId?: string; txnId?: string; source?: 'manual' | 'bank' | 'statement' } = {}) => {
    const billId = v.pick.startsWith('bill:') ? v.pick.slice(5) : undefined;
    const type = BILL_TYPES.find((t) => `type:${t.label}` === v.pick);
    const kind: IncomeKind = billId ? 'bill' : type?.kind ?? 'other';
    const propertyId = state.units.find((u) => u.id === lease.unitId)?.propertyId;
    const id = act.logIncome({ kind, label: v.label.trim() || type?.label || 'Bill', amount, date, method, leaseId: lease.id, propertyId, source: extra.source ?? 'manual',
      ...(billId ? { billMessageId: billId } : {}), ...(v.fileId ? { fileId: v.fileId } : {}), ...(extra.fromPaymentId ? { fromPaymentId: extra.fromPaymentId } : {}), ...(extra.txnId ? { txnId: extra.txnId } : {}) });
    const include = (v.include ?? []).filter((x) => x !== id);
    const more = include.reduce((a, x) => a + ((state.income ?? []).find((i) => i.id === x)?.amount ?? 0), 0);
    if (include.length) act.groupBillPayments(id, include, v.label.trim() || type?.label || 'Bill', v.fileId);
    if (billId) act.markBillPaid(billId, id, amount + more);
    return id;
  };
}

/** The tenant paid more than the rent and it shows as a credit: apply some or all of it to a bill. */
export function ApplyCreditDrawer({ lease, onClose }: { lease: Lease; onClose: () => void }) {
  const { state, act, today } = useStore();
  const credit = Math.max(0, -leaseBalance(lease, state.payments, today));
  const [v, setV] = useState<BillChoice>(emptyChoice);
  const firstOpen = openBills(state, lease.id)[0];
  const [amount, setAmount] = useState<number | undefined>(credit);
  const [done, setDone] = useState<string | null>(null);
  const record = useRecordBill();
  const chosen = v.pick.startsWith('bill:') ? openBills(state, lease.id).find((m) => `bill:${m.id}` === v.pick) : undefined;
  const ok = !!amount && amount > 0 && amount <= credit && !!v.pick && !!v.label.trim();
  const apply = () => {
    if (!ok) return;
    const from = act.takeFromCredit(lease.id, amount!);
    setDone(record(lease, v, amount!, from?.date ?? today, from?.method ?? 'etransfer', { fromPaymentId: from?.paymentId }));
  };
  const receipt = done ? state.receipts.find((r) => r.incomeId === done && r.status !== 'superseded') : undefined;
  return (
    <Drawer title="Apply credit to a bill" onClose={onClose}
      footer={done ? <button className="btn primary" onClick={onClose}>Done</button> : <><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" id="credit-apply" disabled={!ok} onClick={apply}>Apply {amount ? fmt(amount) : ''}</button></>}>
      {done ? (
        <div id="credit-done">
          <p className="callout pine" role="status" style={{ marginTop: 0 }}><Icon name="check" size={16} /> {fmt(amount ?? 0)} is now recorded as payment for {v.label || 'the bill'}, not as rent.{(v.include ?? []).length ? ` With the earlier payment${(v.include ?? []).length > 1 ? 's' : ''}, the bill total is ${fmt((amount ?? 0) + (v.include ?? []).reduce((a, x) => a + ((state.income ?? []).find((i) => i.id === x)?.amount ?? 0), 0))}: one receipt covers it.` : ''}{chosen && billLeft(state.messages.find((m) => m.id === chosen.id)!) <= 0 ? ` Bill ${chosen.bill!.number} is paid.` : ''}</p>
          {receipt && <div className="mrp-receipt"><span><Icon name="receipt" size={16} /> Receipt #{receipt.number}{receipt.status === 'sent' ? ' · sent to the tenant' : ' · ready to send'}</span><ResendReceipt receiptId={receipt.id} label={receipt.status === 'sent' ? 'Resend' : 'Send receipt'} primary={receipt.status !== 'sent'} /></div>}
        </div>
      ) : credit <= 0 ? <p className="soft">There is no credit on this tenant's account.</p> : (
        <>
          <p className="callout" id="credit-have" style={{ marginTop: 0 }}><Icon name="cash" size={16} /> Credit on the account: <strong>{fmt(credit)}</strong>. This is rent paid beyond what is owed. If it was for a bill, apply it here: it becomes other income for that bill, with its own receipt.</p>
          <BillPayFields lease={lease} value={v} onChange={(x) => { setV(x); const m = openBills(state, lease.id).find((b) => `bill:${b.id}` === x.pick); if (m) setAmount(Math.min(credit, billLeft(m))); }} idp="cr" />
          <Field label="Amount to apply" htmlFor="cr-amt" hint={amount && amount > credit ? `More than the credit (${fmt(credit)})` : undefined}><MoneyInput id="cr-amt" value={amount} onChange={setAmount} /></Field>
          {firstOpen && !v.pick && <p className="small soft">Open bill: Bill {firstOpen.bill!.number}, {fmt(billLeft(firstOpen))} left.</p>}
        </>
      )}
    </Drawer>
  );
}

/** Change what a payment (not rent) was for, or its copy of the bill. A grouped bill changes as one. */
export function EditIncomeDrawer({ incomeId, onClose }: { incomeId: string; onClose: () => void }) {
  const { state, act } = useStore();
  const inc = (state.income ?? []).find((i) => i.id === incomeId);
  const [label, setLabel] = useState(inc?.label ?? '');
  const [file, setFile] = useState<{ id?: string; name?: string } | null>(inc?.fileId ? { id: inc.fileId, name: 'Bill added' } : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!inc) return null;
  const group = inc.groupId ? (state.income ?? []).filter((x) => x.groupId === inc.groupId && !x.voided) : [inc];
  const save = () => { act.updateIncome(inc.id, { label: label.trim(), fileId: file?.id ? (file.id === inc.fileId ? undefined : file.id) : (inc.fileId ? null : undefined) }); onClose(); };
  return (
    <Drawer title="Edit payment" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" id="inc-save" disabled={label.trim().length < 2 || busy} onClick={save}>Save</button></>}>
      <p className="small soft" style={{ marginTop: 0 }}>{group.length > 1 ? `One bill paid in ${group.length} transfers: ${group.map((x) => fmt(x.amount)).join(' + ')} = ${fmt(group.reduce((a, x) => a + x.amount, 0))}.` : `${fmt(inc.amount)} received.`} The amount and date stay as they are.</p>
      <Field label="What it was for" htmlFor="inc-label"><input id="inc-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} /></Field>
      <div className="field">
        <span className="label">A copy of the bill</span>
        <label className={`apply-drop${file?.id ? ' done' : ''}`} htmlFor="inc-file">
          <Icon name={file?.id ? 'check' : 'camera'} size={18} /><span>{busy ? 'Saving…' : file?.id ? file.name ?? 'Bill added' : 'Take a photo, or choose a PDF or Excel file'}</span>
          {file?.id && <button type="button" className="btn ghost small" onClick={(e) => { e.preventDefault(); setFile(null); }}>Remove</button>}
        </label>
        <input id="inc-file" className="apply-file" type="file" accept={DOC_ACCEPT} onChange={async (e) => {
          const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
          setErr(''); setBusy(true);
          try { setFile({ id: await saveBillFile(f), name: f.name }); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
        }} />
        {err && <span className="small acct-error" role="alert">{err}</span>}
      </div>
      <p className="tiny soft">The receipt shows the new words the next time you send it.</p>
    </Drawer>
  );
}

/** Bill payments recorded for a lease (not linked to a bill you sent), one line per bill: grouped transfers together. */
export function billPaymentGroups(state: ReturnType<typeof useStore>['state'], leaseId: string) {
  const mine = (state.income ?? []).filter((i) => i.leaseId === leaseId && !i.voided && i.kind !== 'deposit' && !i.billMessageId);
  const heads = mine.filter((i) => !i.groupId || i.groupId === i.id);
  return heads.map((h) => { const parts = h.groupId ? mine.filter((x) => x.groupId === h.id) : [h]; return { head: h, parts, total: parts.reduce((a, x) => a + x.amount, 0) }; })
    .sort((a, b) => b.head.date.localeCompare(a.head.date));
}
