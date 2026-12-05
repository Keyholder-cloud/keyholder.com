import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { uid, useStore } from '../data/store';
import { currentLimits } from '../data/api';
import { PLAN_NAME, planFor, usage } from '../data/plans';
import { planImport, portfolioRows, readUpload, workbook, type ImportPlan } from '../lib/portfolioSheet';
import { fmt } from '../lib/money';
import { fmtDate, fmtPeriod } from '../lib/dates';
import { useUpgrade } from './Billing';
import { Drawer, embedded } from './ui';
import { Icon } from './Icon';
import type { MenuItem } from './FloatMenu';

// Rentals → Spreadsheet: download a blank template or your portfolio, or upload a filled-in one. An upload is
// checked first: what is added, what changes, and which rows are skipped and why. Import saves it as one change.

const save = (bytes: Uint8Array, name: string) => {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};

export function useSpreadsheet(): [MenuItem[], React.ReactNode, () => void] {
  const { state, today } = useStore();
  const loc = useLocation();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const template = async () => save(await workbook({}, true), 'keyholder-import-template.xlsx');
  const portfolio = async () => save(await workbook(portfolioRows(state), false), `keyholder-portfolio-${today}.xlsx`);
  // From Home or search (?do=import|template|portfolio), also when this page is already open.
  useEffect(() => {
    const q = new URLSearchParams(loc.search); const d = q.get('do');
    if (d !== 'import' && d !== 'template' && d !== 'portfolio') return;
    if (d === 'import') setOpen(true); else if (d === 'template') void template(); else void portfolio();
    q.delete('do'); nav({ pathname: loc.pathname, search: q.toString() ? `?${q}` : '' }, { replace: true });
  }, [loc.search]); // eslint-disable-line react-hooks/exhaustive-deps
  const items: MenuItem[] = [
    { label: 'Upload a spreadsheet', icon: 'download', onClick: () => setOpen(true) },
    { label: 'Download blank template', icon: 'paper', onClick: embedded ? undefined : () => void template() },
    { label: 'Download my portfolio', icon: 'print', onClick: embedded ? undefined : () => void portfolio() },
  ];
  return [items, open ? <ImportDrawer onClose={() => setOpen(false)} onTemplate={() => void template()} onPortfolio={() => void portfolio()} /> : null, () => setOpen(true)];
}

function ImportDrawer({ onClose, onTemplate, onPortfolio }: { onClose: () => void; onTemplate: () => void; onPortfolio: () => void }) {
  const { state, act, today } = useStore();
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [upgrade, upgradeDrawer] = useUpgrade();
  const read = async (f?: File) => {
    if (!f) return;
    setBusy(true); setErr(''); setName(f.name);
    try {
      if (!/\.(xlsx|csv)$/i.test(f.name)) throw new Error('Use the Keyholder template: an Excel file (.xlsx), or one sheet saved as .csv.');
      const sheets = await readUpload(f);
      setPlan(planImport(state, sheets, { today, limits: currentLimits(), uid }));
    } catch (x) { setErr((x as Error).message || 'That file could not be read.'); setPlan(null); } finally { setBusy(false); }
  };
  // The plan that covers the units after this import (more properties on Free means Plus at least).
  const need = plan?.overLimit ? planFor(usage(state).units + (plan.units.filter((x) => x.isNew).length || 1)) : 'plus';
  const count = plan ? plan.properties.length + plan.units.length + plan.tenancies.length + plan.payments.length : 0;
  const go = () => { if (plan && count && !plan.overLimit) { act.importPortfolio(plan); onClose(); } };
  const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
  return (
    <Drawer title="Import from a spreadsheet" onClose={onClose} wide
      footer={<>
        {/* Everything already in Keyholder, in the template's layout: to keep a copy, or to edit and upload again. */}
        <button type="button" className="btn ghost" id="imp-portfolio" style={{ marginRight: 'auto' }} disabled={embedded} onClick={onPortfolio} title="Your properties, units, tenants and rent received, as an Excel file"><Icon name="print" size={16} />Download my current portfolio</button>
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        {plan && <button className="btn primary" id="imp-go" disabled={!count || !!plan.overLimit} onClick={go}><Icon name="check" size={16} />Import {count ? n(count, 'change') : ''}</button>}</>}>
      {!plan && (
        <>
          <p style={{ marginTop: 0 }}>Add your properties, units, tenants and the rent you have received, all at once.</p>
          <ol className="imp-steps">
            <li><strong>Download the template</strong> and fill it in: columns marked * are required. <button type="button" className="btn small" id="imp-template" onClick={onTemplate} disabled={embedded}><Icon name="paper" size={14} />Download blank template</button></li>
            <li><strong>Upload it here.</strong> You will see everything before it is saved.</li>
          </ol>
          <label className={`apply-drop${busy ? ' done' : ''}`} htmlFor="imp-file"><Icon name="download" size={18} /><span>{busy ? 'Reading…' : 'Choose your spreadsheet (.xlsx or .csv)'}</span></label>
          <input id="imp-file" className="apply-file" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void read(f); }} />
          {err && <p className="callout warn" role="alert">{err}</p>}
          <p className="tiny soft">Rows only add or update: nothing you already have is deleted, and nothing is sent to your tenants. Matching is by property nickname, unit, and the tenant's name.</p>
        </>
      )}
      {plan && (
        <div id="imp-review">
          <p className="small soft" style={{ marginTop: 0 }}><Icon name="paper" size={14} /> {name} · <button type="button" className="linkish" onClick={() => setPlan(null)}>Choose another file</button></p>
          {plan.overLimit && (
            <div className="callout warn" id="imp-limit" role="alert">
              <p style={{ margin: 0 }}><strong>This would bring you to {plan.overLimit.after} {plan.overLimit.what}.</strong> Your plan has up to {plan.overLimit.allowed} (you have {plan.overLimit.have}). Nothing was imported. Upgrade to {PLAN_NAME[need]}, or remove {plan.overLimit.what} from the sheet, then upload again.</p>
              <button className="btn small" style={{ marginTop: 8 }} onClick={() => upgrade(`${plan.overLimit!.after} ${plan.overLimit!.what}`, need)}>Upgrade to {PLAN_NAME[need]}</button>
            </div>
          )}
          {plan.emptyFile && <p className="callout warn" id="imp-empty">Nothing to import: the sheets are empty, or this is not the Keyholder template. Download the template and fill it in.</p>}
          {!plan.emptyFile && !count && !plan.skipped.length && <p className="callout" id="imp-same">Everything in this file is already in Keyholder. Nothing to change.</p>}
          <div className="imp-totals" id="imp-totals">
            <div><strong>{plan.properties.length}</strong><span>properties</span></div>
            <div><strong>{plan.units.length}</strong><span>units</span></div>
            <div><strong>{plan.tenancies.length}</strong><span>tenants</span></div>
            <div><strong>{plan.payments.length}</strong><span>payments</span></div>
            <div className={plan.skipped.length ? 'bad' : ''}><strong>{plan.skipped.length}</strong><span>rows to fix</span></div>
          </div>

          {plan.skipped.length > 0 && (
            <section className="imp-sec" id="imp-skipped">
              <h3 className="in-h"><Icon name="alert" size={16} /> Rows to fix ({plan.skipped.length}): skipped</h3>
              <ul className="imp-list">{plan.skipped.map((x, i) => <li key={i}><span className="imp-where">{x.sheet}, row {x.row}</span>{x.text}</li>)}</ul>
              <p className="tiny soft">Fix these in your file and upload it again; the other rows can be imported now.</p>
            </section>
          )}
          {plan.properties.length > 0 && <Sec title="Properties" rows={plan.properties.map((x) => ({ isNew: x.isNew, text: `${x.prop.nickname} · ${x.prop.address}, ${x.prop.city}`, changes: x.changes }))} />}
          {plan.units.length > 0 && <Sec title="Units" rows={plan.units.map((x) => ({ isNew: x.isNew, text: `${state.properties.find((p) => p.id === x.unit.propertyId)?.nickname ?? plan.properties.find((p) => p.prop.id === x.unit.propertyId)?.prop.nickname ?? ''} · Unit ${x.unit.label}${x.unit.rentedBy === 'room' ? ` · ${x.unit.rooms} rooms` : ''}${x.unit.rent ? ` · ${fmt(x.unit.rent)}` : ''}`, changes: x.changes }))} />}
          {plan.tenancies.length > 0 && <Sec title="Tenants and leases" rows={plan.tenancies.map((x) => ({ isNew: x.isNew, text: `${x.tenant.names.join(' & ')} · ${fmt(x.lease.rent)} a month from ${fmtDate(x.lease.start)}${x.lease.paidThrough ? ` · paid up to ${fmtPeriod(x.lease.paidThrough)}` : ''}`, changes: x.changes }))} />}
          {plan.payments.length > 0 && <Sec title="Rent received" rows={plan.payments.map((x) => ({ isNew: true, text: `${x.who} · ${fmt(x.payment.amount)} on ${fmtDate(x.payment.date)} for ${fmtPeriod(x.payment.period)}`, changes: [] }))} />}
          {plan.duplicates > 0 && <p className="small soft" id="imp-dupes">{n(plan.duplicates, 'payment')} already in Keyholder: left out.</p>}
          <p className="tiny soft">Saved as one change (in Paperwork → Notices and letters → History). Nothing is sent to tenants.</p>
        </div>
      )}
      {upgradeDrawer}
    </Drawer>
  );
}

function Sec({ title, rows }: { title: string; rows: { isNew: boolean; text: string; changes: string[] }[] }) {
  const added = rows.filter((r) => r.isNew).length;
  return (
    <section className="imp-sec">
      <h3 className="in-h">{title}: {added ? `${added} new` : ''}{added && rows.length - added ? ', ' : ''}{rows.length - added ? `${rows.length - added} updated` : ''}</h3>
      <ul className="imp-list">{rows.slice(0, 50).map((r, i) => <li key={i}><span className={`imp-tag ${r.isNew ? 'new' : 'upd'}`}>{r.isNew ? 'New' : 'Update'}</span>{r.text}{r.changes.length > 0 && <span className="tiny soft"> · changes {r.changes.join(', ')}</span>}</li>)}</ul>
      {rows.length > 50 && <p className="tiny soft">…and {rows.length - 50} more.</p>}
    </section>
  );
}
