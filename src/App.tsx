import { useEffect, useMemo, useState } from 'react';
import * as sync from './data/sync';
import { resumePlaidOAuth } from './data/plaid';
import { ApplyPage, applySlug } from './screens/Apply';
import { TenantLinkPage, tenantToken } from './screens/TenantLink';
import { CoApplyPage, coToken } from './screens/CoApply';
import { WatchPage, isWatchPage } from './screens/Watch';
import { ToolsPage, isToolsPage } from './screens/Tools';
import { JobPage, PortalPage, isPortalPage, jobToken } from './screens/Portal';
import { trackPath } from './components/BackCrumb';
import { HashRouter, MemoryRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { embedded } from './components/ui';
import { StoreProvider, useStore } from './data/store';
import { needsYouCount } from './lib/tray';
import { Icon } from './components/Icon';
import { Brand } from './components/Brand';
import { ExpenseForm, MarkRentPaid } from './components/forms';
import { Onboarding } from './screens/Onboarding';
import { Today } from './screens/Today';
import { Portfolio } from './screens/Portfolio';
import { PropertyDetail } from './screens/PropertyDetail';
import { TenantDetail } from './screens/TenantDetail';
import { ExpensesPage } from './screens/Money';
import { FindTenantPage, Rentals, TenantsPage } from './screens/Rentals';
import { IncomePage, Paperwork } from './screens/Paperwork';
import { Settings } from './screens/Settings';
import { RepairsPage } from './screens/Repairs';
import { Landing } from './screens/Landing';
import { SignIn } from './screens/Account';
import { AuthLinks } from './screens/AuthLinks';
import { Support } from './screens/Support';
import { AnnouncementBar } from './support/Announcement';
import { UpdateBar } from './components/UpdateBar';
import { BioOffer } from './components/TwoStep';
import { SampleBanner, Tour, HelpButton, HelpPage } from './components/Guide';
import { SetupCircle } from './components/Setup';
import { allActions, searchActions } from './lib/actions';
import { RailSearch } from './components/ActionSearch';

export function App() {
  // The public application form (keyholder.cloud/apply/<listing>): no account, no app around it.
  const slug = applySlug();
  if (slug) return <ApplyPage slug={slug} />;
  // A tenant's own link (keyholder.cloud/t/<token>): their inspection report or lease.
  const token = tenantToken();
  if (token) return <TenantLinkPage token={token} />;
  // A co-applicant's own link (keyholder.cloud/co/<token>): they send their ID, credit score and pay stubs.
  const co = coToken();
  if (co) return <CoApplyPage token={co} />;
  // The tenant portal (keyholder.cloud/portal) and a contractor's job page (keyholder.cloud/job/<token>).
  if (isPortalPage()) return <PortalPage />;
  const job = jobToken();
  if (job) return <JobPage token={job} />;
  // The product video on its own page, for sharing (keyholder.cloud/watch).
  if (isWatchPage()) return <WatchPage />;
  // Free calculators for buyers and investors (keyholder.cloud/tools/…).
  if (isToolsPage()) return <ToolsPage />;
  return (
    <StoreProvider>
      {embedded ? <MemoryRouter><Root /></MemoryRouter> : <HashRouter><Root /></HashRouter>}
    </StoreProvider>
  );
}

function useTheme() {
  const { state } = useStore();
  useEffect(() => {
    const el = document.documentElement;
    if (state.profile.theme === 'system') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', state.profile.theme);
    document.body.classList.toggle('grain', state.profile.paperGrain);
  }, [state.profile.theme, state.profile.paperGrain]);
}

function Root() {
  const { state } = useStore();
  const loc = useLocation();
  useTheme();
  // The landing page is the front door; /welcome shows it again from inside the app.
  const onStart = loc.pathname === '/start' || loc.pathname.startsWith('/start/');
  // The app opens for a signed-in account (admin sees the sample). Anyone else, including an old demo
  // left in the browser, is a visitor: the website, Sign in and signup all work for them.
  const p = state.profile;
  const signedIn = !!p.account?.signedIn;
  const inApp = p.onboarded && (signedIn || (!p.account && !p.sample));
  if (loc.pathname.startsWith('/welcome')) return <Landing />;
  // Pages opened from emails (reset password, confirm email, team invite) and the return from Google.
  if (/^\/(reset|verify|auth)(\/|$)/.test(loc.pathname)) return <AuthLinks />;
  // admin / admin: the support dashboard. Anyone else asking for it gets their own home instead.
  if (loc.pathname.startsWith('/support') && signedIn && p.account?.provider === 'admin') return <Routes><Route path="/support/*" element={<Support />} /></Routes>;
  if (loc.pathname.startsWith('/signin')) return signedIn ? <Navigate to={p.account?.provider === 'admin' ? '/support' : '/today'} replace /> : <SignIn />;
  // The Keyholder team sees only the support dashboard (the preview's admin / admin too): no landlord app behind it.
  if (signedIn && p.account?.provider === 'admin') return <Navigate to="/support" replace />;
  // Signed up but the questions are not done yet: back to the questions (the website stays open to them).
  const unfinished = signedIn && !p.onboarded && !p.sample && (p.account?.provider === 'google' || p.account?.provider === 'email');
  if (unfinished) return onStart ? <Onboarding /> : <Navigate to="/start/1" replace />;
  if (!inApp) return onStart ? <Onboarding /> : <Landing />;
  return <Shell />;
}

function Shell() {
  const { state, today, toasts } = useStore();
  const [capture, setCapture] = useState(false);
  const [pay, setPay] = useState(false);
  const loc = useLocation();
  const navigate = useNavigate();
  // Badge on Home = everything under "Needs you now".
  const count = useMemo(() => needsYouCount(state, today), [state, today]);

  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  // Remember the visit before today's, for "Since your last visit" on Home.
  const { act } = useStore();
  useEffect(() => { if (state.profile.lastVisit !== today) act.setProfile({ prevVisit: state.profile.lastVisit, lastVisit: today }); }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back from a bank's own sign-in page (RBC, TD…): Plaid's window carries on, then the bank is connected.
  useEffect(() => {
    resumePlaidOAuth().then((r) => { if (r) { void sync.refresh(); act.say(`${r.bank} connected.${r.added ? ` ${r.added} transaction${r.added === 1 ? '' : 's'} read.` : ''}`); } }, (e) => act.say((e as Error).message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Desktop keyboard shortcuts (PRD §12): P = log a payment, E = add an expense, T = open the tray.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || document.querySelector('.drawer')) return;
      if (e.key === 'p') { e.preventDefault(); setPay(true); }
      if (e.key === 'e') { e.preventDefault(); setCapture(true); }
      if (e.key === 't') { e.preventDefault(); navigate('/todo'); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navigate]);

  // The menu, in order. Settings sits at the foot of the side menu.
  const nav = [
    { to: '/today', label: 'Home', icon: 'home', badge: true },
    { to: '/portfolio', label: 'Portfolio', icon: 'chart' },
    { to: '/rentals', label: 'Rentals', icon: 'rent' },
    { to: '/tenants', label: 'Tenants', icon: 'users' },
    { to: '/income', label: 'Income', icon: 'cash' },
    { to: '/expenses', label: 'Expenses', icon: 'receipt' },
    { to: '/paperwork', label: 'Paperwork', icon: 'paper' },
    { to: '/paperwork/taxes', label: 'Taxes', icon: 'percent' },
  ];
  const isOn = (to: string) => to === '/rentals' ? loc.pathname.startsWith('/rentals') || loc.pathname.startsWith('/rent/property')
    : to === '/tenants' ? loc.pathname.startsWith('/tenants') || loc.pathname.startsWith('/rent/tenant')
      : to === '/paperwork' ? loc.pathname.startsWith('/paperwork') && !loc.pathname.startsWith('/paperwork/taxes')
        : loc.pathname.startsWith(to);
  // Back goes to the page you came from.
  useEffect(() => { trackPath(loc.pathname + loc.search); }, [loc.pathname, loc.search]);

  return (
    <div className="shell">
      <aside className="rail" aria-label="Main">
        <Link to="/welcome" className="brand" title="About Keyholder"><Brand size={28} /></Link>
        <RailSearch />
        {nav.map((n) => <NavLink key={n.to} to={n.to} data-tour={n.to.slice(1)} className={() => `nav-link${isOn(n.to) ? ' active' : ''}`}><Icon name={n.icon} />{n.label}{n.badge && count > 0 && <span className="badge" aria-label={`${count} things need you`}>{count}</span>}</NavLink>)}
        <div className="rail-foot">
          <HelpButton />
        </div>
      </aside>

      <div className="main">
        <div className="mobile-top">
          <Link to="/welcome" className="brand" style={{ margin: 0 }}><Brand size={24} /></Link>
          <span className="top-tools" data-tour="account"><SetupCircle /><SettingsIcon /></span>
        </div>
        <div className="top-tools desk"><span className="top-tools" data-tour="account"><SetupCircle /><SettingsIcon /></span></div>
        <main>
          <UpdateBar />
          <AnnouncementBar where="app" />
          <BioOffer />
          <SampleBanner />
          <Routes>
            <Route path="/" element={<Navigate to="/today" replace />} />
            <Route path="/today" element={<Today />} />
            <Route path="/portfolio" element={<Portfolio />} />
            <Route path="/portfolio/:tab" element={<Portfolio />} />
            <Route path="/rentals" element={<Rentals />} />
            <Route path="/tenants" element={<TenantsPage />} />
            <Route path="/find" element={<FindTenantPage />} />
            <Route path="/rent" element={<Navigate to="/rentals" replace />} />
            <Route path="/income" element={<IncomePage />} />
            <Route path="/income/bills" element={<IncomePage />} />
            <Route path="/expenses" element={<ExpensesPage />} />
            <Route path="/taxes" element={<Navigate to="/paperwork/taxes" replace />} />
            <Route path="/money/tax" element={<Navigate to="/paperwork/taxes" replace />} />
            <Route path="/money/worth-it" element={<Navigate to="/portfolio" replace />} />
            <Route path="/money/bank" element={<Navigate to="/settings#rent-tracking" replace />} />
            <Route path="/more" element={<More />} />
            <Route path="/rent/property/:id" element={<Keyed><PropertyDetail /></Keyed>} />
            <Route path="/rent/property/:id/:tab" element={<Keyed><PropertyDetail /></Keyed>} />
            <Route path="/rent/tenant/:id" element={<Keyed><TenantDetail /></Keyed>} />
            <Route path="/money" element={<Navigate to="/expenses" replace />} />
            <Route path="/money/expenses" element={<Navigate to="/expenses" replace />} />
            <Route path="/paperwork/expenses" element={<Navigate to="/expenses" replace />} />
            <Route path="/paperwork/income" element={<Navigate to="/income" replace />} />
            <Route path="/paperwork/receipts" element={<Navigate to="/income" replace />} />
            <Route path="/money/cash-flow" element={<Navigate to="/portfolio/returns" replace />} />
            <Route path="/money/summary" element={<Navigate to="/portfolio/returns" replace />} />
            <Route path="/paperwork" element={<Paperwork />} />
            <Route path="/paperwork/:tab" element={<Paperwork />} />
            <Route path="/todo" element={<Navigate to="/today" replace />} />
            <Route path="/tray" element={<Navigate to="/today" replace />} />
            <Route path="/repairs" element={<RepairsPage />} />
            <Route path="/repairs/:tab" element={<RepairsPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/:tab" element={<Settings />} />
            <Route path="*" element={<Navigate to="/today" replace />} />
          </Routes>
        </main>
      </div>

      <nav className="bottombar" aria-label="Main">
        <NavLink to="/today"><Icon name="home" />Home{count > 0 && <span className="badge">{count}</span>}</NavLink>
        <NavLink to="/income" data-tour="income"><Icon name="cash" />Income</NavLink>
        <NavLink to="/rentals" data-tour="rentals" className={({ isActive }) => (isActive || loc.pathname.startsWith('/rent/') ? 'active' : '')}><Icon name="rent" />Rentals</NavLink>
        <NavLink to="/expenses" data-tour="expenses"><Icon name="receipt" />Expenses</NavLink>
        <NavLink to="/more" data-tour="more" className={['/portfolio', '/paperwork', '/more', '/tenants'].some((x) => loc.pathname.startsWith(x)) ? 'active' : ''}><Icon name="menu" />More</NavLink>
      </nav>

      {capture && <ExpenseForm onClose={() => setCapture(false)} />}
      {pay && <MarkRentPaid onClose={() => setPay(false)} />}
      <Tour />
      <div className="toasts" aria-live="polite">{toasts.map((t) => <div className="toast" key={t.id}>{t.text}</div>)}</div>
    </div>
  );
}

/** Top right in the app: a Settings button; on the Settings page, a Sign out button next to it (icon and word). */
function SettingsIcon() {
  const { act } = useStore();
  const navigate = useNavigate();
  const onSettings = useLocation().pathname.startsWith('/settings');
  return (
    <>
      <NavLink to="/settings" className="top-btn" aria-label="Settings"><Icon name="settings" size={22} /><span>Settings</span></NavLink>
      {onSettings && <button className="top-btn signout-icon" aria-label="Sign out" onClick={() => { act.signOut(); navigate('/welcome'); }}><Icon name="logout" size={22} /><span>Sign out</span></button>}
    </>
  );
}

/** Phone "More" menu: big, plain buttons for the pages not in the bottom bar. */
function More() {
  const items = [
    { to: '/tenants', icon: 'users', label: 'Tenants', sub: 'Everyone renting from you, and where' },
    { to: '/portfolio', icon: 'chart', label: 'Portfolio', sub: 'What your properties are worth and earn' },
    { to: '/paperwork', icon: 'paper', label: 'Paperwork', sub: 'Leases, notices and forms' },
    { to: '/paperwork/taxes', icon: 'percent', label: 'Taxes', sub: 'Your rental tax return, year by year' },
  ];
  const { state, today } = useStore();
  const [q, setQ] = useState('');
  const actions = useMemo(() => allActions(state, today), [state, today]);
  const found = useMemo(() => searchActions(actions, q), [actions, q]);
  return (
    <div className="page">
      <h1 className="sr-only">More</h1>
      <label className="action-search more-top"><Icon name="search" size={22} /><input id="action-search" type="search" className="input" placeholder="What do you want to do?" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" aria-label="Search for something to do" />{q && <button type="button" className="as-clear" aria-label="Clear" onClick={() => setQ('')}><Icon name="close" size={16} /></button>}</label>
      {q.trim() ? (
        <div className="more-list" id="action-results" role="list">{found.length ? found.map((x) => (
          <Link key={x.to + x.label} to={x.to} className="more-item" role="listitem"><Icon name={x.icon} size={22} /><span><strong>{x.label}</strong>{x.sub && <span>{x.sub}</span>}</span><Icon name="next" /></Link>
        )) : <p className="soft" id="action-none">Nothing matches "{q.trim()}". Try a word like rent, lease, unit or receipt.</p>}</div>
      ) : (
      <div className="more-list">{items.map((i) => (
        <Link key={i.to} to={i.to} className="more-item"><Icon name={i.icon} size={26} /><span><strong>{i.label}</strong><span>{i.sub}</span></span><Icon name="next" /></Link>
      ))}<HelpButton variant="more" /></div>
      )}
    </div>
  );
}

/** Re-mount a page when its :id changes, so open panels and form state never carry over to another record. */
function Keyed({ children }: { children: React.ReactNode }) {
  const { id } = useParams();
  return <div key={id}>{children}</div>;
}
