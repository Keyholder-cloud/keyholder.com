import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AppState, Lease, Property } from '../data/types';
import { addDays, addMonths } from '../lib/dates';
import { ROUGH_RATE, monthlyDue, netWorthMonthly, picture, portfolio, projectNetWorth } from '../lib/finance';
import { fmt0, fmtShort } from '../lib/money';
import { portfolioReturn } from '../lib/silver';

// Portfolio charts: one card (chart on the left two-thirds, what explains it on the right), for Net worth or
// Returns, and the Returns tab's month by month and where the rent goes. `s` is the records for the properties picked.

export type PfView = 'worth' | 'returns';
type Range = '6M' | '1Y' | '5Y' | 'MAX' | '+10Y';
const GROWTH = [3, 5, 7];
const BASE = 5;
const YEARS_AHEAD = 10;

const monthEnd = (d: string) => addDays(addMonths(`${d.slice(0, 7)}-01`, 1), -1);
const k = (c: number): string => { if (c < 0) return `−${k(-c)}`; const n = c / 100; return n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 2).replace(/\.?0+$/, '')}M` : `$${Math.round(n / 1000).toLocaleString('en-CA')}k`; };
const monShort = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-CA', { month: 'short' });
const monLong = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });

/**
 * Where MAX starts, the same for both tabs: the first purchase (or, for a property without a purchase date, its first
 * lease or rent recorded). History before your records is estimated from what Keyholder knows (see below).
 */
function earliest(s: AppState, today: string) {
  const unitProp = new Map(s.units.map((u) => [u.id, u.propertyId]));
  const ds = s.properties.filter((p) => !p.archived).map((p) => p.purchaseDate ?? [
    ...s.leases.filter((l) => unitProp.get(l.unitId) === p.id).map((l) => l.start),
    ...s.payments.filter((x) => !x.voided && s.leases.some((l) => l.id === x.leaseId && unitProp.get(l.unitId) === p.id)).map((x) => x.date),
  ].sort()[0] ?? '').filter((d) => d && d <= today).sort();
  const floor = addMonths(today, -12 * 15);
  return ds[0] && ds[0] > floor ? ds[0] : floor;
}
/** The first rent or other income recorded: months before it have no records and are estimated. */
function firstRecord(s: AppState, today: string) {
  return [...s.payments.filter((p) => !p.voided).map((p) => p.date), ...(s.income ?? []).filter((i) => !i.voided).map((i) => i.date)].filter((d) => d <= today).sort()[0] ?? today;
}
function rangeFrom(r: Range, s: AppState, today: string) {
  // Exact rolling periods (the day after the same date 6, 12 or 60 months ago), as everywhere else in the app.
  if (r === '6M') return addDays(addMonths(today, -6), 1);
  if (r === '1Y') return addDays(addMonths(today, -12), 1);
  if (r === '5Y') return addDays(addMonths(today, -60), 1);
  return earliest(s, today);
}

/**
 * Each month: rent in, costs, mortgage payments and mortgage paid off, from your records. Months before your records
 * start (you owned the property, nothing recorded yet) are estimated from what Keyholder knows: the rent on each
 * lease running that month, or, before a unit's first lease in Keyholder, the rent on that first lease; the yearly
 * property tax and insurance; and the mortgage schedule. Repairs from then are not known, so they are not counted.
 */
type Month = { date: string; inc: number; costs: number; interest: number; principal: number; month: number; total: number; est: boolean };
function returnsSeries(s: AppState, from: string, today: string): Month[] {
  const first = firstRecord(s, today);
  const firstLease = new Map<string, Lease>();
  for (const l of [...s.leases].sort((a, b) => a.start.localeCompare(b.start))) if (!firstLease.has(l.unitId)) firstLease.set(l.unitId, l);
  const owned = (propertyId: string, period: string) => { const pd = s.properties.find((x) => x.id === propertyId)?.purchaseDate; return !pd || pd.slice(0, 7) < period; };
  const out: Month[] = [];
  let total = 0;
  for (let m = `${from.slice(0, 7)}-01`; m <= today; m = addMonths(m, 1)) {
    const start = m < from ? from : m;
    const to = monthEnd(m) > today ? today : monthEnd(m);
    const p = picture(s, start, to, { smooth: true });
    let inc = p.rentCollected + p.otherIncome, costs = p.opex, est = false;
    if (to < first && !inc) {
      est = true;
      const period = m.slice(0, 7);
      for (const u of s.units) {
        if (!owned(u.propertyId, period)) continue;
        const running = s.leases.filter((l) => l.unitId === u.id && l.start <= to && (!l.end || l.end >= start));
        const fl = firstLease.get(u.id);
        if (running.length) for (const l of running) inc += monthlyDue(l, period);
        else if (fl && fl.start > to) inc += monthlyDue(fl, fl.start.slice(0, 7));
      }
      if (!costs) for (const pr of s.properties) if (!pr.archived && owned(pr.id, period)) costs += Math.round((((pr.annualPropertyTax ?? 0) + (pr.annualInsurance ?? 0)) / 12) * (pr.rentalSharePct / 100));
    }
    const month = inc - costs - p.mortgageInterest;
    total += month;
    out.push({ date: to, inc, costs, interest: p.mortgageInterest, principal: p.mortgagePrincipal, month, total, est });
  }
  return out;
}

/** How many points from the start are drawn dashed: up to and including the last estimated one. */
function lastEst(xs: { est: boolean }[]) { for (let i = xs.length - 1; i >= 0; i--) if (xs[i].est) return i + 1; return 0; }
/** A mortgage that starts more than a month after the property was bought, or only a rough balance, before `to`. */
function notScheduled(s: AppState, to: string) {
  return s.properties.some((p) => { const m = s.mortgages.find((x) => x.propertyId === p.id); return m ? !!p.purchaseDate && addMonths(p.purchaseDate, 1) < m.startDate && p.purchaseDate <= to : !p.mortgageFree && p.approxMortgageBalance !== undefined; });
}

// ---------------------------------------------------------------- A line chart with hover, and an optional projection

type Pt = { date: string; v: number };
export function LineChart({ pts, ahead, band, color, label, fmtTip, fmtAhead, estCount = 0 }: { pts: Pt[]; ahead?: Pt[]; band?: [Pt[], Pt[]]; color: string; label: string; fmtTip: (p: Pt, i: number) => string; fmtAhead?: (p: Pt, i: number) => string; estCount?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/:/g, '');
  // The chart fills the height of its card (the side panel can be taller): the drawing is re-proportioned to the
  // box, so text stays the same size instead of stretching.
  const box = useRef<HTMLDivElement>(null);
  const [H, setH] = useState(250);
  useEffect(() => {
    const el = box.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setH(Math.max(200, Math.min(560, Math.round((700 * r.height) / r.width)))); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const W = 700, L = 56, R = 16, T = 14, B = 28;
  const all = [...pts, ...(ahead ?? []), ...(band ? band[1] : [])];
  if (pts.length < 2) return <p className="small soft" style={{ padding: '40px 0', textAlign: 'center' }}>Not enough records yet to draw this. It fills in as rent, costs and mortgage payments are recorded.</p>;
  const t0 = Date.parse(pts[0].date), t1 = Date.parse(all.reduce((a, p) => (p.date > a ? p.date : a), pts[pts.length - 1].date));
  const vmin = Math.min(0, ...all.map((p) => p.v)) * 1.08, vmax = Math.max(...all.map((p) => p.v), 0) * 1.08 || Math.max(1, -vmin * 0.1);
  const x = (d: string) => L + ((Date.parse(d) - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - vmin) / (vmax - vmin)) * (H - T - B);
  const path = (ps: Pt[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const now = pts[pts.length - 1];
  // A datum at 0: above it the line and shading are green, below it red.
  const ticks = vmin < 0 ? [vmin, 0, vmax] : [0, vmax / 2, vmax];
  const RED = '#D92D20';
  const sign = (v: number) => (v < 0 ? RED : color);
  const y0 = y(0);
  const years = (t1 - t0) / (365 * 86400_000);
  // Labels on the calendar, not on the points: each New Year (every few years on long spans), or each month (every
  // few months) on short ones, with January shown as its year. None too close to "Now".
  const lab = (d: string) => (years > 2.5 || d.slice(5, 7) === '01' ? d.slice(0, 4) : monShort(d));
  const xLabels: string[] = [];
  if (years > 2.5) {
    const step = Math.max(1, Math.ceil(years / (ahead ? 6 : 7)));
    for (let yr = Number(pts[0].date.slice(0, 4)) + 1; `${yr}-01-01` < now.date; yr += step) xLabels.push(`${yr}-01-01`);
  } else {
    const months = Math.round(years * 12), step = Math.max(1, Math.ceil(months / (ahead ? 5 : 7)));
    for (let m = addMonths(`${pts[0].date.slice(0, 7)}-01`, 1); m < now.date; m = addMonths(m, step)) xLabels.push(m);
  }
  const near = (d: string) => Math.abs(x(d) - x(now.date)) < 34;
  const aheadLabels = ahead ? ahead.filter((_, i) => i > 0 && i % Math.max(1, Math.ceil(ahead.length / 3)) === 0).map((p) => p.date) : [];
  // Hover covers the history and, after today, each projected year (ahead[0] is today).
  const hov = [...pts, ...(ahead ? ahead.slice(1) : [])];
  const h = hover !== null ? hov[hover] : null;
  const hAhead = hover !== null && hover >= pts.length;
  const tip = h && hover !== null ? (hAhead ? (fmtAhead ?? fmtTip)(h, hover - pts.length + 1) : fmtTip(h, hover)) : '';
  // One point a year: each December on long histories, and each projected year.
  const yearDots = years > 2.5 ? pts.filter((p, i) => i < pts.length - 1 && p.date.slice(5, 7) === '12') : [];
  return (
    <div className="pf-plot" ref={box}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" role="img" aria-label={label} style={{ display: 'block', touchAction: 'pan-y' }}
      onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; let best = 0; hov.forEach((p, i) => { if (Math.abs(x(p.date) - px) < Math.abs(x(hov[best].date) - px)) best = i; }); setHover(best); }}
      onMouseLeave={() => setHover(null)}>
      <defs>
        <linearGradient id={`gu-${uid}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".22" /><stop offset="1" stopColor={color} stopOpacity=".02" /></linearGradient>
        <linearGradient id={`gd-${uid}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={RED} stopOpacity=".02" /><stop offset="1" stopColor={RED} stopOpacity=".22" /></linearGradient>
        <clipPath id={`up-${uid}`}><rect x="0" y="0" width={W} height={y0} /></clipPath>
        <clipPath id={`dn-${uid}`}><rect x="0" y={y0} width={W} height={H - y0} /></clipPath>
      </defs>
      {ticks.map((t, i) => <g key={i}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--ink-faint)' : 'var(--rule)'} strokeWidth={t === 0 ? 1.5 : 1} /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fontWeight={t === 0 ? 700 : 400} fill="var(--ink-soft)">{t === 0 ? '$0' : k(t)}</text></g>)}
      {ahead && <rect x={x(now.date)} y={T} width={W - R - x(now.date)} height={H - T - B} fill="var(--paper-sunk)" opacity=".6" />}
      {band && <path d={`${path(band[1])} ${band[0].slice().reverse().map((p) => `L${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')} Z`} fill="#4F46E5" fillOpacity=".09" />}
      {(['up', 'dn'] as const).map((side) => { const c = side === 'up' ? color : RED; return (
        <g key={side} clipPath={`url(#${side}-${uid})`}>
          <path d={`${path(pts)} L${x(now.date)},${y0} L${x(pts[0].date)},${y0} Z`} fill={`url(#g${side === 'up' ? 'u' : 'd'}-${uid})`} />
          {estCount > 0 && <path d={path(pts.slice(0, estCount + 1))} fill="none" stroke={c} strokeOpacity=".55" strokeWidth="2.5" strokeDasharray="5 4" strokeLinejoin="round" />}
          <path d={path(pts.slice(estCount))} fill="none" stroke={c} strokeWidth="2.5" strokeLinejoin="round" />
        </g>); })}
      {ahead && <><line x1={x(now.date)} x2={x(now.date)} y1={T} y2={y(vmin)} stroke="var(--ink-faint)" strokeDasharray="2 3" />
        <path d={path(ahead)} fill="none" stroke="#4F46E5" strokeWidth="2.5" strokeDasharray="6 4" />
        {ahead.slice(1).map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.v)} r="3.5" fill="var(--paper-raised)" stroke="#4F46E5" strokeWidth="2" />)}
        <text x={W - R - 10} y={y(ahead[ahead.length - 1].v) - 10} textAnchor="end" fontSize="11" fontWeight="700" fill="#4F46E5">{k(ahead[ahead.length - 1].v)}</text></>}
      {yearDots.map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.v)} r="3" fill="var(--paper-raised)" stroke={sign(p.v)} strokeWidth="2" />)}
      <circle cx={x(now.date)} cy={y(now.v)} r="4.5" fill={sign(now.v)} />
      {xLabels.filter((d) => !near(d)).map((d) => <text key={d} x={x(d)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--ink-soft)">{lab(d)}</text>)}
      <text x={x(now.date)} y={H - 8} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--ink)">Now</text>
      {aheadLabels.map((d) => <text key={d} x={x(d)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--ink-soft)">{d.slice(0, 4)}</text>)}
      {h && hover !== null && <g pointerEvents="none">
        <line x1={x(h.date)} x2={x(h.date)} y1={T} y2={y(vmin)} stroke="var(--ink-faint)" strokeDasharray="3 3" />
        <circle cx={x(h.date)} cy={y(h.v)} r="5" fill="var(--paper-raised)" stroke={hAhead ? '#4F46E5' : sign(h.v)} strokeWidth="2.5" />
        <g transform={`translate(${Math.min(Math.max(x(h.date) - 135, L), W - R - 270)},${Math.max(T, y(h.v) - 56)})`}><rect width="270" height="42" rx="8" fill="#111827" />
          <text x="10" y="17" fontSize="11" fill="#D1D5DB">{monLong(h.date)}{hAhead ? ' · projection' : ''}</text><text x="10" y="33" fontSize="12.5" fontWeight="700" fill="#fff">{tip}</text></g></g>}
    </svg>
    </div>
  );
}

function Pills({ items, value, onChange, label }: { items: Range[]; value: Range; onChange: (r: Range) => void; label: string }) {
  return (
    <div className="pf-pills" role="radiogroup" aria-label={label}>
      {items.map((r) => <button key={r} type="button" role="radio" aria-checked={value === r} id={`pf-range-${r.replace('+', 'p')}`} onClick={() => onChange(r)}>{r}</button>)}
    </div>
  );
}

// ---------------------------------------------------------------- The card

export function PortfolioCard({ view, s, today }: { view: PfView; s: AppState; today: string }) {
  const [range, setRange] = useState<Range>(view === 'worth' ? '+10Y' : '1Y');
  const pf = useMemo(() => portfolio(s, today), [s, today]);
  const pr = useMemo(() => portfolioReturn(s, today), [s, today]);
  const from0 = rangeFrom(range, s, today);
  const first = earliest(s, today);
  const from = from0 < first ? first : from0;
  const notCounted = [...pf.noValue, ...pf.notCounted];
  const missing = notCounted.length > 0 && <div className="tiny soft pf-side-foot">Not counted yet: {notCounted.map((p: Property, i) => <span key={p.id}>{i ? ', ' : ''}<Link to={`/rent/property/${p.id}/${pf.noValue.includes(p) ? 'value' : 'mortgage'}`}>{p.nickname}</Link></span>)} ({pf.noValue.length ? 'add what you paid' : 'add the mortgage'}).</div>;

  if (view === 'returns') {
    const series = returnsSeries(s, from, today);
    // Rent still owing and improvements: only from the months with records (estimated months have no ledger to owe).
    const recFrom = series.find((x) => !x.est)?.date.slice(0, 7);
    const p = picture(s, recFrom && `${recFrom}-01` > from ? `${recFrom}-01` : from, today);
    const sum = (f: (x: Month) => number) => series.reduce((a, x) => a + f(x), 0);
    const inc = sum((x) => x.inc), costs = sum((x) => x.costs), interest = sum((x) => x.interest), principal = sum((x) => x.principal);
    const kept = inc - costs - interest - principal;
    const ret = kept + principal;
    const ests = series.filter((x) => x.est);
    const gic = pr.rows.find((r) => r.key === 'gic'), idx = pr.rows.find((r) => r.key === 'index');
    const span = range === 'MAX' || from > from0 ? `since ${monLong(from)}` : `past ${range === '6M' ? '6 months' : range === '1Y' ? '12 months' : '5 years'}`;
    return (
      <section className="sheet pf-card" id="pf-card" data-view="returns">
        <div className="pf-main">
          <div className="pf-head"><div>
            <div className="small soft">Rent left over + mortgage paid off, added up</div>
            <div className="pf-big" id="pf-total">{fmt0(ret)}</div>
            {pr.pct !== null && <div className="pf-sub"><span className={pr.pct >= 0 ? 'up' : 'down'}>{pr.pct >= 0 ? '▲' : '▼'} {pr.pct.toFixed(1)}% a year</span> <span className="soft">on your money · past 12 months</span></div>}
          </div><Pills items={['6M', '1Y', '5Y', 'MAX']} value={range} onChange={setRange} label="Period" /></div>
          <LineChart pts={series.map((x) => ({ date: x.date, v: x.total }))} estCount={lastEst(series)} color="#039855" label={`Return ${span}: ${fmt0(ret)}`}
            fmtTip={(pt, i) => `${fmt0(pt.v)} so far · ${series[i].month >= 0 ? '+' : '−'}${fmt0(Math.abs(series[i].month))}${series[i].est ? ' (estimate)' : ' that month'}`} />
          <div className="tiny soft pf-legend">{ests.length > 0 && <><span><i className="est" />Estimated</span><span><i className="so-far" />From your records</span></>}<span>Hover a month to see it.</span></div>
        </div>
        <aside className="pf-side">
          <div className="pf-side-h">{span[0].toUpperCase() + span.slice(1)}</div>
          <table className="pf-kv"><tbody>
            <tr><td>Rent received{ests.length ? '*' : ''}</td><td>{fmt0(inc)}</td></tr>
            <tr><td>Costs and mortgage payments</td><td>−{fmt0(costs + interest + principal)}</td></tr>
            <tr className="sep"><td>Rent left over</td><td>{fmt0(kept)}</td></tr>
            <tr><td>Mortgage paid off</td><td>+{fmt0(principal)}</td></tr>
            <tr className="sep total"><td>Your return</td><td className={ret >= 0 ? 'up' : 'down'}>{fmt0(ret)}</td></tr>
          </tbody></table>
          {ests.length > 0 && <div className="tiny soft" id="pf-est-note" style={{ marginTop: 6 }}>* {monLong(ests[0].date)} to {monLong(ests[ests.length - 1].date)} are estimated (no records yet): rent from your leases (before a unit's first lease in Keyholder, at that lease's rent), property tax and insurance from each property, and the mortgage from its schedule. Repairs from then are not known.</div>}
          {(p.arrearsLoss > 0 || p.capital > 0) && <div className="tiny soft" style={{ marginTop: 6 }}>Not counted: {[p.arrearsLoss > 0 && `${fmt0(p.arrearsLoss)} rent still owing (until it arrives)`, p.capital > 0 && `${fmt0(p.capital)} of improvements (they add to the value)`].filter(Boolean).join(' and ')}.</div>}
          <div className="pf-side-h" style={{ marginTop: 16 }}>Compared</div>
          <div className="small soft" style={{ lineHeight: 1.6 }}>Your money: <strong className="up">{pr.pct === null ? '—' : `${pr.pct.toFixed(1)}% a year`}</strong><br />{gic?.label}: {gic?.pct.toFixed(1)}% · {idx?.label}: {idx?.pct.toFixed(1)}%</div>
          <div className="tiny soft" style={{ marginTop: 12, lineHeight: 1.6 }}>Counted each month: rent received (in the month it is for), less running costs and mortgage payments, plus the mortgage paid off. Insurance and property tax paid in a lump are spread over the months they cover. "On your money" divides the past 12 months by what you paid (or your estimate) less what is owed.</div>
          {missing}
        </aside>
      </section>
    );
  }

  // Net worth: so far, and 10 years ahead (prices +3/5/7% a year, the mortgage paid as now).
  const hist = netWorthMonthly(s, today, range === '+10Y' ? first : from);
  const hEst = lastEst(hist);
  const estTo = hEst ? hist[hEst - 1].date : '';
  const proj = range === '+10Y' ? GROWTH.map((g) => projectNetWorth(s, today, YEARS_AHEAD, g)) : null;
  const base = proj?.[GROWTH.indexOf(BASE)];
  const end = base?.[base.length - 1];
  const now = { value: pf.value, owed: pf.owed, yours: pf.yours };
  return (
    <section className="sheet pf-card" id="pf-card" data-view="worth">
      <div className="pf-main">
        <div className="pf-head"><div>
          <div className="small soft">Net worth in property</div>
          <div className="pf-big" id="pf-total">{fmt0(now.yours)}</div>
          {end ? <div className="pf-sub"><span className="ahead">→ {k(end.yours)} by {end.date.slice(0, 4)}</span> <span className="soft">if you keep paying the mortgage</span></div>
            : <div className="pf-sub soft">Worth {fmtShort(now.value)} − owed {fmtShort(now.owed)}</div>}
        </div><Pills items={['6M', '1Y', '5Y', 'MAX', '+10Y']} value={range} onChange={setRange} label="Period" /></div>
        <LineChart pts={hist.map((x) => ({ date: x.date, v: x.yours }))} color="#039855" label={`Net worth ${fmt0(now.yours)}${end ? `, ${k(end.yours)} by ${end.date.slice(0, 4)} at ${BASE}% a year` : ''}`}
          ahead={base?.map((x) => ({ date: x.date, v: x.yours }))} band={proj ? [proj[0].map((x) => ({ date: x.date, v: x.yours })), proj[2].map((x) => ({ date: x.date, v: x.yours }))] : undefined}
          estCount={hEst} fmtTip={(pt, i) => `${fmt0(pt.v)} net worth${hist[i]?.est ? ' (estimate)' : ''}`}
          fmtAhead={(pt, j) => `${fmt0(pt.v)} at ${BASE}% · ${k(proj![0][j].yours)} to ${k(proj![2][j].yours)}`} />
        <div className="tiny soft pf-legend">{hEst > 0 && <span><i className="est" />Estimated</span>}<span><i className="so-far" />{hEst > 0 ? 'From what you entered' : 'So far'}</span>{proj && <><span><i className="proj" />Projection</span><span><i className="range" />Range</span></>}<span>{proj ? 'Hover a month or a year to see it.' : 'Hover a month to see it.'}</span></div>
      </div>
      <aside className="pf-side">
        <table className="pf-kv"><thead><tr><th /><th>Today</th>{end && <th className="ahead">{end.date.slice(0, 4)}</th>}</tr></thead><tbody>
          <tr><td>Worth</td><td>{k(now.value)}</td>{end && <td>{k(end.value)}</td>}</tr>
          <tr><td>Mortgage owed</td><td>−{k(now.owed)}</td>{end && <td>−{k(end.owed)}</td>}</tr>
          <tr className="sep total"><td>Net worth</td><td>{k(now.yours)}</td>{end && <td className="ahead">{k(end.yours)}</td>}</tr>
        </tbody></table>
        {hEst > 0 && <div className="tiny soft" id="pf-est-note" style={{ marginTop: 4 }}>Dashed, up to {monLong(estTo)}: estimated. Between what you paid and your estimates the value is drawn as a straight line{hist.slice(0, hEst).some((x) => x.est) && notScheduled(s, estTo) ? '. Before the mortgage you entered starts, what was owed is worked back from your payments (or from the original amount borrowed, if you gave it)' : ''}. After that, the mortgage comes from its schedule.</div>}
        {proj && end && <div className="tiny soft" style={{ marginTop: 4 }}>At {GROWTH[0]}% to {GROWTH[2]}% a year: {k(proj[0][proj[0].length - 1].yours)} to {k(proj[2][proj[2].length - 1].yours)} in {end.date.slice(0, 4)}.</div>}
        <div className="pf-side-h" style={{ marginTop: 16 }}>Assumptions</div>
        <ul className="tiny soft pf-assume">
          <li><strong>Prices rise {BASE}% a year</strong> in the projection (shaded: {GROWTH[0]}% to {GROWTH[2]}%). Prices can also fall.</li>
          <li><strong>Starting value</strong>: what you paid, or your own estimate.</li>
          <li><strong>Mortgage</strong> paid as now, renewed at the same rate, no new borrowing.{s.properties.some((p) => !p.archived && !p.mortgageFree && p.approxMortgageBalance !== undefined && !s.mortgages.some((m) => m.propertyId === p.id)) ? ` A rough balance is paid down by your monthly payment at ${ROUGH_RATE}% (25 years if no payment is given); add the mortgage details for an exact schedule.` : ''}</li>
          <li><strong>Not included</strong>: rent left over, selling costs, taxes, inflation.</li>
        </ul>
        <div className="tiny soft" style={{ marginTop: 8 }}>An illustration, not a forecast or advice.</div>
        {missing}
      </aside>
    </section>
  );
}

// ---------------------------------------------------------------- Returns tab: month by month, and where the rent goes

export function ReturnsBelow({ s, today }: { s: AppState; today: string }) {
  const [table, setTable] = useState(false);
  const months = useMemo(() => {
    const out: { m: string; inn: number; out: number }[] = [];
    for (let m = `${addMonths(today, -11).slice(0, 7)}-01`; m <= today; m = addMonths(m, 1)) {
      const to = monthEnd(m) > today ? today : monthEnd(m);
      const p = picture(s, m, to, { smooth: true }); const inn = p.rentCollected + p.otherIncome;
      out.push({ m, inn, out: inn - p.kept });
    }
    return out;
  }, [s, today]);
  const p = useMemo(() => picture(s, addDays(addMonths(today, -12), 1), today, { smooth: true }), [s, today]);
  const inc = p.rentCollected + p.otherIncome;
  const W = 1000, H = 230, L = 46, B = 26, T = 22;
  const max = Math.max(...months.flatMap((x) => [x.inn, x.out]), 1) * 1.1;
  const y = (v: number) => T + (1 - Math.max(0, v) / max) * (H - T - B);
  const step = (W - L - 10) / months.length, bw = Math.min(26, step / 2 - 4);
  const parts = [
    { label: 'Running costs', v: p.opex, c: '#F79009' }, { label: 'Mortgage interest', v: p.mortgageInterest, c: '#98A2B3' },
    { label: 'Mortgage paid off', v: p.mortgagePrincipal, c: '#6CE9A6' }, { label: 'Left over', v: Math.max(0, p.kept), c: '#039855' },
  ].filter((x) => x.v > 0);
  const mortgage = p.mortgageInterest + p.mortgagePrincipal;
  const cover = mortgage > 0 ? (inc - p.opex) / mortgage : null;
  return (
    <>
      <section className="sheet pf-sec" id="pf-months">
        <div className="pf-sec-h"><h2>Month by month</h2><span className="small soft"><i className="sw in" /> Rent in &nbsp; <i className="sw out" /> Money out &nbsp; <strong className="up">+$</strong> left over</span></div>
        {inc === 0 && months.every((x) => !x.out) ? <p className="small soft">Nothing recorded in the past 12 months yet.</p> : (
          <div className="table-scroll"><svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Rent in and money out, each month of the past 12 months" style={{ display: 'block', marginTop: 10, minWidth: 640 }}>
            {[0, max / 2, max / 1.1].map((v, i) => <g key={i}><line x1={L} x2={W - 10} y1={y(v)} y2={y(v)} stroke="var(--rule)" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--ink-soft)">{k(v)}</text></g>)}
            {months.map((x, i) => { const cx = L + i * step + step / 2; const left = x.inn - x.out; return (
              <g key={x.m}>
                <rect x={cx - bw - 2} y={y(x.inn)} width={bw} height={y(0) - y(x.inn)} rx="5" fill="#12B76A" />
                <rect x={cx + 2} y={y(x.out)} width={bw} height={y(0) - y(x.out)} rx="5" fill="#CBD5E1" />
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--ink-soft)">{monShort(x.m)}</text>
                {(x.inn || x.out) ? <text x={cx} y={y(Math.max(x.inn, x.out)) - 6} textAnchor="middle" fontSize="11" fontWeight="700" fill={left >= 0 ? '#039855' : '#B42318'}>{left >= 0 ? '+' : '−'}{fmtShort(Math.abs(left)).replace('.00', '')}</text> : null}
              </g>); })}
          </svg></div>
        )}
        <button type="button" className="linkish small" id="pf-months-table" onClick={() => setTable((t) => !t)}>{table ? 'Hide the table' : 'Show as a table'}</button>
        {table && <div className="table-scroll"><table className="ledger" style={{ marginTop: 8 }}><thead><tr><th>Month</th><th className="num">Rent in</th><th className="num">Money out</th><th className="num">Left over</th></tr></thead>
          <tbody>{months.map((x) => <tr key={x.m}><td>{monLong(x.m)}</td><td className="num">{fmt0(x.inn)}</td><td className="num">{fmt0(x.out)}</td><td className="num">{fmt0(x.inn - x.out)}</td></tr>)}</tbody></table></div>}
      </section>
      {inc > 0 && (
        <section className="sheet pf-sec" id="pf-where">
          <h2 style={{ margin: '0 0 4px' }}>Where your rent goes</h2><p className="small soft" style={{ margin: '0 0 14px' }}>Of every $100 of rent in the past 12 months</p>
          <div className="pf-where-bar">{parts.map((x) => <span key={x.label} style={{ width: `${(x.v / inc) * 100}%`, background: x.c }} />)}</div>
          <div className="pf-where-grid">{parts.map((x) => <div key={x.label}><div className="small"><i className="sw" style={{ background: x.c }} />{x.label}</div><div className="pf-where-n">${Math.round((x.v / inc) * 100)}</div><div className="tiny soft">{fmt0(x.v)} in all</div></div>)}</div>
          <div className="pf-chips">
            {cover !== null && <span className={`pf-chip${cover >= 1.2 ? ' good' : ''}`}>Rent covers the mortgage <strong>{cover.toFixed(1)}×</strong> · banks like 1.2× or more</span>}
            <span className="pf-chip">Running costs take <strong>{Math.round((p.opex / inc) * 100)}%</strong> of the rent</span>
            {p.kept < 0 && <span className="pf-chip bad">Costs and the mortgage were <strong>{fmt0(-p.kept)}</strong> more than the rent</span>}
          </div>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- The property picker (one, several, or all)

export function PropertyPicker({ props, units, picked, onChange }: { props: Property[]; units: { propertyId: string }[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(picked);
  if (props.length < 2) return null;
  const label = !picked.length ? 'Whole portfolio' : picked.length === 1 ? props.find((p) => p.id === picked[0])?.nickname ?? 'Whole portfolio' : `${picked.length} properties`;
  const toggle = (id: string) => setDraft((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));
  return (
    <div className="pf-picker">
      <button type="button" className="btn" id="pf-picker" aria-haspopup="listbox" aria-expanded={open} onClick={() => { setDraft(picked); setOpen((o) => !o); }}>
        <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>{label}</span><span aria-hidden>▾</span>
      </button>
      {open && (
        <div className="pf-picker-pop" role="listbox" aria-multiselectable="true">
          <label className={`pf-opt all${!draft.length ? ' on' : ''}`}><input type="checkbox" checked={!draft.length} onChange={() => setDraft([])} /><span><strong>Whole portfolio</strong><span>All {props.length} properties</span></span></label>
          {props.map((p) => { const n = units.filter((u) => u.propertyId === p.id).length; return (
            <label key={p.id} className={`pf-opt${draft.includes(p.id) ? ' on' : ''}`}><input type="checkbox" checked={draft.includes(p.id)} onChange={() => toggle(p.id)} /><span><strong>{p.nickname}</strong><span>{p.city}{n ? ` · ${n} unit${n > 1 ? 's' : ''}` : ''}</span></span></label>); })}
          <div className="pf-picker-foot"><span className="tiny soft">Pick one or more</span><button type="button" className="btn small primary" id="pf-picker-show" onClick={() => { onChange(draft.length === props.length ? [] : draft); setOpen(false); }}>Show</button></div>
        </div>
      )}
    </div>
  );
}
