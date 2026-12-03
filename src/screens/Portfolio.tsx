import { BackToMore, PageSub } from '../components/Guide';
import { useMemo, useState } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import { useStore } from '../data/store';
import { portfolio, scopeState, worthIt } from '../lib/finance';
import type { AppState } from '../data/types';
import { PortfolioCard, PropertyPicker, ReturnsBelow, WorthBelow } from '../components/PortfolioCharts';
import { fmt0 } from '../lib/money';
import { PropertyCard } from '../components/levels';
import { PropertyForm } from '../components/forms';
import { Empty } from '../components/ui';
import { portfolioReturn } from '../lib/silver';
import { SceneEmptyHome } from '../components/Art';
import { Icon } from '../components/Icon';

// Portfolio: what you own and whether it is working, at a glance.

const PICK_KEY = 'kh:portfolio-pick';
const readPick = (): string[] => { try { const v = JSON.parse(localStorage.getItem(PICK_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } };

export function Portfolio() {
  const { tab = 'net-worth' } = useParams();
  const { state, today } = useStore();
  const returns = tab === 'returns' || tab === 'cash-flow';
  const props = state.properties.filter((p) => !p.archived);
  // The properties picked (none: the whole portfolio); remembered on this device.
  const [pickRaw, setPickRaw] = useState<string[]>(readPick);
  const picked = pickRaw.filter((id) => props.some((p) => p.id === id));
  const setPick = (ids: string[]) => { setPickRaw(ids); try { localStorage.setItem(PICK_KEY, JSON.stringify(ids)); } catch { /* private mode */ } };
  const s = useMemo(() => scopeState(state, picked.length ? picked : null), [state, picked.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="page">
      <BackToMore /><div className="page-head"><div><h1 className="title-ic"><span className="tile-ic lilac" aria-hidden><Icon name="chart" size={22} /></span>Portfolio</h1><PageSub>Value, earnings, and how they compare with a GIC</PageSub></div></div>
      <div className="pf-tabs-row">
        <nav className="tabs" aria-label="Portfolio sections">
          <NavLink end to="/portfolio" className={!returns ? 'active' : ''}>Net worth</NavLink>
          <NavLink to="/portfolio/returns" className={returns ? 'active' : ''}>Returns</NavLink>
        </nav>
        <PropertyPicker props={props} units={state.units} picked={picked} onChange={setPick} />
      </div>
      {!props.length ? <Overview s={s} /> : returns ? <><PortfolioCard key="returns" view="returns" s={s} today={today} /><ReturnsBelow s={s} today={today} /></>
        : <><PortfolioCard key="worth" view="worth" s={s} today={today} /><WorthBelow s={s} today={today} /><Overview s={s} /></>}
    </div>
  );
}

/** Net worth tab, under the chart card: your money compared and your properties (for the properties picked). */
function Overview({ s: state }: { s: AppState }) {
  const { today } = useStore();
  const [addProp, setAddProp] = useState(false);
  const [table, setTable] = useState(false);
  const pf = useMemo(() => portfolio(state, today), [state, today]);
  const w = useMemo(() => worthIt(state, today), [state, today]);
  const pr = useMemo(() => portfolioReturn(state, today), [state, today]);
  const cmpMax = Math.max(pr.pct ?? 0, ...pr.rows.map((r) => r.pct), 1);

  if (!pf.rows.length) {
    return (
      <div>
        <div className="sheet"><Empty title="No properties yet." art={<SceneEmptyHome />} action={<button className="btn primary" onClick={() => setAddProp(true)}>Add your first property</button>}>Start with the address. Tenants come next.</Empty></div>
        {addProp && <PropertyForm onClose={() => setAddProp(false)} />}
      </div>
    );
  }


  return (
    <div>

      <section className="section">
        <h2 className="section-title">Your money compared</h2>
        <div className="sheet compare">
          <ul className="bars-h big">
            <li className="you"><span>{pr.included.length > 1 || !pr.missing.length ? 'Your properties' : pr.included[0]?.nickname ?? 'Your properties'}</span><i style={{ width: `${pr.pct === null ? 0 : (Math.max(0, pr.pct) / cmpMax) * 100}%` }} /><strong>{pr.pct === null ? '—' : `${pr.pct.toFixed(1)}%`}</strong></li>
            {pr.rows.map((r) => <li key={r.label}><span>{r.label}</span><i style={{ width: `${(r.pct / cmpMax) * 100}%` }} /><strong>{r.pct.toFixed(1)}%</strong></li>)}
          </ul>
          <p className="small" style={{ margin: '12px 0 0' }}>
            {pr.pct === null ? 'Add what you paid and what is owed on a property to compare it.' : pr.pct >= pr.rows[1].pct ? `Your properties are beating a 5-year GIC by ${(pr.pct - pr.rows[1].pct).toFixed(1)} points.` : `A 5-year GIC is ahead by ${(pr.rows[1].pct - pr.pct).toFixed(1)} points this year.`}
            {pr.missing.length > 0 && <> {' '}<span className="soft">Not included yet: {pr.missing.map((p, i) => <span key={p.id}>{i ? ', ' : ''}<Link to={`/rent/property/${p.id}/value`}>{p.nickname}</Link></span>)} (add what you paid).</span></>}
          </p>
          <p className="tiny soft" style={{ margin: '6px 0 0' }}>Rent left over and mortgage paid down, divided by your money in it (what you paid, or your own estimate, less what is owed).</p>
        </div>
      </section>


      <section className="section">
        <h2 className="section-title">Your properties <button className="btn small ghost" onClick={() => setTable((t) => !t)}>{table ? 'Show cards' : 'Compare in a table'}</button></h2>
        {table ? (
          <div className="sheet tight table-scroll">
            <table className="ledger">
              <thead><tr><th>Property</th><th className="num">Worth</th><th className="num">Owed</th><th className="num">Yours</th><th className="num">Earned, 12 mo</th><th className="num">Return a year</th></tr></thead>
              <tbody>{pf.rows.map((r) => (
                <tr key={r.property.id}>
                  <td><Link to={`/rent/property/${r.property.id}`}>{r.property.nickname}</Link></td>
                  <td className="num">{r.valueInfo.basis === 'none' ? '—' : fmt0(r.value)}</td>
                  <td className="num">{r.owedKnown ? fmt0(r.owed) : '—'}</td>
                  <td className="num">{r.owedKnown && r.valueInfo.basis !== 'none' ? fmt0(r.yours) : '—'}</td>
                  <td className="num">{fmt0(r.earned)}</td>
                  <td className="num">{r.returnPct === null ? '—' : `${r.returnPct.toFixed(1)}%`}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><td>Total</td><td className="num">{fmt0(pf.value)}</td><td className="num">{fmt0(pf.owed)}</td><td className="num">{fmt0(pf.yours)}</td><td className="num">{fmt0(w.total)}</td><td className="num">{w.returnPct === null ? '—' : `${w.returnPct.toFixed(1)}%`}</td></tr></tfoot>
            </table>
          </div>
        ) : (
          <div className="pcards">{pf.rows.map((r) => <PropertyCard key={r.property.id} property={r.property} />)}</div>
        )}
        <p className="small soft" style={{ marginTop: 12 }}>Worth is what you paid, or your own estimate (each property's Value tab). Keyholder does not estimate home values.</p>
      </section>
      {addProp && <PropertyForm onClose={() => setAddProp(false)} />}
    </div>
  );
}
