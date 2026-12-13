import { useEffect, useState, type FormEvent } from 'react';
import { siteSignUp, track } from '../lib/analytics';
import { GoogleG } from '../components/GoogleG';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PREVIEW_LOGINS, useStore } from '../data/store';
import { Icon } from '../components/Icon';
import { Brand } from '../components/Brand';
import { SceneWelcome } from '../components/Art';
import { api, ApiError, getConn, isStaff, serverMode, setUser, type ServerUser } from '../data/api';
import * as sync from '../data/sync';
import { bioName, canUseBiometrics, deviceKind, passkeyEmails, rememberPasskeyHere, reportBio, TwoStepCode } from '../components/TwoStep';
import { startAuthentication } from '@simplewebauthn/browser';

// Sign up / sign in. With the Keyholder server (Stage 2), accounts are real: email and password (or Google,
// when it is set up on the server), and the data is saved to the account. Without a server (the Claude
// preview) it works as in Stage 1: "Continue with Google" opens a stand-in picker and the email link is simulated.

export type Who = { provider: 'google' | 'email'; email: string; name: string };

const nameFromEmail = (e: string) => e.split('@')[0].split(/[._-]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

/** Google sign-in: the stand-in picker without a server; with a server, only when Google is set up there. */
export const googleOn = () => !serverMode() || !!getConn().config?.google;
/** Real Google sign-in: leaves for Google and comes back to #/auth/google. */
export function startGoogle(intent: 'signin' | 'signup') { track(intent === 'signup' ? 'sign_up_google_start' : 'sign_in_google_start'); window.location.assign(`/api/auth/google/start?intent=${intent}`); }

/** After a real sign-in: the team goes to the support dashboard; a landlord gets their data from the server. */
export async function afterSignIn(user: ServerUser, act: ReturnType<typeof useStore>['act'], nav: (to: string) => void) {
  setUser(user);
  if (isStaff(user)) { act.signInTeam(user.email, user.name); nav('/support'); return; }
  const r = await sync.hydrate();
  if (r === 'empty') {
    // Signed up but the questions are not done yet (or just back from Google): the questions open.
    act.createAccount({ provider: user.google && !user.hasPassword ? 'google' : 'email', email: user.email, name: user.name });
    nav('/start/1');
    return;
  }
  nav('/today');
}

/** The standard multicolour "G", used on the Continue with Google button. */

export function GoogleButton({ label = 'Continue with Google', onClick }: { label?: string; onClick: () => void }) {
  return <button type="button" className="btn acct-google" onClick={onClick}><GoogleG />{label}</button>;
}

/** Stand-in for Google's account chooser (preview only). Asks for no password. */
export function GooglePicker({ onPick, onClose }: { onPick: (w: Who) => void; onClose: () => void }) {
  const { state } = useStore();
  const [other, setOther] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const known = state.profile.account?.provider === 'google' ? [{ name: state.profile.account.name, email: state.profile.account.email }] : [];
  const choices = known.length ? known : [{ name: 'Alex Morgan', email: 'alex.morgan@gmail.com' }];
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return createPortal(
    <div className="acct-modal" role="dialog" aria-modal="true" aria-labelledby="gp-title">
      <div className="scrim" onClick={onClose} />
      <div className="acct-modal-card">
        <div className="acct-modal-head"><span className="acct-preview-tag">Preview</span><span>Stand-in for Google sign-in</span><button className="btn ghost small" onClick={onClose} aria-label="Cancel"><Icon name="close" size={18} /></button></div>
        <h2 id="gp-title">Choose an account</h2>
        <p className="small soft">to continue to Keyholder</p>
        {!other ? (
          <ul className="acct-list">
            {choices.map((c) => (
              <li key={c.email}><button onClick={() => onPick({ provider: 'google', email: c.email, name: c.name })}>
                <span className="acct-av" aria-hidden>{c.name[0]}</span><span><strong>{c.name}</strong><span>{c.email}</span></span>
              </button></li>
            ))}
            <li><button onClick={() => setOther(true)}><span className="acct-av other" aria-hidden><Icon name="user" size={18} /></span><span><strong>Use another account</strong></span></button></li>
          </ul>
        ) : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); if (validEmail(email)) onPick({ provider: 'google', email: email.trim(), name: name.trim() || nameFromEmail(email) }); }}>
            <div className="field"><label htmlFor="gp-name">Your name</label><input id="gp-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" autoFocus /></div>
            <div className="field"><label htmlFor="gp-email">Gmail address</label><input id="gp-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
            <div className="btn-row"><button type="button" className="btn ghost" onClick={() => setOther(false)}>Back</button><button className="btn primary" disabled={!validEmail(email)}>Continue</button></div>
          </form>
        )}
        <p className="tiny faint acct-note">Preview: this stands in for Google sign-in. Nothing is sent to Google yet, and Keyholder never asks for your Google password.</p>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Signup with email: first and last name and email, plus a password with the server (it creates the account
 * there). Without a server (the Claude preview) the email link is simulated.
 */
export function EmailSignup({ onDone }: { onDone: (w: Who) => void }) {
  const server = serverMode();
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<{ text: string; signIn?: boolean } | null>(null);
  const name = `${first.trim()} ${last.trim()}`.trim();
  const ready = validEmail(email) && !!first.trim() && !!last.trim() && (!server || pass.length >= 8);
  if (sent) return (
    <div className="acct-sent" role="status">
      <Icon name="mail" size={22} />
      <div><strong>Check your email</strong><p className="small soft">We sent a sign-in link to {email}. Tap it to finish. No password needed.</p>
        <div className="btn-row"><button className="btn primary" onClick={() => onDone({ provider: 'email', email: email.trim(), name })}>Open the link (preview)</button><button className="btn ghost" onClick={() => setSent(false)}>Use a different email</button></div>
      </div>
    </div>
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    if (!server) { setSent(true); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api<{ user: ServerUser }>('POST', '/api/auth/signup', { name, email: email.trim(), password: pass });
      setUser(r.user);
      siteSignUp('email');
      onDone({ provider: 'email', email: r.user.email, name: r.user.name });
    } catch (x) {
      setErr({ text: (x as Error).message, signIn: x instanceof ApiError && x.status === 409 });
    } finally { setBusy(false); }
  };
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { f(e.target.value); setErr(null); };
  return (
    <form className="acct-email acct-signup" onSubmit={submit}>
      <div className="acct-names">
        <div className="field"><label htmlFor="ob-first">First name</label><input id="ob-first" className="input" value={first} onChange={edit(setFirst)} autoComplete="given-name" autoCapitalize="words" /></div>
        <div className="field"><label htmlFor="ob-last">Last name</label><input id="ob-last" className="input" value={last} onChange={edit(setLast)} autoComplete="family-name" autoCapitalize="words" /></div>
      </div>
      <div className="field"><label htmlFor="ob-email">Email</label><input id="ob-email" type="email" className="input" placeholder="you@example.com" value={email} onChange={edit(setEmail)} autoComplete="email" /></div>
      {server && (
        <div className="field"><label htmlFor="ob-pass">Create a password</label>
          <span className="acct-pass">
            <input id="ob-pass" type={show ? 'text' : 'password'} className="input" placeholder="8 characters or more" value={pass} onChange={edit(setPass)} autoComplete="new-password" />
            <button type="button" className="btn ghost small" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
          </span>
        </div>
      )}
      {err && <p className="small acct-error" role="alert">{err.text} {err.signIn && <Link to="/signin">Sign in</Link>}</p>}
      <button className="btn primary" disabled={!ready || busy}>{!server ? 'Continue with email' : busy ? 'Creating your account…' : 'Create my account'}</button>
      <p className="tiny soft consent-line">By creating an account you agree to the <Link to="/welcome/security#terms" target="_blank">terms of use</Link> and how we handle your information in <Link to="/welcome/security" target="_blank">Security &amp; privacy</Link>.</p>
    </form>
  );
}

/** The Sign in page (#/signin). */
export function SignIn() {
  const { state, act } = useStore();
  const nav = useNavigate();
  const [picker, setPicker] = useState(false);
  const [unknown, setUnknown] = useState<string | null>(null);
  const params = new URLSearchParams(useLocation().search);
  const googleFailed = params.get('error') === 'google';
  const expired = params.get('expired') === '1';
  // Two-step sign-in: the password (or Google, or a new password) was right; the code from the app comes next.
  const [ticket, setTicket] = useState(params.get('twostep') ?? '');
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const acct = state.profile.account;
  const done = (w: Who) => {
    setPicker(false);
    if (acct && acct.email.toLowerCase() === w.email.toLowerCase()) { act.signIn(); nav('/today'); }
    else setUnknown(w.email);
  };
  return (
    <div className="acct-page">
      <div className="acct-top"><Link to="/welcome" aria-label="Keyholder home"><Brand size={28} /></Link><Link className="btn ghost" to="/welcome"><Icon name="back" size={16} />Back<span className="hide-xs"> to website</span></Link></div>
      <div className="acct-card">
        {!ticket && <div className="acct-art" aria-hidden><SceneWelcome /></div>}
        {!ticket && <><h1>Welcome back</h1><p className="soft">Sign in to see your rent, bills and paperwork.</p></>}
        {ticket ? (
          <TwoStepCode ticket={ticket} onSignedIn={(u) => afterSignIn(u, act, nav)} onBack={() => { setTicket(''); nav('/signin'); }} />
        ) : unknown ? (
          <div className="callout warn" role="alert">
            <p style={{ margin: 0 }}><strong>No Keyholder account for {unknown} yet.</strong> It takes 2 minutes to set one up.</p>
            <div className="btn-row" style={{ marginTop: 12 }}><Link className="btn primary" to="/start">Create a free account</Link><button className="btn ghost" onClick={() => setUnknown(null)}>Try another account</button></div>
          </div>
        ) : (
          <>
            {googleFailed && <p className="small acct-error" role="alert">Google sign-in did not work. Try again, or use your email.</p>}
            {expired && <p className="callout" role="status">You were signed out. Sign in again: your changes are kept on this device.</p>}
            {googleOn() && <>
              <GoogleButton onClick={() => (serverMode() ? startGoogle('signin') : setPicker(true))} />
              <div className="acct-or"><span>or</span></div>
            </>}
            <CentralLogin onAccount={(email) => done({ provider: 'email', email, name: '' })} onTwoStep={setTicket} />
          </>
        )}
        <p className="small soft acct-switch">New to Keyholder? <Link to="/start">Create a free account</Link></p>
      </div>
      {picker && <GooglePicker onPick={done} onClose={() => setPicker(false)} />}
    </div>
  );
}

/**
 * One sign-in form for everyone. test / test opens the demo (sample properties), admin / admin opens the
 * sample support dashboard. Those two are a lock, not security (they sit in the website's code) and only
 * ever show sample data. Everything else is a real sign-in: with the server, email and password are checked
 * there (and the Keyholder team lands on the live support dashboard; "admin" with the team's own password
 * works too); without one (the Claude preview), it opens the account saved in this browser.
 */
function CentralLogin({ onAccount, onTwoStep }: { onAccount: (email: string) => void; onTwoStep: (ticket: string) => void }) {
  const { act } = useStore();
  const nav = useNavigate();
  const [user, setUserName] = useState('');
  const [pass, setPass] = useState('');
  const [wrong, setWrong] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const server = serverMode();
  // The sample logins (test / test, admin / admin) only exist where there are no real accounts (the Claude preview).
  const preview = !server;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const u = user.trim().toLowerCase();
    if (preview) for (const kind of ['demo', 'admin'] as const) {
      if (u !== PREVIEW_LOGINS[kind].username) continue;
      if (pass === PREVIEW_LOGINS[kind].password) { act.signInPreview(kind); nav(kind === 'admin' ? '/support' : '/today'); return; }
      // With the server, "admin" and the team's own password is the real team login (live dashboard).
      if (server && kind === 'admin') break;
      setWrong(true); return;
    }
    if (!validEmail(u) && !(server && u === 'admin')) { setWrong(true); return; }
    if (!server) { onAccount(user.trim()); return; }
    setBusy(true); setErr('');
    try {
      const r = await api<{ user?: ServerUser; twoStep?: boolean; ticket?: string }>('POST', '/api/auth/login', { email: user.trim(), password: pass });
      if (r.twoStep && r.ticket) { onTwoStep(r.ticket); return; }
      await afterSignIn(r.user!, act, nav);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { f(e.target.value); setWrong(false); setErr(''); };
  // Face ID sign-in: on a device where this account added Face ID, the email is filled in and one tap on
  // "Sign in with Face ID" signs in (no password, no code). Its options are fetched before the tap, because
  // Safari shows Face ID only straight after a tap.
  const [bioOpts, setBioOpts] = useState<Parameters<typeof startAuthentication>[0]['optionsJSON'] | null>(null);
  const [usePassword, setUsePassword] = useState(false);
  useEffect(() => { if (server && !user) { const last = passkeyEmails().slice(-1)[0]; if (last) setUserName(last); } }, []);
  // Also when the account has Face ID / Touch ID on this kind of device (added before this browser kept track).
  const [kindHere, setKindHere] = useState(false);
  const loadBio = () => api<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON']; kinds?: string[] }>('POST', '/api/auth/passkey/login-options', { email: user.trim() })
    .then((r) => { setBioOpts(r.options); setKindHere(!!deviceKind() && !!r.kinds?.includes(deviceKind())); }).catch(() => setBioOpts(null));
  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(user.trim());
  useEffect(() => {
    setBioOpts(null); setKindHere(false);
    if (!server || !canUseBiometrics() || !looksLikeEmail) return;
    const t = setTimeout(() => void loadBio(), 400); // once typing stops
    return () => clearTimeout(t);
  }, [user]);
  const bioKnown = server && canUseBiometrics() && (passkeyEmails().includes(user.trim().toLowerCase()) || kindHere);
  const bioSignIn = () => {
    if (!bioOpts) return;
    setBusy(true); setErr('');
    startAuthentication({ optionsJSON: bioOpts })
      .catch((e) => { reportBio('sign-in', e); throw new Error(`${bioName()} did not finish (${(e as Error).name}). Tap to try again, or use your password.`); })
      .then(async (passkey) => {
        const r = await api<{ user: ServerUser }>('POST', '/api/auth/passkey/login', { email: user.trim(), passkey });
        rememberPasskeyHere(passkey.id, r.user.email);
        await afterSignIn(r.user, act, nav);
      })
      .catch((x) => { setErr((x as Error).message); setBusy(false); void loadBio(); });
  };
  const bioFirst = bioKnown && !usePassword;
  if (forgot) return <ForgotPassword email={user.includes('@') ? user.trim() : ''} onBack={() => setForgot(false)} />;
  return (
    <form className="acct-login" onSubmit={submit}>
      <div className="field"><label htmlFor="login-user">Email or username</label><input id="login-user" className="input" value={user} onChange={edit(setUserName)} autoComplete="username" autoCapitalize="none" placeholder="you@example.com" /></div>
      {bioFirst ? <>
        <button type="button" className="btn primary acct-login-btn" id="login-bio" disabled={busy || !bioOpts} onClick={bioSignIn}><Icon name="fingerprint" size={18} />{busy ? 'Look at your device…' : `Sign in with ${bioName()}`}</button>
        {err && <p className="small acct-error" role="alert">{err}</p>}
        <button type="button" className="link-btn small" id="login-use-password" onClick={() => { setUsePassword(true); setErr(''); }}>Use my password instead</button>
      </> : <>
        <div className="field"><label htmlFor="login-pass">Password</label><input id="login-pass" type="password" className="input" value={pass} onChange={edit(setPass)} autoComplete="current-password" /></div>
        {wrong && <p className="small acct-error" role="alert">That email, username or password is not right.</p>}
        {err && <p className="small acct-error" role="alert">{err}</p>}
        <button className="btn primary acct-login-btn" disabled={!user.trim() || !pass || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {server && <button type="button" className="btn ghost small acct-forgot" onClick={() => setForgot(true)}>Forgot your password?</button>}
        {bioKnown && <button type="button" className="link-btn small" onClick={() => setUsePassword(false)}><Icon name="fingerprint" size={14} />Sign in with {bioName()} instead</button>}
      </>}
    </form>
  );
}

/** "Forgot your password?": the server emails a link that works for one hour. */
function ForgotPassword({ email: start, onBack }: { email: string; onBack: () => void }) {
  const [email, setEmail] = useState(start);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (sent) return (
    <div className="acct-sent" role="status"><Icon name="mail" size={22} />
      <div><strong>Check your email</strong><p className="small soft">If there is a Keyholder account for {email}, we sent a link to choose a new password. It works for 1 hour.</p>
        <div className="btn-row"><button className="btn ghost" onClick={onBack}>Back to sign in</button></div></div>
    </div>
  );
  return (
    <form className="acct-login" onSubmit={async (e) => {
      e.preventDefault(); if (!validEmail(email) || busy) return;
      setBusy(true); setErr('');
      try { await api('POST', '/api/auth/forgot', { email: email.trim() }); setSent(true); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
    }}>
      <p className="small soft" style={{ margin: 0 }}>Type your email. We will send you a link to choose a new password.</p>
      <div className="field"><label htmlFor="forgot-email">Email</label><input id="forgot-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus /></div>
      {err && <p className="small acct-error" role="alert">{err}</p>}
      <div className="btn-row"><button className="btn primary" disabled={!validEmail(email) || busy}>Send the link</button><button type="button" className="btn ghost" onClick={onBack}>Back</button></div>
    </form>
  );
}
