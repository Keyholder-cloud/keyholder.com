import { useState } from 'react';
import { uid, useStore } from '../data/store';
import type { IncomeKind, Lease, LeaseCharge, PayMethod } from '../data/types';
import { chargesTotal } from '../lib/finance';
import { fmt } from '../lib/money';
import { Drawer, Field, MoneyInput, Seg } from './ui';
import { Icon } from './Icon';
import { leaseDocOf } from './Lease';
import { fmtDate } from '../lib/dates';

// Edit lease details for a tenant already in place: how they pay, the deposit, what is included, and fixed monthly
// charges paid with the rent (utilities, parking…). The rent itself changes with Raise rent (notice rules apply).

const CHARGE_KINDS: { label: string; kind: IncomeKind }[] = [
  { label: 'Utilities', kind: 'bill' }, { label: 'Hydro', kind: 'bill' }, { label: 'Water', kind: 'bill' }, { label: 'Gas', kind: 'bill' },
  { label: 'Internet', kind: 'bill' }, { label: 'Parking', kind: 'parking' }, { label: 'Laundry', kind: 'laundry' }, { label: 'Storage', kind: 'storage' }, { label: 'Other', kind: 'other' },
];

export function LeaseDetailsDrawer({ lease, onClose, onResign }: { lease: Lease; onClose: () => void; onResign?: () => void }) {
  const { state, act, today } = useStore();
  // A signed lease is an agreement: changing its terms means both sign again (a new lease or a signed amendment).
  const doc = leaseDocOf(state, lease.id);
  const signed = doc?.status === 'signed';
  const out = !signed && !!doc?.signing;
  const [method, setMethod] = useState<PayMethod>(lease.paymentMethod);
  const [lmr, setLmr] = useState<number | undefined>(lease.lmrDeposit || undefined);
  const [utilities, setUtilities] = useState(lease.utilities ?? '');
  const [parking, setParking] = useState(!!lease.parking);
  const [pets, setPets] = useState(!!lease.pets);
  const [charges, setCharges] = useState<(Omit<LeaseCharge, 'amount'> & { amount?: number })[]>(lease.charges ?? []);
  const set = (i: number, c: Partial<LeaseCharge>) => setCharges((x) => x.map((y, j) => (j === i ? { ...y, ...c } : y)));
  const clean = charges.filter((c) => c.label.trim() && (c.amount ?? 0) > 0).map((c) => ({ ...c, label: c.label.trim(), amount: c.amount! }));
  const ok = charges.every((c) => (c.label.trim() && (c.amount ?? 0) > 0) || (!c.label.trim() && !c.amount));
  // New charges: already part of the rent you entered (split out: rent goes down, every month stays the same total),
  // or on top of the rent from this month.
  const fresh = clean.filter((c) => !(lease.charges ?? []).some((o) => o.id === c.id));
  const freshTotal = fresh.reduce((a, c) => a + c.amount, 0);
  const [included, setIncluded] = useState(true);
  const splitOut = fresh.length > 0 && included && freshTotal < lease.rent;
  const rent = splitOut ? lease.rent - freshTotal : lease.rent;
  const final = clean.map((c) => (fresh.includes(c) ? (splitOut ? { ...c, from: undefined } : { ...c, from: today.slice(0, 7) }) : c));
  const save = () => {
    act.saveLease({ ...lease, rent, paymentMethod: method, lmrDeposit: lmr ?? 0, utilities: utilities.trim(), parking, pets, ...(final.length ? { charges: final } : { charges: undefined }) });
    onClose();
    // Signed (or out for signing): go straight to the lease, to prepare it again with the new terms.
    if (signed || out) onResign?.();
  };
  const total = rent + chargesTotal({ charges: clean });
  return (
    <Drawer title="Edit lease details" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" id="ld-save" disabled={!ok} onClick={save}>{signed || out ? 'Save and prepare to re-sign' : 'Save'}</button></>}>
      {signed && <p className="callout warn" id="ld-signed" role="note"><Icon name="alert" size={16} /> <span><strong>This lease is signed{doc?.tenantSignedOn ? ` (${fmtDate(doc.tenantSignedOn)})` : ''}.</strong> Changing its terms means the lease has to be signed again: prepare it with the new terms and send it to {lease.room ? 'the tenant' : 'everyone on the lease'} to sign. Until then, the signed lease is what applies.</span></p>}
      {out && <p className="callout warn" id="ld-out" role="note"><Icon name="alert" size={16} /> <span><strong>This lease is out for signing.</strong> Changes here are not in the copy being signed: prepare it again so they sign the new terms.</span></p>}
      {!doc?.official && !doc?.signing && <p className="small soft" id="ld-unsigned" style={{ marginTop: 0 }}>No lease has been signed in Keyholder yet, so you can change these freely.</p>}
      <p className="small soft" style={{ marginTop: 0 }}>Rent is {fmt(lease.rent)} a month. To change it, use Raise rent (it needs written notice).</p>
      <Field label="Paid by"><Seg label="How rent is paid" value={method} onChange={setMethod} options={[{ id: 'etransfer', label: 'e-Transfer' }, { id: 'cheque', label: 'Cheque' }, { id: 'cash', label: 'Cash' }, { id: 'direct-deposit', label: 'Deposit' }]} /></Field>
      <div className="grid2">
        <Field label="Last month's rent deposit" htmlFor="ld-lmr"><MoneyInput id="ld-lmr" value={lmr} onChange={setLmr} /></Field>
        <Field label="Utilities (what's included)" htmlFor="ld-util"><input id="ld-util" className="input" value={utilities} onChange={(e) => setUtilities(e.target.value)} placeholder="e.g. Tenant pays hydro" maxLength={120} /></Field>
      </div>
      <div className="btn-row" style={{ gap: 16, margin: '4px 0 12px' }}>
        <label className="check"><input type="checkbox" checked={parking} onChange={(e) => setParking(e.target.checked)} /> Parking</label>
        <label className="check"><input type="checkbox" checked={pets} onChange={(e) => setPets(e.target.checked)} /> Pets</label>
      </div>

      <div className="field" id="ld-charges">
        <span className="label">Fixed monthly charges</span>
        <span className="hint">A set amount paid with the rent every month, like utilities or parking. The amount due becomes rent plus these. Payments go to rent first, then to these, and they show on Income → Bills and in your taxes.</span>
        <ul className="bill-lines">
          {charges.map((c, i) => (
            <li key={c.id} className="bill-extra">
              <select className="input" aria-label="What the charge is for" value={CHARGE_KINDS.some((k) => k.label === c.label) ? c.label : 'Other'}
                onChange={(e) => { const k = CHARGE_KINDS.find((x) => x.label === e.target.value)!; set(i, { label: k.label === 'Other' ? '' : k.label, kind: k.kind }); }}>
                {CHARGE_KINDS.map((k) => <option key={k.label}>{k.label}</option>)}
              </select>
              {!CHARGE_KINDS.some((k) => k.label === c.label && k.label !== 'Other') && <input className="input" aria-label="Name of the charge" placeholder="e.g. Snow removal" value={c.label} onChange={(e) => set(i, { label: e.target.value })} />}
              <MoneyInput id={`ld-amt-${i}`} value={c.amount} onChange={(v) => set(i, { amount: v })} placeholder="0.00" />
              <button type="button" className="btn ghost small" aria-label="Remove" onClick={() => setCharges((x) => x.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
            </li>
          ))}
        </ul>
        <div><button type="button" className="btn small" id="ld-add-charge" onClick={() => setCharges((x) => [...x, { id: uid('chg'), label: 'Utilities', kind: 'bill', amount: undefined }])}><Icon name="plus" size={14} />Add a monthly charge</button></div>
        {fresh.length > 0 && (
          <div className="choices two" role="radiogroup" id="ld-included" style={{ marginTop: 10 }}>
            <button type="button" role="radio" className="choice" aria-checked={included} onClick={() => setIncluded(true)} disabled={freshTotal >= lease.rent}>
              <span className="t">Already in the rent</span><span className="s">The {fmt(lease.rent)} I entered includes it: rent becomes {fmt(Math.max(0, lease.rent - freshTotal))}, the monthly total stays {fmt(lease.rent)}</span>
            </button>
            <button type="button" role="radio" className="choice" aria-checked={!included} onClick={() => setIncluded(false)}>
              <span className="t">On top of the rent</span><span className="s">Starts this month: the tenant pays {fmt(lease.rent + freshTotal)} a month</span>
            </button>
          </div>
        )}
        {clean.length > 0 && <p className="small" id="ld-total" style={{ margin: '10px 0 0' }}>Due each month: <strong>{fmt(total)}</strong> ({fmt(rent)} rent + {clean.map((c) => `${fmt(c.amount)} ${c.label.toLowerCase()}`).join(' + ')})</p>}
        <p className="tiny soft" style={{ marginBottom: 0 }}>In Ontario, a fixed charge written into the lease counts as rent: rent increases and an N4 include it.</p>
      </div>
    </Drawer>
  );
}
