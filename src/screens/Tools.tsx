import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sitePageView, track } from '../lib/analytics';
import { Brand } from '../components/Brand';
import { Icon } from '../components/Icon';
import { saveToolDraft, type ToolDraft } from '../lib/toolDraft';
import type { Province } from '../data/types';
import { FALLBACK_RATES, LTT_CITY, LTT_COVERED, LTT_SOURCES, PROVINCE_NAMES, type MarketRates } from '../lib/tools';
import { CLOSING_DEFAULTS, FV_DEFAULTS, readValues, RENTAL_DEFAULTS, runClosing, runFixedVariable, runRental, writeValues, type ToolId } from '../lib/toolReport';

// Free calculators on the public website, each at its own address so search engines can list it:
//   keyholder.cloud/tools                                  the list
//   keyholder.cloud/tools/rental-property-calculator       should I buy this rental?
//   keyholder.cloud/tools/fixed-vs-variable-mortgage       fixed or variable?
//   keyholder.cloud/tools/closing-costs-calculator         closing costs and land transfer tax
// No account and nothing saved: the numbers live in the page's address, so a link shares them.

export const TOOLS = [
  { path: '/tools/rental-property-calculator', id: 'rental', icon: 'home', tone: 'lilac', title: 'Should I buy this rental?', short: 'Rental property', d: 'Monthly cash flow, cap rate, cash-on-cash return, break-even rent and 10 years ahead.' },
  { path: '/tools/fixed-vs-variable-mortgage', id: 'fixed-variable', icon: 'trend', tone: 'sky', title: 'Fixed or variable?', short: 'Fixed vs variable', d: 'Total interest if rates fall, stay or rise, with today’s Bank of Canada rates.' },
  { path: '/tools/closing-costs-calculator', id: 'closing', icon: 'key', tone: 'mint', title: 'Closing costs', short: 'Closing costs', d: 'Land transfer tax, first-time buyer refunds, CMHC insurance and the cash you need to close.' },
] as const;

const toolPath = () => (typeof window === 'undefined' ? '' : window.location.pathname.replace(/\/+$/, '') || '/');
export const isToolsPage = () => /^\/tools(\/|$)/.test(toolPath());

// ---------------- Small helpers ----------------
const money = (n: number, cents = false) => (Number.isFinite(n) ? `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-CA', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}` : '—');
const pct = (n: number | null, d = 2) => (n === null || !Number.isFinite(n) ? '—' : `${n.toLocaleString('en-CA', { maximumFractionDigits: d })}%`);

/** Today's rates from the server (Bank of Canada), else the last known figures. */
function useRates(): MarketRates {
  const [r, setR] = useState<MarketRates>(FALLBACK_RATES);
  useEffect(() => {
    let live = true;
    fetch('/api/rates', { headers: { Accept: 'application/json' } })
      .then((x) => (x.ok && (x.headers.get('content-type') ?? '').includes('json') ? x.json() : null))
      .then((x: MarketRates | null) => { if (live && x && typeof x.prime === 'number' && typeof x.fixed5 === 'number') setR(x); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return r;
}

type Values = Record<string, number | string | boolean>;

/**
 * The calculator's inputs, kept in the address (?price=…&rent=…) so the page can be shared or bookmarked.
 * Only values that differ from the example are written.
 */
function useParams<T extends Values>(defaults: T, tool: string): [T, (patch: Partial<T>) => void] {
  const [v, setV] = useState<T>(() => readValues(defaults, window.location.search));
  const used = useRef(false);
  useEffect(() => {
    const t = setTimeout(() => {
      const s = writeValues(defaults, v);
      window.history.replaceState(null, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
    }, 300);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<T>) => {
    if (!used.current) { used.current = true; track('calculator_used', { tool }); }
    setV((x) => ({ ...x, ...patch }));
  };
  return [v, set];
}

// ---------------- Form pieces ----------------
function Num({ label, value, onChange, prefix, suffix, hint, step = 1, min = 0, max }: { label: string; value: number; onChange: (n: number) => void; prefix?: string; suffix?: string; hint?: ReactNode; step?: number; min?: number; max?: number }) {
  const id = `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const [text, setText] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) setText(String(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="tl-field">
      <label htmlFor={id}>{label}</label>
      <div className="tl-input">
        {prefix && <span className="tl-affix">{prefix}</span>}
        <input id={id} type="number" inputMode="decimal" step={step} min={min} max={max} value={text}
          onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n)) onChange(n); }}
          onBlur={() => { if (text === '' || !Number.isFinite(Number(text))) setText(String(value)); }} />
        {suffix && <span className="tl-affix">{suffix}</span>}
      </div>
      {hint && <p className="tl-hint">{hint}</p>}
    </div>
  );
}

function Pick<T extends string | number>({ label, value, options, onChange, hint }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; hint?: ReactNode }) {
  const id = `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className="tl-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="tl-select" value={String(value)} onChange={(e) => { const o = options.find(([k]) => String(k) === e.target.value); if (o) onChange(o[0]); }}>
        {options.map(([k, l]) => <option key={String(k)} value={String(k)}>{l}</option>)}
      </select>
      {hint && <p className="tl-hint">{hint}</p>}
    </div>
  );
}

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (b: boolean) => void; hint?: ReactNode }) {
  return (
    <div className="tl-field">
      <label className="tl-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
      {hint && <p className="tl-hint">{hint}</p>}
    </div>
  );
}

const PROVINCES = Object.entries(PROVINCE_NAMES).sort((a, b) => a[1].localeCompare(b[1])) as [string, string][];

function Group({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
  return <details className="tl-group" open={open}><summary>{title}</summary><div className="tl-grid2">{children}</div></details>;
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'good' | 'bad' }) {
  return <div className={`tl-stat${tone ? ` ${tone}` : ''}`}><p className="tl-stat-l">{label}</p><p className="tl-stat-v">{value}</p>{note && <p className="tl-stat-n">{note}</p>}</div>;
}

function Rows({ rows }: { rows: [ReactNode, string, ('total' | 'minus')?][] }) {
  return <dl className="tl-rows">{rows.map(([l, v, k], i) => <div key={i} className={k ?? ''}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>;
}

function ShareLink({ tool }: { tool: string }) {
  const [done, setDone] = useState(false);
  const share = async () => {
    const url = window.location.href;
    track('calculator_shared', { tool });
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: document.title, url });
      else { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 2500); }
    } catch { /* closed */ }
  };
  return <button type="button" className="btn" onClick={() => void share()}><Icon name={done ? 'check' : 'share'} size={16} />{done ? 'Link copied' : 'Share these numbers'}</button>;
}

/** Right under the result: keep these numbers as a property in Keyholder (they carry over after signup). */
function SaveCard({ tool, draft, text }: { tool: string; draft: Omit<ToolDraft, 'savedAt'>; text: string }) {
  const save = () => {
    saveToolDraft(draft);
    track('tool_save_property', { tool });
    track('cta_click', { location: `tool_${tool}_save` });
    window.location.href = '/#/start';
  };
  return (
    <div className="tl-save">
      <span className="lp-tile-ic lilac" aria-hidden><Icon name="home" size={20} /></span>
      <div><strong>Save this property in Keyholder</strong><p>{text}</p></div>
      <button type="button" className="btn primary" onClick={save}>Save it free<Icon name="next" size={16} /></button>
    </div>
  );
}

/**
 * Not ready to sign up: the analysis by email. The server writes the email from the inputs in this page's
 * address; tips by email only with the box ticked (it starts unticked).
 */
function EmailCard({ tool }: { tool: ToolId }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [news, setNews] = useState(false);
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState('');
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); if (!ok || state === 'sending') return;
    setState('sending'); setErr('');
    try {
      const r = await fetch('/api/tools/email', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Keyholder': '1' }, body: JSON.stringify({ email: email.trim(), tool, query: window.location.search, news, website: trap }) });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error || 'Could not send. Please try again.');
      track('generate_lead', { method: 'tool_email', tool });
      if (news) track('tool_news_optin', { tool });
      setState('sent');
    } catch (x) { setErr((x as Error).message); setState('idle'); }
  };
  if (state === 'sent') return <div className="tl-mail sent" role="status"><Icon name="check" size={18} /><span>Sent to <strong>{email.trim()}</strong>. It has a link back to these exact numbers.</span></div>;
  if (!open) return <button type="button" className="tl-mail-open" onClick={() => { setOpen(true); track('tool_email_open', { tool }); }}><Icon name="mail" size={16} />Not ready? Email me this analysis</button>;
  return (
    <form className="tl-mail" onSubmit={(e) => void send(e)}>
      <label htmlFor="tl-mail-to"><strong>Email me this analysis</strong></label>
      <div className="tl-mail-row">
        <input id="tl-mail-to" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <button className="btn primary" disabled={!ok || state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send'}</button>
      </div>
      <input className="tl-trap" tabIndex={-1} autoComplete="off" aria-hidden name="website" value={trap} onChange={(e) => setTrap(e.target.value)} />
      <label className="tl-check tl-mail-news"><input type="checkbox" checked={news} onChange={(e) => setNews(e.target.checked)} />Also send me occasional tips for landlords and buyers from Keyholder. Unsubscribe any time.</label>
      {err && <p className="tl-mail-err" role="alert">{err}</p>}
      <p className="tl-hint"><a href="/#/welcome/security#collect">How we use your email</a></p>
    </form>
  );
}

/** On a phone, while the results are out of view: the main number, pinned to the bottom of the screen. */
function Peek({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.querySelector('#tl-results > :first-child');
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const o = new IntersectionObserver(([e]) => setShow(!e.isIntersecting), { threshold: 0 });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  if (!show) return null;
  return (
    <a className={`tl-peek${tone ? ` ${tone}` : ''}`} href="#tl-results" onClick={(e) => { e.preventDefault(); document.getElementById('tl-results')?.scrollIntoView({ behavior: 'smooth' }); }}>
      <span>{label}</span><strong>{value}</strong><Icon name="next" size={16} />
    </a>
  );
}

function StartCard({ tool, title, text }: { tool: string; title: string; text: string }) {
  return (
    <aside className="tl-start">
      <div><h2>{title}</h2><p>{text}</p></div>
      <a className="btn primary" href="/#/start" onClick={() => track('cta_click', { location: `tool_${tool}` })}>Start free<Icon name="next" size={16} /></a>
    </aside>
  );
}

// ---------------- Page frame ----------------
function Frame({ path, children }: { path: string; children: ReactNode }) {
  return (
    <div className="lp tl">
      <header className="tl-top">
        <div className="lp-wrap tl-top-in">
          <a href="/" aria-label="Keyholder home"><Brand size={28} /></a>
          <nav aria-label="Calculators" className="tl-nav">
            {TOOLS.map((t) => <a key={t.path} href={t.path} className={path === t.path ? 'on' : ''} aria-current={path === t.path ? 'page' : undefined}>{t.short}</a>)}
          </nav>
          <a className="btn primary" href="/#/start" onClick={() => track('sign_up_click', { location: 'tools_header' })}>Start free</a>
        </div>
      </header>
      <main className="lp-wrap tl-main">{children}</main>
      <footer className="tl-foot">
        <div className="lp-wrap">
          <p><strong>Estimates only, not financial, legal or tax advice.</strong> Tax tables checked December 2026.</p>
          <p><a href="/tools">All calculators</a> · <a href="/">Keyholder</a>, property management for Canadian landlords · <a href="/#/welcome/security#rights">Privacy</a></p>
        </div>
      </footer>
    </div>
  );
}

function Head({ kicker, title, lede }: { kicker: string; title: string; lede: string }) {
  return (
    <div className="tl-head">
      <p className="lp-kicker">{kicker}</p>
      <h1 className="lp-h1">{title}</h1>
      <p className="lp-lede">{lede}</p>
    </div>
  );
}

// ---------------- The list ----------------
function Hub() {
  return (
    <>
      <Head kicker="Free calculators" title="Thinking of buying in Canada? Run the numbers." lede="Free. No account needed." />
      <div className="tl-cards">
        {TOOLS.map((t) => (
          <a key={t.path} href={t.path} className="tl-card">
            <span className={`lp-tile-ic big ${t.tone}`}><Icon name={t.icon} size={22} /></span>
            <h2>{t.title}</h2>
            <p>{t.d}</p>
            <span className="tl-card-go">Open<Icon name="next" size={16} /></span>
          </a>
        ))}
      </div>
      <StartCard tool="hub" title="Already a landlord?" text="Keyholder tracks rent, sends receipts and reminders, and gets your taxes ready. Free for your first 2 units." />
    </>
  );
}

// ---------------- Should I buy this rental? ----------------

function Rental() {
  const rates = useRates();
  const [v, set] = useParams(RENTAL_DEFAULTS, 'rental');
  const { r, rate, ltt, autoClosing, closing } = useMemo(() => runRental(v, rates), [v, rates]);
  const cf = r.monthly.cashFlow;
  const show = [1, 2, 3, 5, 10].map((y) => r.years[y - 1]).filter(Boolean);

  return (
    <>
      <Head kicker="Rental property calculator" title="Should you buy this rental?" lede="Enter the property. See the cash flow and return." />
      <div className="tl-layout">
        <form className="tl-form" onSubmit={(e) => e.preventDefault()}>
          <Group title="The property">
            <Num label="Price" prefix="$" step={5000} value={v.price} onChange={(n) => set({ price: n })} />
            <Pick label="Province" value={v.prov} options={PROVINCES} onChange={(p) => set({ prov: p, city: false })} />
            {LTT_CITY[v.prov] && <Check label={`In ${LTT_CITY[v.prov]}`} checked={v.city} onChange={(b) => set({ city: b })} />}
            <Num label="Rent a month" prefix="$" step={50} value={v.rent} onChange={(n) => set({ rent: n })} />
          </Group>
          <Group title="Mortgage">
            <Num label="Down payment" suffix="%" step={1} max={100} value={v.downPct} onChange={(n) => set({ downPct: n })} hint={money(r.down)} />
            <Num label="Interest rate" suffix="%" step={0.05} max={25} value={Math.round(rate * 100) / 100} onChange={(n) => set({ rate: n })} hint={v.rate < 0 ? 'Posted 5-year rate today.' : undefined} />
          </Group>
          <Group title="Costs">
            <Num label="Property tax a year" prefix="$" step={100} value={v.tax} onChange={(n) => set({ tax: n })} />
            <Num label="Insurance a year" prefix="$" step={100} value={v.ins} onChange={(n) => set({ ins: n })} />
            <Num label="Condo fees a month" prefix="$" step={25} value={v.condo} onChange={(n) => set({ condo: n })} />
          </Group>
          <Group title="More options" open={false}>
            <Num label="Closing costs" prefix="$" step={500} value={closing} onChange={(n) => set({ closing: n })}
              hint={v.closing >= 0 ? <button type="button" className="tl-linkbtn" onClick={() => set({ closing: -1 })}>Use our estimate ({money(autoClosing)})</button> : ltt.covered ? 'Includes land transfer tax.' : undefined} />
            <Pick label="Amortization" value={v.amort} options={[[20, '20 years'], [25, '25 years'], [30, '30 years']]} onChange={(n) => set({ amort: n })} />
            <Num label="Other income a month" prefix="$" step={25} value={v.other} onChange={(n) => set({ other: n })} />
            <Num label="Vacancy" suffix="%" step={0.5} max={100} value={v.vacancy} onChange={(n) => set({ vacancy: n })} />
            <Num label="Utilities a month" prefix="$" step={25} value={v.util} onChange={(n) => set({ util: n })} />
            <Num label="Repairs" suffix="% of rent" step={0.5} max={100} value={v.maint} onChange={(n) => set({ maint: n })} />
            <Num label="Big repairs saved" suffix="% of rent" step={0.5} max={100} value={v.reserve} onChange={(n) => set({ reserve: n })} />
            <Num label="Property manager" suffix="% of rent" step={0.5} max={100} value={v.mgmt} onChange={(n) => set({ mgmt: n })} />
            <Num label="Value growth a year" suffix="%" step={0.5} min={-20} max={30} value={v.grow} onChange={(n) => set({ grow: n })} />
            <Num label="Rent growth a year" suffix="%" step={0.5} min={-20} max={30} value={v.rentGrow} onChange={(n) => set({ rentGrow: n })} />
            <Num label="Cost growth a year" suffix="%" step={0.5} min={-20} max={30} value={v.costGrow} onChange={(n) => set({ costGrow: n })} />
            <Num label="Selling costs" suffix="%" step={0.5} max={20} value={v.sell} onChange={(n) => set({ sell: n })} />
          </Group>
        </form>

        <section className="tl-results" id="tl-results" aria-label="Results">
          <div className={`tl-big ${cf >= 0 ? 'good' : 'bad'}`}>
            <p className="tl-big-l">Cash flow each month</p>
            <p className="tl-big-v">{money(cf)}</p>
            <p className="tl-big-n">Break-even rent: {money(r.breakEvenRent)}</p>
          </div>
          <div className="tl-stats">
            <Stat label="Cap rate" value={pct(r.capRatePct)} />
            <Stat label="Cash-on-cash" value={pct(r.cashOnCashPct)} tone={r.cashOnCashPct >= 0 ? 'good' : 'bad'} />
            <Stat label="Cash to buy it" value={money(r.cashIn)} />
            <Stat label="Yearly return, 10 years" value={pct(r.annualReturnPct, 1)} />
          </div>
          <SaveCard tool="rental" text="Your numbers carry over to a free account."
            draft={{ from: 'rental', province: v.prov as Province, city: v.city && !!LTT_CITY[v.prov], price: v.price, down: r.down, ratePct: rate, amortYears: v.amort, rent: v.rent, propertyTax: v.tax, insurance: v.ins, closingCosts: closing, landTransferTax: ltt.covered ? ltt.total : undefined }} />
          <EmailCard tool="rental" />
          <h2 className="tl-h3">Each month</h2>
          <Rows rows={[
            ['Income', money(r.monthly.income)],
            ['Vacancy', money(-r.monthly.vacancy), 'minus'],
            ['Costs', money(-r.monthly.operating), 'minus'],
            [`Mortgage (${pct(rate)})`, money(-r.monthly.mortgage), 'minus'],
            ['Cash flow', money(cf), 'total'],
          ]} />
          <h2 className="tl-h3">Over 10 years</h2>
          <div className="tl-table-wrap">
            <table className="tl-table">
              <thead><tr><th>Year</th><th>Value</th><th>Owed</th><th>Equity</th><th>Cash flow</th></tr></thead>
              <tbody>{show.map((y) => <tr key={y.year}><td>{y.year}</td><td>{money(y.value)}</td><td>{money(y.owed)}</td><td>{money(y.equity)}</td><td>{money(y.cumulative)}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="tl-sum">Profit if sold after 10 years: <strong>{money(r.profit)}</strong></p>
          <Peek label="Cash flow each month" value={money(cf)} tone={cf >= 0 ? 'good' : 'bad'} />
          <div className="tl-share"><ShareLink tool="rental" /></div>
        </section>
      </div>
    </>
  );
}

// ---------------- Fixed or variable? ----------------
function FixedVariable() {
  const rates = useRates();
  const [v, set] = useParams(FV_DEFAULTS, 'fixed_variable');
  const { r, fixedPct, variablePct, flat } = useMemo(() => runFixedVariable(v, rates), [v, rates]);
  const be = r.breakEven;
  const line = (s: number) => (Math.abs(s) < 1 ? 'about the same' : s > 0 ? `saves ${money(s)}` : `costs ${money(-s)} more`);
  const verdict = Math.abs(flat.savings) < 1 ? 'Same cost' : `${flat.savings > 0 ? 'Variable' : 'Fixed'} saves ${money(Math.abs(flat.savings))}`;

  return (
    <>
      <Head kicker="Fixed vs variable mortgage" title="Fixed or variable?" lede="Compare the interest over your term, with today’s rates." />
      <div className="tl-layout">
        <form className="tl-form" onSubmit={(e) => e.preventDefault()}>
          <Group title="Your mortgage">
            <Num label="Mortgage amount" prefix="$" step={5000} value={v.amount} onChange={(n) => set({ amount: n })} />
            <Pick label="Term" value={v.term} options={[[1, '1 year'], [3, '3 years'], [5, '5 years']]} onChange={(n) => set({ term: n, fixed: -1 })} />
            <Num label="Fixed rate" suffix="%" step={0.05} max={25} value={Math.round(fixedPct * 100) / 100} onChange={(n) => set({ fixed: n })} hint={v.fixed < 0 ? 'Posted rate today.' : undefined} />
            <Num label="Variable rate" suffix="%" step={0.05} max={25} value={Math.round(variablePct * 100) / 100} onChange={(n) => set({ variable: n })} hint={v.variable < 0 ? 'Prime rate today.' : undefined} />
          </Group>
          <Group title="More options" open={false}>
            <Pick label="Amortization left" value={v.amort} options={[[15, '15 years'], [20, '20 years'], [25, '25 years'], [30, '30 years']]} onChange={(n) => set({ amort: n })} />
            <div className="tl-field tl-wide">
              <label htmlFor="f-guess">Your guess for rates: {v.guess > 0 ? '+' : ''}{v.guess.toFixed(2)} points</label>
              <input id="f-guess" className="tl-range" type="range" min={-3} max={3} step={0.25} value={v.guess} onChange={(e) => set({ guess: Number(e.target.value) })} />
            </div>
          </Group>
        </form>

        <section className="tl-results" id="tl-results" aria-label="Results">
          <div className={`tl-big ${flat.savings >= 0 ? 'good' : 'bad'}`}>
            <p className="tl-big-l">If rates stay the same</p>
            <p className="tl-big-v">{verdict}</p>
            <p className="tl-big-n">
              {be === null ? 'One costs less whatever rates do.'
                : be >= 0 ? <>Unless variable rises over <strong>{be.toFixed(2)} points</strong>.</>
                  : <>Unless variable falls over <strong>{Math.abs(be).toFixed(2)} points</strong>.</>}
            </p>
          </div>
          <div className="tl-vs">
            <div className="tl-vs-col">
              <p className="tl-big-l">Fixed {pct(fixedPct)}</p>
              <p className="tl-big-v">{money(r.fixed.firstPayment)}<small>/month</small></p>
            </div>
            <div className="tl-vs-col">
              <p className="tl-big-l">Variable {pct(variablePct)}</p>
              <p className="tl-big-v">{money(r.variablePayment)}<small>/month</small></p>
            </div>
          </div>
          <EmailCard tool="fixed_variable" />
          <h2 className="tl-h3">If rates move</h2>
          <div className="tl-table-wrap">
            <table className="tl-table">
              <thead><tr><th>Variable rate</th><th>Interest</th><th>Vs fixed</th></tr></thead>
              <tbody>
                <tr className="tl-fixed-row"><td>Fixed, {pct(fixedPct)}</td><td>{money(r.fixed.totalInterest)}</td><td>—</td></tr>
                {r.scenarios.map((s) => (
                  <tr key={s.id}>
                    <td>{s.label}{s.id === 'custom' ? ` (${s.changePct > 0 ? '+' : ''}${s.changePct.toFixed(2)})` : ''}</td>
                    <td>{money(s.variable.totalInterest)}</td>
                    <td className={s.savings >= 0 ? 'good' : 'bad'}>{line(s.savings)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tl-hint">Breaking a fixed mortgage usually costs more than a variable one. Trigger rate: {pct(r.triggerPct)}.</p>
          <Peek label="If rates stay the same" value={verdict} tone={flat.savings >= 0 ? 'good' : 'bad'} />
          <div className="tl-share"><ShareLink tool="fixed_variable" /></div>
        </section>
      </div>
    </>
  );
}

// ---------------- Closing costs ----------------
function Closing() {
  const [v, set] = useParams(CLOSING_DEFAULTS, 'closing');
  const r = useMemo(() => runClosing(v), [v]);
  const covered = (LTT_COVERED as readonly string[]).includes(v.prov);

  return (
    <>
      <Head kicker="Closing costs calculator" title="How much cash do you need to close?" lede="Land transfer tax, mortgage insurance and other closing costs." />
      <div className="tl-layout">
        <form className="tl-form" onSubmit={(e) => e.preventDefault()}>
          <Group title="The home">
            <Num label="Price" prefix="$" step={5000} value={v.price} onChange={(n) => set({ price: n })} />
            <Pick label="Province" value={v.prov} options={PROVINCES} onChange={(p) => set({ prov: p, city: false })} />
            {LTT_CITY[v.prov] && <Check label={`In ${LTT_CITY[v.prov]}`} checked={v.city} onChange={(b) => set({ city: b })} />}
            {!covered && <Num label="Transfer tax or fees" prefix="$" step={100} value={v.manual} onChange={(n) => set({ manual: n })} />}
            {(v.prov === 'ON' || v.prov === 'BC') && <Check label="First-time buyer" checked={v.first} onChange={(b) => set({ first: b })} />}
            <Num label="Down payment" prefix="$" step={5000} value={v.down} onChange={(n) => set({ down: n })} hint={`Minimum ${money(Math.ceil(r.minDown))}`} />
          </Group>
          <Group title="More options" open={false}>
            <Pick label="Amortization" value={v.amort} options={[[25, '25 years'], [30, '30 years']]} onChange={(n) => set({ amort: n })} />
            <Num label="Lawyer or notary" prefix="$" step={100} value={v.legal} onChange={(n) => set({ legal: n })} />
            <Num label="Home inspection" prefix="$" step={50} value={v.inspect} onChange={(n) => set({ inspect: n })} />
            <Num label="Title insurance" prefix="$" step={50} value={v.title} onChange={(n) => set({ title: n })} />
            <Num label="Appraisal" prefix="$" step={50} value={v.appraise} onChange={(n) => set({ appraise: n })} />
            <Num label="Adjustments" prefix="$" step={100} value={v.adjust} onChange={(n) => set({ adjust: n })} />
            <Num label="Moving and other" prefix="$" step={100} value={v.moving} onChange={(n) => set({ moving: n })} />
          </Group>
        </form>

        <section className="tl-results" id="tl-results" aria-label="Results">
          <div className="tl-big">
            <p className="tl-big-l">Cash needed on closing day</p>
            <p className="tl-big-v">{money(r.cashToClose)}</p>
            <p className="tl-big-n">{money(Math.min(v.down, v.price))} down + {money(r.closingCosts)} closing costs</p>
          </div>
          {!r.insurance.allowed && <p className="tl-warn"><Icon name="alert" size={16} />{r.insurance.reason}</p>}
          <SaveCard tool="closing" text="Keep these costs for your taxes when you sell."
            draft={{ from: 'closing', province: v.prov as Province, city: v.city && !!LTT_CITY[v.prov], price: v.price, down: Math.min(v.down, v.price), amortYears: v.amort, closingCosts: r.closingCosts, landTransferTax: r.transferTax }} />
          <EmailCard tool="closing" />
          <h2 className="tl-h3">Closing costs</h2>
          <Rows rows={[
            ...(r.tax.covered ? r.tax.lines.map((l) => [l.label, money(l.amount), l.amount < 0 ? 'minus' : undefined] as [string, string, 'minus' | undefined]) : [['Transfer tax or fees', money(r.transferTax)] as [string, string]]),
            ...(r.insurance.salesTax ? [['Tax on mortgage insurance', money(r.insurance.salesTax)] as [string, string]] : []),
            ...r.others.filter((o) => o.amount > 0).map((o) => [o.label, money(o.amount)] as [string, string]),
            ['Total', money(r.closingCosts), 'total'],
          ]} />
          {r.insurance.needed && r.insurance.allowed && <>
            <h2 className="tl-h3">Mortgage</h2>
            <Rows rows={[[`Insurance (${pct(r.insurance.ratePct)}), added to the loan`, money(r.insurance.premium)], ['Mortgage', money(r.mortgage), 'total']]} />
          </>}
          {r.tax.covered && <p className="tl-hint">Source: {LTT_SOURCES[v.prov]}.</p>}
          <Peek label="Cash needed to close" value={money(r.cashToClose)} />
          <div className="tl-share"><ShareLink tool="closing" /></div>
        </section>
      </div>
    </>
  );
}


// ---------------- The page ----------------
const TITLES: Record<string, string> = {
  '/tools': 'Free real estate calculators for Canadian buyers and investors · Keyholder',
  '/tools/rental-property-calculator': 'Rental property calculator (Canada): cash flow, cap rate & ROI · Keyholder',
  '/tools/fixed-vs-variable-mortgage': 'Fixed vs variable mortgage calculator (Canada, today’s rates) · Keyholder',
  '/tools/closing-costs-calculator': 'Closing costs & land transfer tax calculator (Ontario, Toronto, BC, Quebec) · Keyholder',
};

export function ToolsPage() {
  const path = toolPath();
  const known = path in TITLES;
  useEffect(() => {
    if (!known) { window.location.replace('/tools'); return; }
    document.title = TITLES[path];
    sitePageView(path);
  }, [path, known]);
  if (!known) return null;
  return (
    <Frame path={path}>
      {path === '/tools' && <Hub />}
      {path === '/tools/rental-property-calculator' && <Rental />}
      {path === '/tools/fixed-vs-variable-mortgage' && <FixedVariable />}
      {path === '/tools/closing-costs-calculator' && <Closing />}
    </Frame>
  );
}
