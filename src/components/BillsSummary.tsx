import { useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../data/store';
import type { Message, Receipt } from '../data/types';
import { billRows, billTotals, type BillRow } from '../lib/billSummary';
import { fmtDate } from '../lib/dates';
import { fmt } from '../lib/money';
import { ReceiptLetter } from './domain';
import { Icon } from './Icon';
import { ViewMessage } from './Notify';
import { Drawer, Empty, Stamp, embedded } from './ui';

// Income → Bills: every bill tenants were asked to pay and every bill payment, filtered by tenant, year and status.

type Status = 'all' | 'owed' | 'paid';

export function BillsSummary({ onRequest }: { onRequest: () => void }) {
  const { state, today } = useStore();
  const loc = useLocation();
  const all = useMemo(() => billRows(state, today), [state, today]);
  const [tenant, setTenant] = useState(new URLSearchParams(loc.search).get('tenant') ?? '');
  const years = [...new Set(all.map((r) => r.date.slice(0, 4)))].sort().reverse();
  const [year, setYear] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [viewMsg, setViewMsg] = useState<Message | null>(null);
  const [viewRcpt, setViewRcpt] = useState<Receipt | null>(null);
  const rows = all.filter((r) => (!tenant || r.tenantId === tenant) && (!year || r.date.startsWith(year))
    && (status === 'all' || (status === 'owed' ? r.owed > 0 : r.status === 'Paid')));
  const t = billTotals(rows);
  const tenants = [...new Map(all.map((r) => [r.tenantId, r.tenant])).entries()].filter(([id]) => id).sort((a, b) => a[1].localeCompare(b[1]));
  const view = (r: BillRow) => {
    if (r.messageId) { const m = state.messages.find((x) => x.id === r.messageId); if (m) setViewMsg(m); return; }
    const rc = state.receipts.find((x) => x.incomeId === r.incomeId && x.status !== 'superseded'); if (rc) setViewRcpt(rc);
  };
  const download = () => {
    const out = [['Date', 'Tenant', 'Rental', 'For', 'Type', 'Period', 'Amount', 'Paid', 'Owed', 'Status'],
      ...rows.map((r) => [r.date, r.tenant, r.place, r.what, r.type, r.period ? `${r.period.from} to ${r.period.to}` : '', (r.amount / 100).toFixed(2), (r.paid / 100).toFixed(2), (r.owed / 100).toFixed(2), r.status])];
    const blob = new Blob([out.map((x) => x.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `keyholder-bills-${year || 'all'}-${today}.csv`; a.click();
  };
  return (
    <section id="bills-summary">
      <div className="bills-filters">
        <select className="input" id="bills-tenant" aria-label="Tenant" value={tenant} onChange={(e) => setTenant(e.target.value)}>
          <option value="">All tenants</option>{tenants.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <select className="input" id="bills-year" aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}>
          <option value="">All years</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="seg" role="radiogroup" aria-label="Status" id="bills-status">
          {([['all', 'All'], ['owed', 'Owed'], ['paid', 'Paid']] as const).map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={status === id} onClick={() => setStatus(id)}>{label}</button>)}
        </div>
        <span className="bills-tools">
          <button className="btn" id="bills-download" onClick={download} disabled={embedded || !rows.length}><Icon name="download" size={16} />Spreadsheet</button>
          <button className="btn primary" id="bills-request" onClick={onRequest}><Icon name="cash" size={16} />Request payment</button>
        </span>
      </div>
      <div className="bills-totals" id="bills-totals">
        <div><span>Owed</span><strong className={t.owed ? 'urgent' : undefined}>{fmt(t.owed)}</strong></div>
        <div><span>Paid</span><strong>{fmt(t.paid)}</strong></div>
        <div><span>Total billed</span><strong>{fmt(t.billed)}</strong></div>
      </div>
      {!rows.length ? <div className="sheet"><Empty title={all.length ? 'No bills match these filters.' : 'No bills yet.'}>{!all.length && <p className="small soft">Use Request payment to send a tenant a bill: a utility share, parking, an NSF charge…</p>}</Empty></div> : (
        <ul className="sheet bill-rows" id="bills-list">
          {rows.map((r) => (
            <li key={r.id} className="bill-row bills-row">
              <span className="bill-what"><span className="title" title={r.what}>{r.what}</span><span className="tiny soft">{r.tenant} · {r.place}{r.period ? ` · ${fmtDate(r.period.from)} to ${fmtDate(r.period.to)}` : ''}</span></span>
              <span className="bill-when small soft">{r.source === 'request' ? `Sent ${fmtDate(r.date)}` : `Paid ${fmtDate(r.date)}`}</span>
              <span className="bill-amt"><strong>{fmt(r.amount)}</strong>{r.owed > 0 && r.paid > 0 && <span className="tiny soft">{fmt(r.owed)} owed</span>}</span>
              <span className="bill-act"><Stamp kind={r.status === 'Paid' ? 'paid' : r.status === 'Part paid' ? 'partial' : 'due'}>{r.status}</Stamp>
                {r.source !== 'charge' ? <button className="btn small ghost" onClick={() => view(r)}><Icon name="paper" size={14} />View</button> : <span className="tiny soft" title="A fixed monthly charge, paid with the rent">With rent</span>}</span>
            </li>
          ))}
        </ul>
      )}
      {viewMsg && <ViewMessage m={viewMsg} onClose={() => setViewMsg(null)} />}
      {viewRcpt && <Drawer title={`Receipt #${viewRcpt.number}`} onClose={() => setViewRcpt(null)} wide><ReceiptLetter receipt={viewRcpt} /></Drawer>}
    </section>
  );
}
