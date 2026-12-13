import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayISO } from '../src/lib/dates';
import type { FastifyInstance } from 'fastify';
import type { AppState } from '../src/data/types';
import { defaultProfile, emptyState, seedState } from '../src/data/seed';
import { loadConfig } from './config';
import { migrate, openDb, type Db } from './db';
import { buildApp } from './app';
import { dailyRun, refreshGic } from './jobs';
import { insuranceReminders } from './portal';
import { sendDue } from './email';
import { ensureAdmin, resetAdminTwoStep } from './services';
import { codeAt, fromBase32, stepNow } from './totp';
import { ltbValues } from '../src/lib/ltbForms';
import { Keys } from './keys';
import { createHash, generateKeyPairSync, sign as signData } from 'node:crypto';

// A stand-in for Plaid: answers like Plaid's API, records every call (Keyholder must never ask Plaid to refresh a bank).
const plaidCalls: { path: string; body: Record<string, unknown> }[] = [];
const plaidKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const plaidJwk = plaidKey.publicKey.export({ format: 'jwk' }) as { kty: string; crv: string; x: string; y: string };
let plaidNext: { transaction_id: string; amount: number; date: string; name: string; pending?: boolean }[] = [];
function plaidAnswer(path: string, body: Record<string, unknown>) {
  plaidCalls.push({ path, body });
  if (path === '/link/token/create') return { link_token: 'link-sandbox-123' };
  if (path === '/item/public_token/exchange') return { access_token: 'access-sandbox-abc', item_id: 'item-1' };
  if (path === '/accounts/get') return { accounts: [{ account_id: 'a1', name: 'Chequing', mask: '1234', subtype: 'checking', type: 'depository' }], item: {} };
  if (path === '/transactions/sync') {
    const added = (body.cursor ? plaidNext : [
      { transaction_id: 't1', amount: -2000, date: '2026-11-01', name: 'E-TRANSFER FROM MAYA CHEN', pending: false },
      { transaction_id: 't2', amount: 85.5, date: '2026-11-03', name: 'HYDRO ONE', pending: false },
      { transaction_id: 't3', amount: -10, date: '2026-11-04', name: 'PENDING THING', pending: true },
    ]).map((t) => ({ account_id: 'a1', merchant_name: null, pending: false, ...t }));
    plaidNext = [];
    return { added, modified: [], removed: [], next_cursor: `c${plaidCalls.length}`, has_more: false };
  }
  if (path === '/item/remove') return { request_id: 'r' };
  if (path === '/webhook_verification_key/get') return { key: { ...plaidJwk, alg: 'ES256', kid: body.key_id, use: 'sig' } };
  if (path === '/institutions/get') return { institutions: [] };
  return { error_code: 'NOT_FOUND', error_message: 'unknown path' };
}
/** Signs a webhook body the way Plaid does (ES256 JWT over the body's SHA-256). */
function plaidSign(body: string, iat = Math.floor(Date.now() / 1000)) {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = b64({ alg: 'ES256', kid: 'kid-1', typ: 'JWT' });
  const claims = b64({ iat, request_body_sha256: createHash('sha256').update(body).digest('hex') });
  const sig = signData('sha256', Buffer.from(`${head}.${claims}`), { key: plaidKey.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${claims}.${sig}`;
}

// The whole API against a real (embedded) Postgres, as the app uses it.

const ADMIN = { email: 'owner@keyholder.ca', password: 'a-very-long-admin-pass' };
let app: FastifyInstance, db: Db;
const googleCalls: string[] = [];
const cfg = loadConfig({
  NODE_ENV: 'test', PGLITE_DIR: 'memory://', LOG_LEVEL: 'silent', APP_URL: 'http://localhost:8080',
  ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', WORKER: 'off',
  KEYS_SECRET: 'unit-test-keys-secret-0123456789',
});

beforeAll(async () => {
  db = await openDb({ pgliteDir: 'memory://' });
  await migrate(db);
  await ensureAdmin(db, cfg);
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    googleCalls.push(String(url));
    if (/^https:\/\/(sandbox|production)\.plaid\.com\//.test(String(url))) {
      const path = new URL(String(url)).pathname;
      const a = plaidAnswer(path, JSON.parse(String(init?.body ?? '{}')));
      return new Response(JSON.stringify(a), { status: 'error_code' in a ? 400 : 200 });
    }
    if (String(url).includes('places:autocomplete')) return new Response(JSON.stringify({ suggestions: [{ placePrediction: { placeId: 'ChIJplace123456', text: { text: '100 Queen St W, Toronto, ON, Canada' }, structuredFormat: { mainText: { text: '100 Queen St W' }, secondaryText: { text: 'Toronto, ON, Canada' } } } }] }), { status: 200 });
    if (String(url).includes('places.googleapis.com/v1/places/')) return new Response(JSON.stringify({ location: { latitude: 43.6535, longitude: -79.3841 }, addressComponents: [
      { longText: '100', shortText: '100', types: ['street_number'] }, { longText: 'Queen Street West', shortText: 'Queen St W', types: ['route'] },
      { longText: 'Toronto', shortText: 'Toronto', types: ['locality', 'political'] }, { longText: 'Ontario', shortText: 'ON', types: ['administrative_area_level_1', 'political'] },
      { longText: 'M5H 2N2', shortText: 'M5H 2N2', types: ['postal_code'] }, { longText: 'Canada', shortText: 'CA', types: ['country', 'political'] }] }), { status: 200 });
    if (String(url).includes('/token')) return new Response(JSON.stringify({ access_token: 'at' }), { status: 200 });
    return new Response(JSON.stringify({ sub: 'g-123', email: 'gina@gmail.com', email_verified: true, name: 'Gina Lopez' }), { status: 200 });
  }) as typeof fetch;
  app = await buildApp({ cfg, db, fetch: fakeFetch, staticDir: null });
}, 60_000);
afterAll(async () => { await app?.close(); await db?.close(); });

type Res = { status: number; body: any; cookie?: string };
async function call(method: string, url: string, opts: { body?: unknown; cookie?: string; csrf?: boolean; origin?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = {};
  if (opts.csrf !== false) headers['x-keyholder'] = '1';
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.origin) headers.origin = opts.origin;
  const r = await app.inject({ method: method as 'GET', url, headers, payload: opts.body as object });
  const set = r.headers['set-cookie'];
  const c = (Array.isArray(set) ? set : set ? [set] : []).find((x) => x.startsWith('kh_session='));
  let body: unknown = r.body; try { body = r.json(); } catch { /* not JSON */ }
  return { status: r.statusCode, body, cookie: c ? c.split(';')[0] : undefined };
}
const cookieOf = (r: { headers: Record<string, unknown> }, name: string) => {
  const set = r.headers['set-cookie'] as string | string[] | undefined;
  return (Array.isArray(set) ? set : set ? [set] : []).find((x) => x.startsWith(`${name}=`))?.split(';')[0];
};
/** An authenticator app: the current code for a secret (the step after `after`, so a code is never reused). */
const appCode = (secret: string, after = stepNow()) => codeAt(fromBase32(secret), after + 1);

// The Keyholder team must use two-step sign-in. The first sign-in sets it up (as the dashboard asks); later ones
// answer the code step with a backup code and trust the browser for 30 days, as a person would.
const team = new Map<string, { trust?: string; backup: string[]; secret: string }>();
const teamKey = (email: string) => (email.trim().toLowerCase() === 'admin' ? ADMIN.email : email).toLowerCase();
async function setUpTwoStep(email: string, cookie: string) {
  const s = await call('POST', '/api/auth/two-step/setup', { cookie });
  const e = await call('POST', '/api/auth/two-step/enable', { cookie, body: { code: codeAt(fromBase32(s.body.secret), stepNow()) } });
  if (e.status !== 200) throw new Error('two-step set-up failed: ' + JSON.stringify(e.body));
  team.set(teamKey(email), { backup: e.body.backupCodes, secret: s.body.secret });
}
async function teamIn(email: string, password: string): Promise<string> {
  const me = team.get(teamKey(email));
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-keyholder': '1', ...(me?.trust ? { cookie: me.trust } : {}) }, payload: { email, password } });
  const body = r.json();
  if (body.twoStep) {
    const v = await app.inject({ method: 'POST', url: '/api/auth/two-step', headers: { 'x-keyholder': '1' }, payload: { ticket: body.ticket, code: me!.backup.shift(), trust: true } });
    me!.trust = cookieOf(v, 'kh_device');
    return cookieOf(v, 'kh_session')!;
  }
  const cookie = cookieOf(r, 'kh_session')!;
  if (body.user && body.user.role !== 'owner' && !body.user.twoStep) await setUpTwoStep(email, cookie);
  return cookie;
}

const latestMail = async (to: string, kind?: string) => (await db.query<{ subject: string; text_body: string; status: string; kind: string }>(
  `select subject, text_body, status, kind from outbox where lower(to_email) = lower($1) and ($2 = '' or kind = $2) order by created_at desc limit 1`, [to, kind ?? '']))[0];
const linkToken = (text: string) => text.match(/token=([A-Za-z0-9_-]+)/)![1];

function landlordState(name: string, email: string): AppState {
  const p = { ...defaultProfile(), name, email, onboarded: true, sample: false, account: { provider: 'email' as const, email, name, signedIn: true, created: '2026-01-01' } };
  const s = seedState(p);
  s.profile.sample = false;
  for (const t of s.tenants) { t.email = t.email.replace('@example.com', '@tenants.ca'); for (const x of t.people ?? []) x.email = x.email.replace('@example.com', '@tenants.ca'); }
  return s;
}

let alex = '';
describe('accounts', () => {
  it('reports health and the public settings', async () => {
    expect((await call('GET', '/api/health')).body).toMatchObject({ ok: true, db: 'pglite' });
    expect((await call('GET', '/api/session')).body).toMatchObject({ user: null, config: { google: true, emailDelivery: false, banks: false } });
    expect((await call('GET', '/api/session')).body.config.previewLogins).toBeUndefined();
  });

  it('refuses changes that do not come from the app (cross-site protection)', async () => {
    expect((await call('POST', '/api/auth/login', { body: { email: 'x@y.ca', password: 'x' }, csrf: false })).status).toBe(403);
    expect((await call('POST', '/api/auth/login', { body: { email: 'x@y.ca', password: 'x' }, origin: 'https://evil.example' })).status).toBe(403);
  });

  it('signs up with a name, email and password, and sends a welcome email to confirm it', async () => {
    expect((await call('POST', '/api/auth/signup', { body: { name: 'Alex Morgan', email: 'alex@morgan.ca', password: 'short' } })).status).toBe(400);
    expect((await call('POST', '/api/auth/signup', { body: { name: 'Alex Morgan', email: 'alex@morgan.ca', password: 'password' } })).status).toBe(400);
    const r = await call('POST', '/api/auth/signup', { body: { name: 'Alex Morgan', email: 'Alex@Morgan.ca', password: 'maple-street-48' } });
    expect(r.status).toBe(201);
    expect(r.cookie).toBeTruthy();
    alex = r.cookie!;
    expect(r.body.user).toMatchObject({ email: 'Alex@Morgan.ca', name: 'Alex Morgan', role: 'owner', emailVerified: false });
    expect((await call('POST', '/api/auth/signup', { body: { name: 'A', email: 'alex@morgan.ca', password: 'another-pass-1' } })).status).toBe(409);
    const mail = await latestMail('alex@morgan.ca', 'welcome');
    expect(mail.subject).toBe('Welcome to Keyholder');
    expect((await call('POST', '/api/auth/verify', { body: { token: linkToken(mail.text_body) } })).status).toBe(200);
    expect((await call('GET', '/api/session', { cookie: alex })).body.user.emailVerified).toBe(true);
  });

  it('signs in with the right password only (email in any case)', async () => {
    expect((await call('POST', '/api/auth/login', { body: { email: 'alex@morgan.ca', password: 'wrong-password' } })).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { body: { email: 'nobody@morgan.ca', password: 'wrong-password' } })).status).toBe(401);
    const r = await call('POST', '/api/auth/login', { body: { email: 'ALEX@morgan.ca', password: 'maple-street-48' } });
    expect(r.status).toBe(200);
    expect(r.cookie).toBeTruthy();
  });

  it('signs out', async () => {
    const r = await call('POST', '/api/auth/login', { body: { email: 'alex@morgan.ca', password: 'maple-street-48' } });
    expect((await call('POST', '/api/auth/logout', { cookie: r.cookie })).status).toBe(200);
    expect((await call('GET', '/api/session', { cookie: r.cookie })).body.user).toBeNull();
    expect((await call('GET', '/api/state', { cookie: r.cookie })).status).toBe(401);
  });

  it('resets a forgotten password by email link, once, and signs out other devices', async () => {
    const other = (await call('POST', '/api/auth/login', { body: { email: 'alex@morgan.ca', password: 'maple-street-48' } })).cookie;
    expect((await call('POST', '/api/auth/forgot', { body: { email: 'alex@morgan.ca' } })).status).toBe(200);
    expect((await call('POST', '/api/auth/forgot', { body: { email: 'ghost@nowhere.ca' } })).status).toBe(200); // same answer
    const token = linkToken((await latestMail('alex@morgan.ca', 'reset')).text_body);
    const r = await call('POST', '/api/auth/reset', { body: { token, password: 'new-maple-street-48' } });
    expect(r.status).toBe(200);
    expect((await call('POST', '/api/auth/reset', { body: { token, password: 'again-maple-street' } })).status).toBe(400);
    expect((await call('GET', '/api/session', { cookie: other })).body.user).toBeNull();
    expect((await call('POST', '/api/auth/login', { body: { email: 'alex@morgan.ca', password: 'new-maple-street-48' } })).status).toBe(200);
    alex = r.cookie!;
  });

  it('slows down password guessing', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await call('POST', '/api/auth/login', { body: { email: 'target@morgan.ca', password: `guess-${i}` } })).status;
    expect(last).toBe(429);
  });
});

describe("a landlord's data", () => {
  let rev = 0;
  it('starts empty, then saves and loads', async () => {
    expect((await call('GET', '/api/state', { cookie: alex })).body).toEqual({ revision: 0, data: null });
    const s = landlordState('Alex Morgan', 'alex@morgan.ca');
    const r = await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: 0, data: s } });
    expect(r.body).toMatchObject({ revision: 1, merged: false });
    rev = 1;
    const back = await call('GET', '/api/state', { cookie: alex });
    expect(back.body.revision).toBe(1);
    expect(back.body.data.properties.length).toBe(s.properties.length);
  });

  it('rejects sample data and old versions', async () => {
    const s = landlordState('Alex', 'alex@morgan.ca');
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: rev, data: { ...s, profile: { ...s.profile, sample: true } } } })).status).toBe(422);
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: rev, data: { ...s, version: 3 } } })).status).toBe(422);
  });

  it('merges two devices that saved from the same version', async () => {
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const phone: AppState = structuredClone(cur.data); const laptop: AppState = structuredClone(cur.data);
    phone.expenses.unshift({ id: 'exp-phone', propertyId: phone.properties[0].id, date: '2026-11-01', amount: 4200, vendor: 'Home Depot', category: 'repairs', kind: 'current', scope: 'direct', createdAt: new Date().toISOString() } as never);
    laptop.profile.graceDays = 3;
    const a = await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: phone } });
    expect(a.body.merged).toBe(false);
    const b = await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: laptop } });
    expect(b.body.merged).toBe(true);
    expect(b.body.data.profile.graceDays).toBe(3);
    expect(b.body.data.expenses.some((e: { id: string }) => e.id === 'exp-phone')).toBe(true);
    rev = b.body.revision;
  });

  it('emails a receipt to every tenant on the lease when the landlord sends it, once', async () => {
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const s: AppState = cur.data;
    const lease = s.leases.find((l) => l.tenantId === 't-patel')!;
    const now = new Date().toISOString();
    s.payments.push({ id: 'pay-new', leaseId: lease.id, date: now.slice(0, 10), amount: lease.rent, method: 'etransfer', period: now.slice(0, 7), source: 'manual', createdAt: now });
    s.receipts.push({ id: 'rcpt-new', number: 2001, paymentId: 'pay-new', status: 'sent', createdAt: now, sentAt: now });
    s.messages.push({ id: 'msg-new', kind: 'receipt', tenantId: 't-patel', leaseId: lease.id, period: now.slice(0, 7), receiptId: 'rcpt-new', subject: 'Your rent receipt', body: '', status: 'sent', edited: false, createdAt: now, sentAt: now });
    const r = await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: s } });
    expect(r.status).toBe(200);
    const m1 = await latestMail('jpatel@tenants.ca', 'receipt');
    expect(m1.subject).toMatch(/^Rent receipt #2001/);
    expect(m1.text_body).toContain('Receipt number: 2001');
    // One email with everyone on the lease in the To line, and the landlord copied.
    const row = (await db.query<{ also_to: { email: string }[]; cc: string }>(`select also_to, cc from outbox where kind = 'receipt' and to_email = 'jpatel@tenants.ca'`))[0];
    expect(row.also_to.map((x) => x.email)).toEqual(['priya.patel@tenants.ca']);
    expect(row.cc?.toLowerCase()).toBe('alex@morgan.ca');
    // Saving again does not send it again.
    await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: r.body.revision, data: s } });
    expect((await db.query(`select count(*)::int as n from outbox where kind = 'receipt' and to_email = 'jpatel@tenants.ca'`))[0]).toEqual({ n: 1 });
    // The sender delivers it (EMAIL_PROVIDER=log keeps it as "logged").
    await sendDue(cfg, db);
    expect((await latestMail('jpatel@tenants.ca', 'receipt')).status).toBe('logged');
  });

  it('downloads all of my data', async () => {
    const r = await call('GET', '/api/account/export', { cookie: alex });
    expect(r.status).toBe(200);
    expect(r.body.account.email).toBe('Alex@Morgan.ca');
    expect(r.body.data.properties.length).toBeGreaterThan(0);
  });
});

describe('inspections', () => {
  it('a landlord saves an inspection with a photo, sends it to both tenants (copy to the landlord); each opens their own link and disagrees until the deadline', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]).toString('base64');
    expect((await call('POST', '/api/docs/files', { cookie: alex, body: { kind: 'photo', name: 'sink.png', mime: 'image/png', data: 'bm90IGFuIGltYWdl' } })).status).toBe(400);
    const up = await call('POST', '/api/docs/files', { cookie: alex, body: { kind: 'photo', name: 'sink.png', mime: 'image/png', data: png } });
    expect(up.status).toBe(201);
    const photo = up.body.id as string;
    expect((await call('GET', `/api/docs/files/${photo}`)).status).toBe(401);
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const s: AppState = cur.data;
    const lease = s.leases.find((l) => l.tenantId === 't-patel')!;
    const today = todayISO();
    s.notices.push({ id: 'n-insp', formId: 'gen-insp', kind: 'Report', leaseId: lease.id, tenantId: 't-patel', createdAt: new Date().toISOString(), arrears: 0, periods: [], serveMethod: 'signed', servedOn: today, status: 'signed',
      details: { moveType: 'Move-in' }, inspection: { moveType: 'Move-in', date: today, present: ['Alex Morgan', 'Jordan Patel'], disputeBy: '2099-01-01',
        rooms: [{ name: 'Kitchen', condition: 'Damaged', note: 'Crack in the sink', photos: [photo] }, { name: 'Bathroom', condition: 'Good' }] } });
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: s } })).status).toBe(200);
    const pdf = await app.inject({ method: 'GET', url: '/api/notices/n-insp/inspection.pdf', headers: { cookie: alex } });
    expect(pdf.statusCode).toBe(200); expect(pdf.headers['content-type']).toBe('application/pdf');

    const sent = await call('POST', '/api/notices/n-insp/inspection/send', { cookie: alex });
    expect(sent.status).toBe(200);
    expect(sent.body.to).toEqual(['jpatel@tenants.ca', 'priya.patel@tenants.ca']);
    const rows = await db.query<{ to_email: string; cc: string | null; text_body: string; subject: string; attachment: { kind: string } }>(`select to_email, cc, text_body, subject, attachment from outbox where kind = 'inspection' order by to_email`);
    expect(rows.length).toBe(2);
    expect(rows.find((r) => r.to_email === 'jpatel@tenants.ca')!.cc?.toLowerCase()).toBe('alex@morgan.ca');
    expect(rows[0].subject).toMatch(/^Move-in inspection report: /);
    expect(rows[0].attachment.kind).toBe('inspection');
    const token = rows[0].text_body.match(/\/t\/([A-Za-z0-9_-]+)/)![1];
    expect(rows[1].text_body).not.toContain(token); // each person has their own link

    const v = await call('GET', `/api/t/${token}`);
    expect(v.status).toBe(200);
    expect(v.body.kind).toBe('inspection');
    expect(v.body.inspection.open).toBe(true);
    expect(v.body.inspection.rooms[0]).toMatchObject({ name: 'Kitchen', condition: 'Damaged', photos: [photo] });
    expect((await app.inject({ method: 'GET', url: `/api/t/${token}/files/${photo}` })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/api/t/${token}/files/00000000-0000-4000-8000-000000000000` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/t/${token}/pdf` })).headers['content-type']).toBe('application/pdf');
    expect((await call('GET', '/api/t/not-a-real-token-at-all-0123456789abc')).status).toBe(404);

    expect((await call('POST', `/api/t/${token}/dispute`, { body: { items: [{ room: 'Garage', text: 'There is no garage here' }] } })).status).toBe(400);
    const d = await call('POST', `/api/t/${token}/dispute`, { body: { items: [{ room: 'Kitchen', text: 'The crack was there before we moved in' }] } });
    expect(d.status).toBe(201);
    const after = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    const n = after.notices.find((x) => x.id === 'n-insp')!;
    expect(n.inspection!.disputes).toHaveLength(1);
    expect(n.inspection!.disputes![0]).toMatchObject({ room: 'Kitchen', text: 'The crack was there before we moved in' });
    expect((await latestMail('alex@morgan.ca', 'inspection-dispute')).subject).toMatch(/disagrees with the move-in inspection/);
    expect((await call('GET', `/api/t/${token}`)).body.inspection.disputes).toHaveLength(1);

    // After the deadline: no more disagreeing through the link.
    const st = (await call('GET', '/api/state', { cookie: alex })).body;
    st.data.notices.find((x: { id: string }) => x.id === 'n-insp').inspection.disputeBy = '2020-01-01';
    await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: st.revision, data: st.data } });
    expect((await call('GET', `/api/t/${token}`)).body.inspection.open).toBe(false);
    expect((await call('POST', `/api/t/${token}/dispute`, { body: { items: [{ room: 'Kitchen', text: 'Too late now' }] } })).status).toBe(409);
  });
});

describe('tenant portal and repair requests', () => {
  it('invite, sign in by email link, see the tenancy, send a repair with a photo; the landlord schedules, emails the job and tells the tenant; insurance reminders; read-only after moving out', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 2)]).toString('base64');
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 32)]).toString('base64');
    const portal = async (method: string, url: string, cookie?: string, body?: unknown) => {
      const r = await app.inject({ method: method as 'GET', url, headers: { 'x-keyholder': '1', ...(cookie ? { cookie } : {}) }, payload: body as object });
      let b: any = r.body; try { b = r.json(); } catch { /* a file */ }
      return { status: r.statusCode, body: b, cookie: cookieOf(r, 'kh_portal'), type: r.headers['content-type'] };
    };
    // Only the landlord can invite; nothing is sent until they do.
    expect((await call('POST', '/api/portal/invite', { body: { tenantId: 't-patel' } })).status).toBe(401);
    expect((await portal('GET', '/api/portal/me')).status).toBe(401);
    const inv = await call('POST', '/api/portal/invite', { cookie: alex, body: { tenantId: 't-patel' } });
    expect(inv.status).toBe(200);
    expect(inv.body.to).toEqual(['jpatel@tenants.ca', 'priya.patel@tenants.ca']);
    const mail = await latestMail('jpatel@tenants.ca', 'portal-invite');
    expect(mail.subject).toMatch(/^Your tenant portal for /);
    const token = mail.text_body.match(/\/portal\?k=([A-Za-z0-9_-]+)/)![1];
    expect((await latestMail('priya.patel@tenants.ca', 'portal-invite')).text_body).not.toContain(token);
    const people = await call('GET', '/api/portal/people', { cookie: alex });
    expect(people.body.people.filter((p: { tenantId: string }) => p.tenantId === 't-patel')).toHaveLength(2);

    // The link signs in once.
    const sin = await portal('POST', '/api/portal/session', undefined, { token });
    expect(sin.status).toBe(200);
    const jay = sin.cookie!;
    expect((await portal('POST', '/api/portal/session', undefined, { token })).status).toBe(410);
    const me = await portal('GET', '/api/portal/me', jay);
    expect(me.body.homes).toHaveLength(1);
    const key = me.body.homes[0].key as string;
    expect(me.body.homes[0].access).toBe('active');
    const home = await portal('GET', `/api/portal/homes/${key}`, jay);
    expect(home.status).toBe(200);
    expect(home.body).toMatchObject({ me: 'Jordan Patel', access: 'active' });
    expect(Array.isArray(home.body.payments)).toBe(true);
    const withReceipt = home.body.payments.find((p: { receipt: unknown }) => p.receipt);
    expect(withReceipt).toBeTruthy(); // the receipt the landlord sent earlier
    expect((await portal('GET', `/api/portal/homes/${key}/receipts/${withReceipt.receipt.id}`, jay)).type).toBe('application/pdf');
    expect((await portal('GET', `/api/portal/homes/${key}/receipts/not-mine`, jay)).status).toBe(404);
    // Another account's tenancy cannot be opened by changing the key.
    expect((await portal('GET', `/api/portal/homes/${key.replace('t-patel', 't-chen')}`, jay)).status).toBe(404);
    // People who use the old dashboard cookie are not tenants.
    expect((await call('GET', '/api/portal/me', { cookie: alex })).status).toBe(401);

    // A repair request with a photo; an urgent one also emails the landlord.
    expect((await portal('POST', `/api/portal/homes/${key}/files`, jay, { name: 'x.png', mime: 'image/png', data: 'bm90IGFuIGltYWdl' })).status).toBe(400);
    const up = await portal('POST', `/api/portal/homes/${key}/files`, jay, { name: 'leak.png', mime: 'image/png', data: png });
    expect(up.status).toBe(201);
    expect((await portal('POST', `/api/portal/homes/${key}/repairs`, jay, { title: 'Sink', area: 'Kitchen', urgency: 'urgent', enterOk: true, photos: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(400);
    const rq = await portal('POST', `/api/portal/homes/${key}/repairs`, jay, { title: 'Kitchen tap leaks', area: 'Kitchen', details: 'Under the sink too', urgency: 'urgent', enterOk: true, availability: 'After 5', photos: [up.body.id] });
    expect(rq.status).toBe(201);
    expect((await latestMail('alex@morgan.ca', 'repair-urgent')).subject).toMatch(/^Urgent repair: Kitchen tap leaks/);
    expect((await portal('GET', `/api/portal/homes/${key}/files/${up.body.id}`, jay)).status).toBe(200);
    expect((await portal('GET', `/api/portal/homes/${key}/files/00000000-0000-4000-8000-000000000000`, jay)).status).toBe(404);
    const seen = (await portal('GET', `/api/portal/homes/${key}`, jay)).body.repairs;
    expect(seen[0]).toMatchObject({ title: 'Kitchen tap leaks', status: 'new' });
    expect(seen[0].history[0].text).toBe('Reported by Jordan Patel');

    // The landlord: picks a contractor and a date (saved like any change), then slides to send the job and to tell the tenant.
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const s: AppState = cur.data;
    const r = s.repairs!.find((x) => x.id === rq.body.id)!;
    expect(r).toMatchObject({ tenantId: 't-patel', urgency: 'urgent', photos: [up.body.id], by: 'Jordan Patel' });
    expect((await call('POST', `/api/repairs/${r.id}/tell`, { cookie: alex })).status).toBe(400); // still new
    s.contractors = [{ id: 'c1', name: 'Sam Rivera', company: 'Rivera Plumbing', trade: 'Plumber', email: 'sam@riveraplumbing.ca' }];
    Object.assign(r, { status: 'scheduled', contractorId: 'c1', scheduledOn: '2099-01-10', scheduledTime: '10:00' });
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: s } })).status).toBe(200);
    const job = await call('POST', `/api/repairs/${r.id}/job`, { cookie: alex });
    expect(job.body.to).toBe('sam@riveraplumbing.ca');
    const jm = await latestMail('sam@riveraplumbing.ca', 'repair-job');
    expect(jm.text_body).toContain('Tenant usually home: After 5');
    const jt = jm.text_body.match(/\/job\/([A-Za-z0-9_-]+)/)![1];
    const jv = await call('GET', `/api/job/${jt}`);
    expect(jv.body).toMatchObject({ title: 'Kitchen tap leaks', enterOk: true, contractor: 'Sam Rivera', photos: [up.body.id] });
    expect((await app.inject({ method: 'GET', url: `/api/job/${jt}/files/${up.body.id}` })).statusCode).toBe(200);
    expect((await call('GET', '/api/job/not-a-real-token-at-all-0123456789abc')).status).toBe(404);
    const told = await call('POST', `/api/repairs/${r.id}/tell`, { cookie: alex });
    expect(told.body.to).toEqual(['jpatel@tenants.ca', 'priya.patel@tenants.ca']);
    expect((await latestMail('jpatel@tenants.ca', 'repair-update')).text_body).toContain('It is scheduled for 2099-01-10 at 10:00');

    // Insurance: uploaded by the tenant; 30 days before it ends, one reminder each (never twice).
    const f = await portal('POST', `/api/portal/homes/${key}/files`, jay, { name: 'policy.pdf', mime: 'application/pdf', data: pdf });
    expect(f.status).toBe(201);
    const soon = new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10);
    expect((await portal('POST', `/api/portal/homes/${key}/insurance`, jay, { fileId: f.body.id, fileName: 'policy.pdf', expires: '2020-01-01' })).status).toBe(400);
    expect((await portal('POST', `/api/portal/homes/${key}/insurance`, jay, { fileId: f.body.id, fileName: 'policy.pdf', expires: soon, insurer: 'Square One' })).status).toBe(200);
    const ins = ((await call('GET', '/api/state', { cookie: alex })).body.data as AppState).tenants.find((t) => t.id === 't-patel')!.insurance!;
    expect(ins).toMatchObject({ expires: soon, insurer: 'Square One', by: 'Jordan Patel' });
    const first = await insuranceReminders(cfg, db);
    expect(first.sent).toBeGreaterThanOrEqual(3);
    expect((await latestMail('priya.patel@tenants.ca', 'insurance-tenant')).subject).toBe('Your tenant insurance ends soon');
    expect((await insuranceReminders(cfg, db)).sent).toBe(0);

    // Asking for a link: the same answer for anyone; only a known tenant gets an email.
    expect((await portal('POST', '/api/portal/link', undefined, { email: 'nobody@tenants.ca' })).status).toBe(200);
    expect(await latestMail('nobody@tenants.ca')).toBeUndefined();
    expect((await portal('POST', '/api/portal/link', undefined, { email: 'priya.patel@tenants.ca' })).status).toBe(200);
    expect((await latestMail('priya.patel@tenants.ca', 'portal-link')).text_body).toMatch(/\/portal\?k=/);

    // Moved out: read-only for 12 months, then gone.
    const st = (await call('GET', '/api/state', { cookie: alex })).body;
    const before = new Date(Date.now() - 40 * 86400_000).toISOString().slice(0, 10);
    st.data.tenants.find((t: { id: string }) => t.id === 't-patel').movedOut = before;
    await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: st.revision, data: st.data } });
    expect((await portal('GET', '/api/portal/me', jay)).body.homes[0].access).toBe('read-only');
    expect((await portal('POST', `/api/portal/homes/${key}/repairs`, jay, { title: 'Another one', area: 'Kitchen', urgency: 'soon', enterOk: false })).status).toBe(403);
    const st2 = (await call('GET', '/api/state', { cookie: alex })).body;
    st2.data.tenants.find((t: { id: string }) => t.id === 't-patel').movedOut = '2020-01-01';
    await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: st2.revision, data: st2.data } });
    expect((await portal('GET', '/api/portal/me', jay)).body.homes).toHaveLength(0);
    // Back as it was, for the tests after this one.
    const st3 = (await call('GET', '/api/state', { cookie: alex })).body;
    delete st3.data.tenants.find((t: { id: string }) => t.id === 't-patel').movedOut;
    await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: st3.revision, data: st3.data } });

    expect((await portal('POST', '/api/portal/signout', jay)).status).toBe(200);
    expect((await portal('GET', '/api/portal/me', jay)).status).toBe(401);
  });
});

describe('leases signed in Keyholder', () => {
  it('the landlord signs and sends; each tenant signs through their own link; once everyone has signed, all get the signed lease', async () => {
    const png = (n: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200 + n, 1)]).toString('base64');
    const up = await call('POST', '/api/docs/files', { cookie: alex, body: { kind: 'signature', name: 'Signature - Alex', mime: 'image/png', data: png(0) } });
    expect(up.status).toBe(201);
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const s: AppState = cur.data;
    const lease = s.leases.find((l) => l.tenantId === 't-patel')!;
    const values = ltbValues({ formId: 'on-lease', state: s, lease, details: { termType: 'monthly', mailing: '1 Main St, Ottawa, ON K1A 0A1' }, servedOn: todayISO(), today: todayISO() });
    const at = new Date().toISOString();
    s.notices.push({ id: 'n-lease', formId: 'on-lease', kind: '2229E', leaseId: lease.id, tenantId: 't-patel', createdAt: at, arrears: 0, periods: [], serveMethod: 'email', servedOn: todayISO(), status: 'sent',
      official: { version: '2229E (2020/12)', values }, details: { termType: 'monthly' },
      signing: { landlord: { name: 'Alex Morgan', how: 'draw', at, fileId: up.body.id }, tenants: [{ name: 'Jordan Patel', email: 'jpatel@tenants.ca' }, { name: 'Priya Patel', email: 'priya.patel@tenants.ca' }] } });
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: s } })).status).toBe(200);
    const pdf = await app.inject({ method: 'GET', url: '/api/notices/n-lease/lease.pdf', headers: { cookie: alex } });
    expect(pdf.statusCode).toBe(200); expect(pdf.headers['content-type']).toBe('application/pdf');

    const sent = await call('POST', '/api/notices/n-lease/lease/send', { cookie: alex });
    expect(sent.status).toBe(200);
    expect(sent.body.to).toEqual(['jpatel@tenants.ca', 'priya.patel@tenants.ca']);
    const mails = await db.query<{ to_email: string; cc: string | null; text_body: string; subject: string }>(`select to_email, cc, text_body, subject from outbox where kind = 'lease-sign' order by to_email`);
    expect(mails.length).toBe(2);
    expect(mails[0].subject).toMatch(/^Your lease to sign: /);
    expect(mails.find((m) => m.to_email === 'jpatel@tenants.ca')!.cc?.toLowerCase()).toBe('alex@morgan.ca');
    const tok = (to: string) => mails.find((m) => m.to_email === to)!.text_body.match(/\/t\/([A-Za-z0-9_-]+)/)![1];
    const jay = tok('jpatel@tenants.ca'), priya = tok('priya.patel@tenants.ca');

    const v = await call('GET', `/api/t/${jay}`);
    expect(v.body.kind).toBe('lease');
    expect(v.body.lease).toMatchObject({ code: '2229E', landlordSigned: true, complete: false, me: 0, mine: { signed: false } });
    expect((await app.inject({ method: 'GET', url: `/api/t/${jay}/pdf` })).headers['content-type']).toBe('application/pdf');
    expect((await call('POST', `/api/t/${jay}/sign`, { body: { how: 'type', mime: 'image/png', data: png(1), agree: false } })).status).toBe(400);
    const a = await call('POST', `/api/t/${jay}/sign`, { body: { how: 'type', mime: 'image/png', data: png(1), agree: true } });
    expect(a.status).toBe(201); expect(a.body.complete).toBe(false);
    expect((await call('POST', `/api/t/${jay}/sign`, { body: { how: 'type', mime: 'image/png', data: png(2), agree: true } })).status).toBe(409);
    expect((await latestMail('alex@morgan.ca', 'lease-signed-one')).subject).toBe('Jordan Patel signed the lease');

    const b = await call('POST', `/api/t/${priya}/sign`, { body: { how: 'draw', mime: 'image/png', data: png(3), agree: true } });
    expect(b.body.complete).toBe(true);
    const n = ((await call('GET', '/api/state', { cookie: alex })).body.data as AppState).notices.find((x) => x.id === 'n-lease')!;
    expect(n.status).toBe('signed');
    expect(n.tenantSignedOn).toBe(n.signing!.completedAt!.slice(0, 10)); // the server records the UTC date
    expect(n.signing!.tenants.every((t) => t.signed?.fileId)).toBe(true);
    const done = await db.query<{ to_email: string }>(`select to_email from outbox where kind = 'lease-signed' order by to_email`);
    expect(done.map((x) => x.to_email.toLowerCase()).sort()).toEqual(['alex@morgan.ca', 'jpatel@tenants.ca', 'priya.patel@tenants.ca']);
    expect((await call('GET', `/api/t/${priya}`)).body.lease.complete).toBe(true);
  });
});

describe('applications with co-applicants', () => {
  it('pay stubs are required; each co-applicant gets their own link to send their ID, credit report and pay stubs; the landlord sees it and can remind', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]).toString('base64');
    const f = (name: string) => ({ name, mime: 'image/png', data: png });
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const s: AppState = cur.data;
    s.listings.push({ unitId: s.units[0].id, askingRent: 2000_00, available: '2027-01-01', notes: '', vacantSince: '2026-11-01', slug: 'co-test-unit' });
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: s } })).status).toBe(200);
    const body = {
      people: [{ name: 'Dana Ruiz', email: 'dana@applicant-e2e.ca', phone: '', employer: 'Acme', monthlyIncome: 5000_00 },
        { name: 'Eli Ruiz', email: 'eli@applicant-e2e.ca', phone: '', employer: '', monthlyIncome: 0 }, { name: 'Fay Ruiz', email: '', phone: '', employer: '', monthlyIncome: 0 }],
      occupants: 3, moveIn: '2027-01-01', currentAddress: '1 Main St', yearsAtAddress: 2, pets: false, consentReferences: true, creditConsent: true,
      ids: [{ type: 'Passport', file: f('p.png') }, { type: "Driver's licence", file: f('d.png') }], credit: { score: 720, source: 'Borrowell', report: f('r.png') },
    };
    expect((await call('POST', '/api/apply/co-test-unit', { body })).status).toBe(400); // no pay stubs
    const stubs3 = [f('s1.png'), f('s2.png'), f('s3.png')];
    // Applying with others: the credit report is required; alone, it is optional.
    expect((await call('POST', '/api/apply/co-test-unit', { body: { ...body, credit: { score: 720, source: 'Borrowell' }, payStubs: stubs3 } })).status).toBe(400);
    expect((await call('POST', '/api/apply/co-test-unit', { body: { ...body, people: [body.people[0]], credit: { score: 720, source: 'Borrowell' }, payStubs: stubs3 } })).status).toBe(201);
    expect((await call('POST', '/api/apply/co-test-unit', { body: { ...body, payStubs: [f('s1.png'), f('s2.png'), f('s3.png')] } })).status).toBe(201);
    let d: AppState = (await call('GET', '/api/state', { cookie: alex })).body.data;
    const a = d.applicants.find((x) => x.names[0] === 'Dana Ruiz' && x.names.length === 3)!;
    expect(a.payStubs).toHaveLength(3);
    expect(a.people![1].asked).toBeTruthy(); expect(a.people![2].asked).toBeUndefined();
    const mail = (await db.query<{ text_body: string }>(`select text_body from outbox where kind = 'coapplicant' and to_email = 'eli@applicant-e2e.ca'`))[0];
    const token = mail.text_body.match(/\/co\/([A-Za-z0-9_-]+)/)![1];
    const view = await call('GET', `/api/co/${token}`);
    expect(view.status).toBe(200);
    expect(view.body).toMatchObject({ main: 'Dana Ruiz', person: { name: 'Eli Ruiz' }, done: false });
    const docs = { employer: 'Beta Co', monthlyIncome: 4000_00, ids: body.ids, credit: body.credit, payStubs: [f('e1.png'), f('e2.png')], consentReferences: true, creditConsent: true };
    expect((await call('POST', `/api/co/${token}`, { body: { ...docs, payStubs: [] } })).status).toBe(400); // pay stubs are required
    expect((await call('POST', `/api/co/${token}`, { body: { ...docs, credit: { score: 720, source: 'Borrowell' } } })).status).toBe(400); // a co-applicant's report is required
    expect((await call('POST', `/api/co/${token}`, { body: docs })).status).toBe(201);
    expect((await call('POST', `/api/co/${token}`, { body: docs })).status).toBe(409); // sent once
    expect((await call('GET', `/api/co/${token}`)).body.done).toBe(true);
    d = (await call('GET', '/api/state', { cookie: alex })).body.data;
    const a2 = d.applicants.find((x) => x.id === a.id)!;
    expect(a2.people![1].docs).toMatchObject({ creditScore: 720, payStubs: [{ name: 'e1.png' }, { name: 'e2.png' }] });
    expect(a2.people![1].docs!.creditReportFileId).toBeTruthy();
    expect(a2.monthlyIncome).toBe(9000_00);
    expect((await latestMail('alex@morgan.ca', 'coapplicant-done')).text_body).toContain('Still waiting for: Fay Ruiz');
    // Fay has no email: the landlord copies a link; a reminder by email is refused.
    expect((await call('POST', `/api/applicants/${a.id}/ask`, { cookie: alex, body: { person: 2, send: true } })).status).toBe(400);
    const link = await call('POST', `/api/applicants/${a.id}/ask`, { cookie: alex, body: { person: 2, send: false } });
    expect(link.body.url).toMatch(/\/co\/[A-Za-z0-9_-]{30,}$/);
    expect((await call('GET', `/api/co/${link.body.url.split('/co/')[1]}`)).body.person.name).toBe('Fay Ruiz');
    expect((await call('POST', `/api/applicants/${a.id}/ask`, { body: { person: 2, send: false } })).status).toBe(401);
    expect((await call('GET', '/api/co/not-a-real-token-not-a-real-token-xx')).status).toBe(404);
  });
});

describe('automation', () => {
  it('sends late-rent reminders by itself when automatic sending is on, and a daily summary when asked', async () => {
    const cur = (await call('GET', '/api/state', { cookie: alex })).body;
    const s: AppState = cur.data;
    s.profile.autoSend = true; s.profile.emailUpdates = true;
    // Jordan & Priya are late again: the payment logged above is undone.
    for (const p of s.payments) if (p.id === 'pay-new') p.voided = true;
    s.messages = s.messages.filter((m) => !(m.kind === 'reminder' && m.leaseId === 'l-patel'));
    await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: cur.revision, data: s } });
    const r = await dailyRun(cfg, db);
    expect(r.reminders).toBeGreaterThan(0);
    const after = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    expect(after.messages.some((m) => m.kind === 'reminder' && m.status === 'sent' && m.body.length > 20)).toBe(true);
    expect(after.audit[0].action).toBe('Reminder sent automatically');
    expect((await db.query(`select count(*)::int as n from outbox where kind = 'reminder'`))[0]).toMatchObject({ n: expect.any(Number) });
    // Running again the same day sends nothing new.
    expect((await dailyRun(cfg, db)).reminders).toBe(0);
  });
});

describe('support', () => {
  let admin = '';
  it('a landlord writes to support; the team sees it, replies by email and changes the plan', async () => {
    expect((await call('POST', '/api/support/tickets', { cookie: alex, body: { subject: 'Bank not connecting', message: 'TD says sign in again', category: 'bank' } })).status).toBe(201);
    expect((await latestMail('alex@morgan.ca', 'ticket-ack')).subject).toMatch(/We got your message/);
    expect((await call('GET', '/api/admin/support', { cookie: alex })).status).toBe(403);
    admin = await teamIn(ADMIN.email, ADMIN.password);
    const snap = (await call('GET', '/api/admin/support', { cookie: admin })).body;
    expect(snap.live).toBe(true);
    const c = snap.customers.find((x: { email: string }) => x.email === 'Alex@Morgan.ca');
    expect(c).toMatchObject({ properties: 2, plan: 'starter' });
    const t = snap.tickets.find((x: { subject: string }) => x.subject === 'Bank not connecting');
    expect(t).toMatchObject({ priority: 'high', status: 'open', customerId: c.id });
    // Reply, set waiting, change plan, add an announcement.
    const next = structuredClone(snap);
    const tt = next.tickets.find((x: { id: string }) => x.id === t.id);
    tt.messages.push({ from: 'agent', who: 'You', at: new Date().toISOString(), text: 'Please tap Reconnect in Settings.' }); tt.status = 'waiting'; tt.assignee = 'You';
    next.customers.find((x: { id: string }) => x.id === c.id).plan = 'landlord';
    next.announcements.unshift({ id: 'an-live', text: 'New: Keyholder now saves to your account.', where: 'both', tone: 'info', active: true, created: new Date().toISOString() });
    const r = await call('PUT', '/api/admin/support', { cookie: admin, body: { next, log: { action: 'Reply sent', detail: t.id } } });
    expect(r.status).toBe(200);
    expect(r.body.done).toEqual(expect.arrayContaining([`ticket ${t.id}`, `plan ${c.id}`, 'announce+ an-live']));
    expect((await latestMail('alex@morgan.ca', 'ticket-reply')).text_body).toContain('Please tap Reconnect');
    expect((await call('GET', '/api/announcements')).body[0].text).toMatch(/saves to your account/);
    const again = (await call('GET', '/api/admin/support', { cookie: admin })).body;
    expect(again.customers.find((x: { id: string }) => x.id === c.id).plan).toBe('landlord');
    expect(again.tickets.find((x: { id: string }) => x.id === t.id).assignee).toBe('You');
    expect(again.audit.some((a: { action: string }) => a.action === 'Reply sent')).toBe(true);
  });

  it('the team can sign in with the username "admin" and the team password (not with "admin" / "admin")', async () => {
    const r = await call('POST', '/api/auth/login', { body: { email: 'admin', password: ADMIN.password } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ twoStep: true }); // then the code from the app
    const c = await teamIn('admin', ADMIN.password);
    expect((await call('GET', '/api/session', { cookie: c })).body.user).toMatchObject({ email: ADMIN.email, role: 'super', twoStep: true });
    expect((await call('POST', '/api/auth/login', { body: { email: 'Admin', password: 'admin' } })).status).toBe(401);
  });

  it('invites a team member, who sets a password from the email', async () => {
    const snap = (await call('GET', '/api/admin/support', { cookie: admin })).body;
    snap.team.push({ id: 'new', name: 'Nadia Rahman', email: 'nadia@keyholder.ca', role: 'Support' });
    await call('PUT', '/api/admin/support', { cookie: admin, body: { next: snap, log: { action: 'Team member added', detail: 'Nadia' } } });
    const token = linkToken((await latestMail('nadia@keyholder.ca', 'invite')).text_body);
    const r = await call('POST', '/api/auth/reset', { body: { token, password: 'nadia-support-2026' } });
    expect(r.body.user.role).toBe('support');
    // The dashboard needs two-step sign-in first.
    const before = await call('GET', '/api/admin/support', { cookie: r.cookie });
    expect(before.status).toBe(403);
    expect(before.body.error).toMatch(/Two-step sign-in is required/);
    await setUpTwoStep('nadia@keyholder.ca', r.cookie!);
    expect((await call('GET', '/api/admin/support', { cookie: r.cookie })).status).toBe(200);
  });
});

describe('Email me this analysis (website calculators)', () => {
  it('writes the email on the server from the calculator inputs, records the lead, limits each address, and unsubscribes with a signed link', async () => {
    const to = 'buyer@investor-mail.ca';
    const q = '?price=600000&rent=3200&downPct=20&prov=ON&note=<script>';
    const r = await call('POST', '/api/tools/email', { body: { email: to, tool: 'rental', query: q, news: false } });
    expect(r.status).toBe(201);
    const m = await latestMail(to, 'tool-report');
    expect(m.subject).toBe('Your rental analysis: $600,000 property');
    expect(m.text_body).toContain('Price: $600,000');
    expect(m.text_body).toContain('Rent: $3,200 a month');
    expect(m.text_body).toContain('Open your analysis: http://localhost:8080/tools/rental-property-calculator?');
    expect(m.text_body).not.toContain('<script>');
    expect((await db.query(`select news, news_wording from tool_leads where email = $1`, [to]))[0]).toEqual({ news: false, news_wording: null });

    // The honeypot, a bad calculator, and a request from another site are refused; nothing is sent.
    expect((await call('POST', '/api/tools/email', { body: { email: 'bot@spam-mail.ca', tool: 'rental', website: 'x' } })).status).toBe(400);
    expect((await call('POST', '/api/tools/email', { body: { email: 'bot@spam-mail.ca', tool: 'anything' } })).status).toBe(400);
    expect((await call('POST', '/api/tools/email', { body: { email: 'bot@spam-mail.ca', tool: 'closing' }, csrf: false })).status).toBe(403);
    expect(await latestMail('bot@spam-mail.ca')).toBeUndefined();

    // Ticking the box records the exact words; the email's link turns tips off (a wrong signature does not).
    const fan = 'fan@investor-mail.ca';
    expect((await call('POST', '/api/tools/email', { body: { email: fan, tool: 'fixed_variable', query: '?amount=500000', news: true } })).status).toBe(201);
    const fm = await latestMail(fan, 'tool-report');
    expect(fm.subject).toBe('Fixed or variable: your $500,000 mortgage');
    expect((await db.query(`select news, news_wording from tool_leads where email = $1`, [fan]))[0]).toMatchObject({ news: true, news_wording: expect.stringContaining('Unsubscribe any time') });
    const unsub = fm.text_body.match(/(http:\/\/localhost:8080\/api\/tools\/unsubscribe\?\S+)/)![1].replace('http://localhost:8080', '');
    expect((await call('GET', unsub.replace(/t=[^&]+/, 't=wrong'))).status).toBe(400);
    const u = await call('GET', unsub);
    expect(u.status).toBe(200);
    expect(String(u.body)).toContain('You are unsubscribed');
    expect((await db.query(`select news from tool_leads where email = $1`, [fan]))[0]).toEqual({ news: false });

    // At most 5 every 10 minutes from one network address, and 5 a day to one email address.
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call('POST', '/api/tools/email', { body: { email: `next${i}@investor-mail.ca`, tool: 'closing' } })).status);
    expect(codes).toContain(429);
    const from = (n: number) => app.inject({ method: 'POST', url: '/api/tools/email', remoteAddress: `10.0.0.${n}`, headers: { 'x-keyholder': '1' }, payload: { email: 'many@investor-mail.ca', tool: 'closing', query: `?price=${500000 + n}` } });
    for (let n = 1; n <= 5; n++) expect((await from(n)).statusCode).toBe(201);
    const capped = await from(6);
    expect(capped.statusCode).toBe(429);
    expect(capped.json().error).toMatch(/try again tomorrow/);
  });

  it('the leads list is for the Keyholder team only', async () => {
    expect((await call('GET', '/api/admin/tool-leads')).status).toBe(401);
    const sup = await teamIn(ADMIN.email, ADMIN.password);
    const r = await call('GET', '/api/admin/tool-leads', { cookie: sup });
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ news: 0 });
    expect(r.body.totals.people).toBeGreaterThanOrEqual(3);
    expect(r.body.rows[0]).toMatchObject({ email: 'many@investor-mail.ca', tool: 'closing', news: false });
  });
});

describe('the super user', () => {
  const login = teamIn;
  const snap = async (cookie: string) => (await call('GET', '/api/admin/support', { cookie })).body;
  const put = (cookie: string, next: unknown, log?: { action: string; detail: string }) => call('PUT', '/api/admin/support', { cookie, body: { next, log } });
  let sup = '', ava = '', nadia = '';

  it('ADMIN_EMAIL is the super user; only the super user adds team members (Admin or Support)', async () => {
    sup = await login(ADMIN.email, ADMIN.password);
    const s = await snap(sup);
    expect(s.myRole).toBe('super');
    expect(s.team[0]).toMatchObject({ name: 'You', role: 'Super user' });
    s.team.push({ id: 'new-ava', name: 'Ava Admin', email: 'ava@keyholder.ca', role: 'Admin' });
    expect((await put(sup, s, { action: 'Team member added', detail: 'Ava' })).status).toBe(200);
    const token = linkToken((await latestMail('ava@keyholder.ca', 'invite')).text_body);
    const r = await call('POST', '/api/auth/reset', { body: { token, password: 'ava-the-admin-2026' } });
    expect(r.body.user.role).toBe('admin');
    ava = r.cookie!;
    await setUpTwoStep('ava@keyholder.ca', ava);
    nadia = await login('nadia@keyholder.ca', 'nadia-support-2026');
    expect((await snap(ava)).myRole).toBe('admin');
    expect((await snap(nadia)).myRole).toBe('support');
    // An admin cannot change the team, even quietly (without a log line).
    const a = await snap(ava);
    expect((await put(ava, { ...a, team: a.team.filter((m: { role: string }) => m.role !== 'Support') }, { action: 'Team member removed', detail: 'Nadia' })).status).toBe(403);
    await put(ava, { ...a, team: a.team.filter((m: { role: string }) => m.role !== 'Support') });
    expect((await snap(sup)).team.some((m: { email: string }) => m.email === 'nadia@keyholder.ca')).toBe(true);
    // Nobody removes or demotes the super user.
    const s2 = await snap(sup);
    await put(sup, { ...s2, team: s2.team.map((m: { role: string }) => ({ ...m, role: m.role === 'Super user' ? 'Support' : m.role })) });
    expect((await call('GET', '/api/session', { cookie: sup })).body.user.role).toBe('super');
  });

  it('only the super user changes the price; a new price applies to new subscribers only', async () => {
    const before = await snap(sup);
    const alexC = before.customers.find((c: { email: string }) => c.email === 'Alex@Morgan.ca');
    expect(alexC).toMatchObject({ plan: 'landlord', price: 1500 });
    const a = await snap(ava);
    expect((await put(ava, { ...a, platform: { ...a.platform, proCents: 100 } }, { action: 'Price changed', detail: 'x' })).status).toBe(403);
    await put(ava, { ...a, platform: { ...a.platform, proCents: 100 } });
    expect((await call('GET', '/api/pricing')).body).toEqual({ plusCents: 1000, proCents: 1500 });
    expect((await put(sup, { ...before, platform: { ...before.platform, plusCents: 1200, proCents: 1600 } }, { action: 'Price changed', detail: 'Plus $12, Pro $16' })).status).toBe(200);
    expect((await call('GET', '/api/pricing')).body).toEqual({ plusCents: 1200, proCents: 1600 });
    const after = await snap(sup);
    expect(after.customers.find((c: { id: string }) => c.id === alexC.id).price).toBe(1500);
    // A landlord who subscribes now pays the new price: Pro, or Plus.
    const gina = after.customers.find((c: { email: string; plan: string }) => c.email !== 'Alex@Morgan.ca' && c.plan === 'starter');
    if (gina) {
      after.customers.find((c: { id: string }) => c.id === gina.id).plan = 'landlord';
      await put(sup, after, { action: 'Plan changed', detail: gina.name });
      expect((await snap(sup)).customers.find((c: { id: string }) => c.id === gina.id).price).toBe(1600);
      const again = await snap(sup);
      again.customers.find((c: { id: string }) => c.id === gina.id).plan = 'plus';
      await put(sup, again, { action: 'Plan changed', detail: gina.name });
      expect((await snap(sup)).customers.find((c: { id: string }) => c.id === gina.id)).toMatchObject({ plan: 'plus', price: 1200 });
    }
  });

  it('comparison rates: the GIC comes from the Bank of Canada each day; the super user sets savings and the index fund; the app gets them', async () => {
    const cfgNow = (await call('GET', '/api/session')).body.config.benchmarks;
    expect(cfgNow.gic).toMatchObject({ pct: 2.75, source: expect.stringContaining('Bank of Canada') });
    // The Bank of Canada's weekly figure (Valet series V80691341), read by the worker.
    const boc = (async (url: string) => {
      expect(String(url)).toBe('https://www.bankofcanada.ca/valet/observations/V80691341/json?recent=1');
      return new Response(JSON.stringify({ seriesDetail: {}, observations: [{ d: '2026-11-11', V80691341: { v: '2.80' } }] }), { status: 200 });
    }) as typeof fetch;
    expect(await refreshGic(cfg, db, boc)).toEqual({ pct: 2.8, asOf: '2026-11-11' });
    await expect(refreshGic(cfg, db, (async () => new Response('{"observations":[]}', { status: 200 })) as typeof fetch)).rejects.toThrow(/no usable/);
    expect((await call('GET', '/api/session')).body.config.benchmarks.gic).toMatchObject({ pct: 2.8, asOf: '2026-11-11' });
    // Only the super user sets savings and the stock index fund; the GIC cannot be changed by hand.
    const a = await snap(ava);
    await put(ava, { ...a, platform: { ...a.platform, benchmarks: { ...a.platform.benchmarks, savings: { ...a.platform.benchmarks.savings, pct: 9 } } } });
    expect((await call('GET', '/api/session')).body.config.benchmarks.savings.pct).toBe(2.75);
    const s = await snap(sup);
    const b = s.platform.benchmarks;
    expect((await put(sup, { ...s, platform: { ...s.platform, benchmarks: { savings: { ...b.savings, pct: 3.1 }, index: { ...b.index, pct: 6.9 }, gic: { ...b.gic, pct: 12 } } } }, { action: 'Comparison rates changed', detail: 'x' })).status).toBe(200);
    const live = (await call('GET', '/api/session')).body.config.benchmarks;
    expect(live).toMatchObject({ savings: { pct: 3.1, asOf: todayISO() }, index: { pct: 6.9 }, gic: { pct: 2.8 } }); // the server's local date (not UTC)
    // Out-of-range rates are ignored.
    const s2 = await snap(sup);
    await put(sup, { ...s2, platform: { ...s2.platform, benchmarks: { ...s2.platform.benchmarks, savings: { ...s2.platform.benchmarks.savings, pct: 80 } } } });
    expect((await call('GET', '/api/session')).body.config.benchmarks.savings.pct).toBe(3.1);
  });

  it('promotions: the super user adds, pauses and ends codes; bad or repeated codes are refused; others cannot', async () => {
    const s = await snap(sup);
    const promo = (code: string, extra = {}) => ({ id: `p-${code}`, code, kind: 'percent', value: 25, months: 3, uses: 0, status: 'active', created: new Date().toISOString(), ...extra });
    s.platform.promotions = [promo('SPRING25'), promo('x'), promo('BIG', { value: 250 }), promo('TENOFF', { kind: 'amount', value: 1000, months: 2, maxUses: 50, endsOn: '2027-01-31' })];
    expect((await put(sup, s, { action: 'Promotion added', detail: 'SPRING25' })).status).toBe(200);
    let list = (await snap(sup)).platform.promotions;
    expect(list.map((p: { code: string }) => p.code).sort()).toEqual(['SPRING25', 'TENOFF']);
    expect(list.find((p: { code: string }) => p.code === 'TENOFF')).toMatchObject({ kind: 'amount', value: 1000, months: 2, maxUses: 50, endsOn: '2027-01-31', uses: 0, status: 'active' });
    const again = await snap(sup);
    again.platform.promotions.unshift(promo('spring25'));
    await put(sup, again, { action: 'Promotion added', detail: 'spring25' });
    expect((await snap(sup)).platform.promotions.filter((p: { code: string }) => p.code === 'SPRING25')).toHaveLength(1);
    const n = await snap(nadia);
    n.platform.promotions.unshift(promo('NADIA50'));
    expect((await put(nadia, n, { action: 'Promotion added', detail: 'NADIA50' })).status).toBe(403);
    await put(nadia, n);
    expect((await snap(sup)).platform.promotions.some((p: { code: string }) => p.code === 'NADIA50')).toBe(false);
    const p = await snap(sup);
    p.platform.promotions.find((x: { code: string }) => x.code === 'SPRING25').status = 'paused';
    await put(sup, p, { action: 'Promotion paused', detail: 'SPRING25' });
    list = (await snap(sup)).platform.promotions;
    expect(list.find((x: { code: string }) => x.code === 'SPRING25').status).toBe('paused');
  });

  it('there is no turning banks off: bank checks are on when Plaid is set up', async () => {
    expect((await snap(sup)).platform).not.toHaveProperty('banks');
    expect((await call('GET', '/api/session')).body.config).not.toHaveProperty('banksOff');
  });

  it('API keys: super user only, password needed, stored encrypted and never sent back in full; they take over from Render', async () => {
    expect((await call('GET', '/api/admin/connections', { cookie: ava })).status).toBe(403);
    const c = (await call('GET', '/api/admin/connections', { cookie: sup })).body;
    expect(c.canSave).toBe(true);
    const g = c.services.find((x: { id: string }) => x.id === 'google').fields;
    expect(g.find((f: { name: string }) => f.name === 'google.clientId')).toMatchObject({ source: 'render', value: 'gid' });
    expect(g.find((f: { name: string }) => f.name === 'google.clientSecret')).toMatchObject({ source: 'render', last4: 'cret' });
    expect(JSON.stringify(c)).not.toContain('gsecret');
    const save = (password: string, values: Record<string, string | null>) => call('PUT', '/api/admin/connections', { cookie: sup, body: { password, values } });
    expect((await save('wrong-password', { 'stripe.secretKey': 'sk_test_abcdef123456' })).status).toBe(400);
    expect((await save(ADMIN.password, { 'email.provider': 'resend' })).body.error).toMatch(/Resend API key/);
    expect((await save(ADMIN.password, { 'email.provider': 'carrier-pigeon' })).status).toBe(400);
    const r = await save(ADMIN.password, { 'stripe.secretKey': 'sk_test_abcdef123456', 'google.clientId': 'new-gid.apps.googleusercontent.com' });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain('sk_test_abcdef123456');
    expect(r.body.services.find((x: { id: string }) => x.id === 'stripe').fields.find((f: { name: string }) => f.name === 'stripe.secretKey')).toMatchObject({ source: 'dashboard', last4: '3456', updatedBy: ADMIN.email });
    const row = (await db.query<{ ciphertext: string }>(`select ciphertext from secrets where name = 'stripe.secretKey'`))[0];
    expect(row.ciphertext).not.toContain('sk_test');
    // The new Google client ID is used right away.
    const start = await app.inject({ method: 'GET', url: '/api/auth/google/start' });
    expect(start.headers.location).toContain('client_id=new-gid.apps.googleusercontent.com');
    // Test a service: Stripe answers with the keys in effect.
    expect((await call('POST', '/api/admin/connections/test', { cookie: sup, body: { service: 'stripe' } })).body).toMatchObject({ ok: true });
    expect(googleCalls.some((u) => u.includes('api.stripe.com/v1/balance'))).toBe(true);
    // Every change is in the audit log.
    expect((await snap(sup)).audit.some((a: { action: string; detail: string }) => a.action === 'API key changed' && /stripe: Secret key changed \(…3456\)/.test(a.detail))).toBe(true);
    // Without the same KEYS_SECRET, the saved keys cannot be read.
    const other = new Keys(loadConfig({ NODE_ENV: 'test', PGLITE_DIR: 'memory://', KEYS_SECRET: 'a-different-keys-secret-value' }));
    await other.refresh(db, true);
    expect(other.get('stripe.secretKey')).toBeUndefined();
    // Address lookup: off until its key is set; then suggestions and details come through the server, for signed-in people only.
    expect((await call('GET', '/api/session')).body.config.addressLookup).toBe(false);
    expect((await call('GET', '/api/address/suggest?q=100%20Queen', { cookie: sup })).status).toBe(404);
    await save(ADMIN.password, { 'places.apiKey': 'AIzaTestPlacesKey9999' });
    expect((await call('GET', '/api/session')).body.config.addressLookup).toBe(true);
    expect((await call('GET', '/api/address/suggest?q=100%20Queen')).status).toBe(401);
    const sug = await call('GET', '/api/address/suggest?q=100%20Queen&session=sess-abcdef12', { cookie: alex });
    expect(sug.body.suggestions[0]).toEqual({ id: 'ChIJplace123456', main: '100 Queen St W', secondary: 'Toronto, ON, Canada' });
    const det = await call('GET', '/api/address/details?id=ChIJplace123456&session=sess-abcdef12', { cookie: alex });
    expect(det.body).toEqual({ street: '100 Queen Street West', city: 'Toronto', province: 'ON', postalCode: 'M5H 2N2', country: 'CA', lat: 43.6535, lng: -79.3841 });
    expect(JSON.stringify(sug.body) + JSON.stringify(det.body)).not.toContain('AIzaTestPlacesKey9999');
    expect((await call('POST', '/api/admin/connections/test', { cookie: sup, body: { service: 'places' } })).body).toMatchObject({ ok: true });
    // Plaid (bank data): keys saved now; the Test lists one Canadian bank in the chosen environment.
    await save(ADMIN.password, { 'plaid.clientId': 'plaid-client-1', 'plaid.secret': 'plaid-sandbox-secret-7777', 'plaid.env': 'sandbox' });
    expect((await call('POST', '/api/admin/connections/test', { cookie: sup, body: { service: 'plaid' } })).body).toMatchObject({ ok: true, message: expect.stringContaining('sandbox') });
    expect(googleCalls.some((u) => u.includes('sandbox.plaid.com/institutions/get'))).toBe(true);
    // Removing a saved key goes back to Render's value.
    await save(ADMIN.password, { 'google.clientId': null });
    const start2 = await app.inject({ method: 'GET', url: '/api/auth/google/start' });
    expect(start2.headers.location).toContain('client_id=gid&');
  });
});

describe('bank data (Plaid)', () => {
  let sup = '';
  it('turns on when Plaid is set up on Connections; a landlord connects a bank and its first transactions arrive (settled only)', async () => {
    sup = await teamIn('admin', ADMIN.password);
    const ok = await call('PUT', '/api/admin/connections', { cookie: sup, body: { password: ADMIN.password, values: { 'plaid.clientId': 'plaid-client-1', 'plaid.secret': 'plaid-sandbox-secret-7777', 'plaid.env': 'sandbox' } } });
    expect(ok.status).toBe(200);
    expect((await call('GET', '/api/session')).body.config.banks).toBe(true);
    expect((await call('POST', '/api/bank/link-token', { cookie: sup, body: {} })).status).toBe(403); // the team has no rental data
    // Connecting a bank is part of the Pro plan (stored as 'landlord'): not Free, not Plus.
    await db.query(`update accounts set plan = 'starter' where owner_id = (select id from users where lower(email) = 'alex@morgan.ca')`);
    expect((await call('POST', '/api/bank/link-token', { cookie: alex, body: {} })).status).toBe(402);
    await db.query(`update accounts set plan = 'plus' where owner_id = (select id from users where lower(email) = 'alex@morgan.ca')`);
    expect((await call('POST', '/api/bank/link-token', { cookie: alex, body: {} })).status).toBe(402);
    await db.query(`update accounts set plan = 'landlord' where owner_id = (select id from users where lower(email) = 'alex@morgan.ca')`);
    const lt = await call('POST', '/api/bank/link-token', { cookie: alex, body: {} });
    expect(lt.body).toEqual({ linkToken: 'link-sandbox-123' });
    const create = plaidCalls.find((c) => c.path === '/link/token/create')!.body;
    expect(create).toMatchObject({ client_id: 'plaid-client-1', products: ['transactions'], country_codes: ['CA'], webhook: 'http://localhost:8080/api/plaid/webhook' });
    const ex = await call('POST', '/api/bank/exchange', { cookie: alex, body: { publicToken: 'public-sandbox-xyz', institution: { name: 'RBC Royal Bank', institution_id: 'ins_1' } } });
    expect(ex.body).toEqual({ ok: true, bank: 'RBC Royal Bank', added: 2 });
    // The access token is kept encrypted, never in plain text.
    const row = (await db.query<{ access_token: string }>('select access_token from bank_items'))[0];
    expect(row.access_token).not.toContain('access-sandbox-abc');
    const st = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    expect(st.banks.find((b) => b.bank === 'RBC Royal Bank')).toMatchObject({ accountMask: '•••• 1234', status: 'connected' });
    const t1 = st.txns.find((t) => t.id === 'pl-t1')!, t2 = st.txns.find((t) => t.id === 'pl-t2')!;
    expect(t1).toMatchObject({ amount: 200000, source: 'bank', status: 'new', payer: 'E-TRANSFER FROM MAYA CHEN' }); // money in
    expect(t2.amount).toBe(-8550); // money out
    expect(st.txns.some((t) => t.id === 'pl-t3')).toBe(false); // pending: not yet
  });

  it('new transactions arrive in real time from Plaid’s webhook (signed); a forged webhook is refused; Keyholder never asks the bank to refresh', async () => {
    plaidNext = [{ transaction_id: 't4', amount: -1500, date: '2026-11-05', name: 'E-TRANSFER FROM SAM OKAFOR-BELL' }];
    const body = JSON.stringify({ webhook_type: 'TRANSACTIONS', webhook_code: 'SYNC_UPDATES_AVAILABLE', item_id: 'item-1' });
    const forged = await app.inject({ method: 'POST', url: '/api/plaid/webhook', headers: { 'content-type': 'application/json', 'plaid-verification': plaidSign(body.replace('item-1', 'item-2')) }, payload: body });
    expect(forged.statusCode).toBe(401);
    const old = await app.inject({ method: 'POST', url: '/api/plaid/webhook', headers: { 'content-type': 'application/json', 'plaid-verification': plaidSign(body, Math.floor(Date.now() / 1000) - 3600) }, payload: body });
    expect(old.statusCode).toBe(401);
    const r = await app.inject({ method: 'POST', url: '/api/plaid/webhook', headers: { 'content-type': 'application/json', 'plaid-verification': plaidSign(body) }, payload: body });
    expect(r.statusCode).toBe(200);
    const st = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    expect(st.txns.find((t) => t.id === 'pl-t4')).toMatchObject({ amount: 150000, status: 'new' });
    // "Check now" reads Plaid's copy (sync); nothing anywhere asks Plaid to refresh a bank (billed per request).
    expect((await call('POST', '/api/bank/sync', { cookie: alex })).body).toEqual({ added: 0 });
    expect(plaidCalls.some((c) => c.path.includes('refresh'))).toBe(false);
    expect(plaidCalls.filter((c) => c.path === '/transactions/sync').every((c) => c.body.access_token === 'access-sandbox-abc')).toBe(true);
  });

  it('disconnecting removes the bank at Plaid (no more billing) and from the landlord’s data', async () => {
    const st = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    const id = st.banks.find((b) => b.bank === 'RBC Royal Bank')!.id;
    expect((await call('DELETE', `/api/bank/${id}`, { cookie: alex })).status).toBe(200);
    expect(plaidCalls.some((c) => c.path === '/item/remove' && c.body.access_token === 'access-sandbox-abc')).toBe(true);
    expect((await db.query('select 1 from bank_items')).length).toBe(0);
    const after = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    expect(after.banks.some((b) => b.id === id)).toBe(false);
    expect(after.txns.some((t) => t.bankId === id && t.status === 'new')).toBe(false);
  });

  it('banks that sign in on their own site (RBC…) come back to /plaid-oauth; a failed connection keeps Plaid’s exact code for support', async () => {
    const create = plaidCalls.filter((c) => c.path === '/link/token/create').at(-1)!.body;
    expect(create.redirect_uri).toBe('http://localhost:8080/plaid-oauth');
    const r = await call('POST', '/api/bank/link-error', { cookie: alex, body: { error_code: 'INSTITUTION_REGISTRATION_REQUIRED', error_type: 'INSTITUTION_ERROR', request_id: 'req-42', institution: 'RBC Royal Bank' } });
    expect(r.status).toBe(200);
    const err = (await db.query<{ message: string }>(`select message from system_errors where area = 'Bank connections'`)).map((x) => x.message).join(' | ');
    expect(err).toContain('RBC Royal Bank: INSTITUTION_REGISTRATION_REQUIRED');
    expect(err).toContain('request req-42');
  });

  it('start fresh (super user, password and "START FRESH"): every expense, bank transaction and bank-matched rent goes; tenants, leases and rent marked by hand stay', async () => {
    const before = (await call('GET', '/api/state', { cookie: alex })).body;
    const d = before.data as AppState;
    const lease = d.leases[0];
    d.expenses.push({ id: 'exp-x', propertyId: d.properties[0].id, date: '2026-11-02', amount: 5000, vendor: 'Home Depot', category: 'repairs', kind: 'current', scope: 'direct', createdAt: new Date().toISOString() });
    d.payments.push({ id: 'pay-bank', leaseId: lease.id, date: '2026-11-01', amount: lease.rent, method: 'etransfer', period: '2026-11', source: 'bank', createdAt: new Date().toISOString() });
    d.payments.push({ id: 'pay-hand', leaseId: lease.id, date: '2026-10-01', amount: lease.rent, method: 'etransfer', period: '2026-10', source: 'manual', createdAt: new Date().toISOString() });
    d.receipts.push({ id: 'rc-bank', number: 990, paymentId: 'pay-bank', status: 'sent', createdAt: new Date().toISOString() });
    d.txns.push({ id: 'pl-zz', source: 'bank', date: '2026-11-01', amount: lease.rent, payer: 'X', memo: '', status: 'matched', paymentId: 'pay-bank' });
    d.profile.vendorRules = { 'HOME DEPOT': { propertyId: d.properties[0].id, category: 'repairs' } };
    d.profile.notRentPayers = ['MOM'];
    expect((await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: before.revision, data: d } })).status).toBe(200);
    expect((await call('POST', '/api/admin/start-fresh', { cookie: alex, body: { password: 'x', confirm: 'START FRESH' } })).status).toBe(403);
    expect((await call('POST', '/api/admin/start-fresh', { cookie: sup, body: { password: ADMIN.password, confirm: 'start' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/start-fresh', { cookie: sup, body: { password: 'wrong', confirm: 'START FRESH' } })).status).toBe(400);
    const r = await call('POST', '/api/admin/start-fresh', { cookie: sup, body: { password: ADMIN.password, confirm: 'START FRESH' } });
    expect(r.status).toBe(200);
    expect(r.body.accounts).toBeGreaterThan(0);
    const after = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    expect(after.expenses).toEqual([]);
    expect(after.txns).toEqual([]);
    expect(after.banks).toEqual([]);
    expect(after.payments.some((p) => p.id === 'pay-bank')).toBe(false);
    expect(after.receipts.some((x) => x.id === 'rc-bank')).toBe(false);
    expect(after.payments.some((p) => p.id === 'pay-hand')).toBe(true);
    expect(after.tenants.length).toBe(d.tenants.length);
    expect(after.leases.length).toBe(d.leases.length);
    expect(after.profile.vendorRules).toBeUndefined();
    expect(after.profile.notRentPayers).toBeUndefined();
    expect((await db.query('select 1 from bank_items')).length).toBe(0);
  });

  it('after Start fresh, a device still holding the old copy cannot save it back; a repair removes what came back', async () => {
    const now = (await call('GET', '/api/state', { cookie: alex })).body;
    // A tab left open from before the reset: old revision, old data (no epoch).
    const old = structuredClone(now.data) as AppState; delete old.epoch;
    old.expenses.push({ id: 'exp-old', propertyId: old.properties[0].id, date: '2026-10-02', amount: 9900, vendor: 'Old Vendor', category: 'repairs', kind: 'current', scope: 'direct', createdAt: '2026-10-02T00:00:00.000Z' });
    const put = await call('PUT', '/api/state', { cookie: alex, body: { baseRevision: 1, data: old } });
    expect(put.body.stale).toBe(true);
    expect((put.body.data as AppState).expenses.some((e) => e.id === 'exp-old')).toBe(false);
    const after = (await call('GET', '/api/state', { cookie: alex })).body.data as AppState;
    expect(after.expenses.some((e) => e.id === 'exp-old')).toBe(false);
  });

  it('remembered devices (two-step): right after the second step a browser can be remembered; it is listed and can be forgotten', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/auth/remember-device', headers: { 'x-keyholder': '1', cookie: sup, 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/130.0 Safari/537.36' } });
    expect(r.statusCode).toBe(200);
    const trust = cookieOf(r, 'kh_device')!;
    expect(trust).toBeTruthy();
    const list = await call('GET', '/api/auth/devices', { cookie: `${sup}; ${trust}` });
    const mine = (list.body as { name: string; thisDevice: boolean; id: string }[]).find((x) => x.thisDevice)!;
    expect(mine.name).toBe('Chrome on Mac');
    expect((await call('POST', '/api/auth/devices/forget', { cookie: `${sup}; ${trust}`, body: { id: mine.id } })).status).toBe(200);
    expect(((await call('GET', '/api/auth/devices', { cookie: `${sup}; ${trust}` })).body as { id: string }[]).some((x) => x.id === mine.id)).toBe(false);
  });
});

describe('no property estimates', () => {
  it('the estimate routes are gone and Connections has no property values slot', async () => {
    expect((await call('POST', '/api/valuation', { cookie: alex, body: {} })).status).toBe(404);
    expect((await call('GET', '/api/session')).body.config.avm).toBeUndefined();
    const sup = await teamIn('admin', ADMIN.password);
    const c = (await call('GET', '/api/admin/connections', { cookie: sup })).body;
    expect(JSON.stringify(c)).not.toMatch(/avm|Repliers/i);
    expect((await call('PUT', '/api/admin/connections', { cookie: sup, body: { password: ADMIN.password, values: { 'avm.apiKey': 'x' } } })).status).toBe(400);
  });
});

describe('Google sign-in', () => {
  it('creates the account from Google and opens the app', async () => {
    const start = await app.inject({ method: 'GET', url: '/api/auth/google/start?intent=signup' });
    expect(start.statusCode).toBe(302);
    const state = new URL(start.headers.location as string).searchParams.get('state')!;
    const oauth = (start.headers['set-cookie'] as string).split(';')[0];
    const cb = await app.inject({ method: 'GET', url: `/api/auth/google/callback?code=abc&state=${state}`, headers: { cookie: oauth } });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe('http://localhost:8080/#/auth/google?intent=signup');
    const cookie = ([cb.headers['set-cookie']].flat() as string[]).find((c) => c.startsWith('kh_session='))!.split(';')[0];
    expect((await call('GET', '/api/session', { cookie })).body.user).toMatchObject({ email: 'gina@gmail.com', google: true, emailVerified: true });
    expect(googleCalls.filter((u) => u.includes('oauth2.googleapis.com') || u.includes('openidconnect')).length).toBe(2);
  });

  it('with two-step on: "Remember this device" skips the second step at the next Google sign-in on that browser', async () => {
    const google = async (cookies: string[]) => {
      const start = await app.inject({ method: 'GET', url: '/api/auth/google/start?intent=signin' });
      const state = new URL(start.headers.location as string).searchParams.get('state')!;
      const oauth = ([start.headers['set-cookie']].flat() as string[]).find((c) => c.startsWith('kh_oauth='))!.split(';')[0];
      return app.inject({ method: 'GET', url: `/api/auth/google/callback?code=abc&state=${state}`, headers: { cookie: [oauth, ...cookies].join('; ') } });
    };
    const first = await google([]);
    const session = ([first.headers['set-cookie']].flat() as string[]).find((c) => c?.startsWith('kh_session='))!.split(';')[0];
    const s = await call('POST', '/api/auth/two-step/setup', { cookie: session });
    const secret = fromBase32(s.body.secret);
    expect((await call('POST', '/api/auth/two-step/enable', { cookie: session, body: { code: codeAt(secret, stepNow()) } })).status).toBe(200);
    // Next Google sign-in: the second step is asked, then this browser is remembered.
    const again = await google([]);
    const ticket = new URL((again.headers.location as string).replace('#/', '')).searchParams.get('twostep')!;
    expect(ticket).toBeTruthy();
    const two = await app.inject({ method: 'POST', url: '/api/auth/two-step', headers: { 'x-keyholder': '1' }, payload: { ticket, code: codeAt(secret, stepNow() + 1) } });
    expect(two.statusCode).toBe(200);
    const sess2 = cookieOf(two, 'kh_session')!;
    const rem = await app.inject({ method: 'POST', url: '/api/auth/remember-device', headers: { 'x-keyholder': '1', cookie: sess2 } });
    expect(rem.statusCode).toBe(200);
    const trust = cookieOf(rem, 'kh_device')!;
    expect(trust).toBeTruthy();
    // And the time after: straight in.
    const third = await google([trust]);
    expect(third.headers.location).toBe('http://localhost:8080/#/auth/google?intent=signin');
  });

  it('refuses a callback with the wrong state', async () => {
    const cb = await app.inject({ method: 'GET', url: '/api/auth/google/callback?code=abc&state=forged', headers: { cookie: 'kh_oauth=real.signin' } });
    expect(cb.headers.location).toContain('error=google');
  });
});

describe('deleting an account', () => {
  it('needs the password, then removes everything', async () => {
    expect((await call('DELETE', '/api/account', { cookie: alex, body: { password: 'nope' } })).status).toBe(400);
    expect((await call('DELETE', '/api/account', { cookie: alex, body: { password: 'new-maple-street-48' } })).status).toBe(200);
    expect((await call('GET', '/api/session', { cookie: alex })).body.user).toBeNull();
    expect((await call('POST', '/api/auth/login', { body: { email: 'alex@morgan.ca', password: 'new-maple-street-48' } })).status).toBe(401);
    expect((await db.query(`select count(*)::int as n from account_state`))[0]).toEqual({ n: 0 });
    expect((await db.query(`select count(*)::int as n from support_tickets where email = 'Alex@Morgan.ca'`))[0]).toEqual({ n: 0 });
  });

  it('new empty accounts work too', async () => {
    const r = await call('POST', '/api/auth/signup', { body: { name: 'Bo', email: 'bo@bo.ca', password: 'bo-the-landlord' } });
    const s = emptyState({ ...defaultProfile(), name: 'Bo', onboarded: true });
    expect((await call('PUT', '/api/state', { cookie: r.cookie, body: { baseRevision: 0, data: s } })).body.revision).toBe(1);
  });
});

describe('the team password', () => {
  it('a password changed in the dashboard stays; a new ADMIN_PASSWORD (Render) replaces it and signs out old sessions', async () => {
    expect(await ensureAdmin(db, cfg)).toBe('unchanged');
    const first = await teamIn('admin', ADMIN.password);
    // Changed in the dashboard (Team & settings → Your password).
    expect((await call('POST', '/api/auth/password', { cookie: first, body: { current: ADMIN.password, next: 'dashboard-pass-123' } })).status).toBe(200);
    expect(await ensureAdmin(db, cfg)).toBe('unchanged'); // same ADMIN_PASSWORD as before: the new one stays
    expect((await call('POST', '/api/auth/login', { body: { email: 'admin', password: 'dashboard-pass-123' } })).status).toBe(200);
    // A new value in Render, then a restart.
    const keep = await teamIn('admin', 'dashboard-pass-123');
    const cfg2 = loadConfig({ NODE_ENV: 'test', PGLITE_DIR: 'memory://', LOG_LEVEL: 'silent', ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: 'render-pass-4567', WORKER: 'off' });
    expect(await ensureAdmin(db, cfg2)).toBe('updated');
    expect((await call('POST', '/api/auth/login', { body: { email: ADMIN.email, password: 'render-pass-4567' } })).status).toBe(200);
    expect((await call('POST', '/api/auth/login', { body: { email: 'admin', password: 'dashboard-pass-123' } })).status).toBe(401);
    expect((await call('GET', '/api/session', { cookie: keep })).body.user).toBeNull();
    expect(await ensureAdmin(db, cfg2)).toBe('unchanged');
  });
});

describe('two-step sign-in (authenticator app)', () => {
  it('matches the RFC 6238 test codes', () => {
    // RFC 6238 appendix B: secret "12345678901234567890", SHA-1, at 59 s → 94287082 (6 digits: 287082).
    expect(codeAt(Buffer.from('12345678901234567890'), Math.floor(59 / 30))).toBe('287082');
    expect(codeAt(Buffer.from('12345678901234567890'), Math.floor(1111111109 / 30))).toBe('081804');
  });

  it('a landlord turns it on; sign-in then asks for the code; wrong codes and reused codes are refused; a backup code works once; a trusted browser skips it for 30 days', async () => {
    const email = 'tara.two@example.com', password = 'tara-two-step-2026';
    const su = await call('POST', '/api/auth/signup', { body: { name: 'Tara Two', email, password } });
    const cookie = su.cookie!;
    expect(su.body.user.twoStep).toBe(false);
    const s = await call('POST', '/api/auth/two-step/setup', { cookie });
    expect(s.body.uri).toMatch(/^otpauth:\/\/totp\/Keyholder%3Atara\.two%40example\.com\?secret=[A-Z2-7]+&issuer=Keyholder/);
    expect((await call('POST', '/api/auth/two-step/enable', { cookie, body: { code: '000000' } })).status).toBe(400);
    const on = await call('POST', '/api/auth/two-step/enable', { cookie, body: { code: codeAt(fromBase32(s.body.secret), stepNow()) } });
    expect(on.body.backupCodes).toHaveLength(10);
    expect(on.body.user).toMatchObject({ twoStep: true, backupCodesLeft: 10 });
    const backup: string[] = on.body.backupCodes;

    // Password right: no session yet, a ticket for the code.
    const r1 = await call('POST', '/api/auth/login', { body: { email, password } });
    expect(r1.body).toMatchObject({ twoStep: true });
    expect(r1.cookie).toBeUndefined();
    expect((await call('POST', '/api/auth/two-step', { body: { ticket: r1.body.ticket, code: '123456' } })).status).toBe(401);
    // The code used to turn it on cannot be used again; the next one works.
    expect((await call('POST', '/api/auth/two-step', { body: { ticket: r1.body.ticket, code: codeAt(fromBase32(s.body.secret), stepNow()) } })).status).toBe(401);
    const ok = await call('POST', '/api/auth/two-step', { body: { ticket: r1.body.ticket, code: appCode(s.body.secret) } });
    expect(ok.status).toBe(200);
    expect(ok.cookie).toBeTruthy();
    expect((await call('POST', '/api/auth/two-step', { body: { ticket: r1.body.ticket, code: appCode(s.body.secret, stepNow() + 1) } })).status).toBe(400); // a ticket is used once

    // A backup code works once, and can trust this browser.
    const r2 = await call('POST', '/api/auth/login', { body: { email, password } });
    const v = await app.inject({ method: 'POST', url: '/api/auth/two-step', headers: { 'x-keyholder': '1' }, payload: { ticket: r2.body.ticket, code: backup[0].toUpperCase(), trust: true } });
    expect(v.statusCode).toBe(200);
    expect(v.json().user.backupCodesLeft).toBe(9);
    const trust = cookieOf(v, 'kh_device')!;
    const r3 = await call('POST', '/api/auth/login', { body: { email, password } });
    expect((await call('POST', '/api/auth/two-step', { body: { ticket: r3.body.ticket, code: backup[0] } })).status).toBe(401);
    // Trusted browser: straight in.
    const r4 = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-keyholder': '1', cookie: trust }, payload: { email, password } });
    expect(r4.json().user.email).toBe(email);

    // Five wrong codes end the sign-in.
    const r5 = await call('POST', '/api/auth/login', { body: { email, password } });
    for (let i = 0; i < 5; i++) await call('POST', '/api/auth/two-step', { body: { ticket: r5.body.ticket, code: '111111' } });
    expect((await call('POST', '/api/auth/two-step', { body: { ticket: r5.body.ticket, code: appCode(s.body.secret, stepNow() + 1) } })).status).toBe(400);

    // A password reset still needs the code.
    await call('POST', '/api/auth/forgot', { body: { email } });
    const token = linkToken((await latestMail(email, 'reset')).text_body);
    const reset = await call('POST', '/api/auth/reset', { body: { token, password: 'tara-new-pass-2026' } });
    expect(reset.body).toMatchObject({ twoStep: true });
    expect(reset.cookie).toBeUndefined();
    // …and forgets trusted browsers.
    const r6 = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'x-keyholder': '1', cookie: trust }, payload: { email, password: 'tara-new-pass-2026' } });
    expect(r6.json()).toMatchObject({ twoStep: true });

    // Turning it off needs a current code; the audit log has it all.
    const fin = await call('POST', '/api/auth/two-step', { body: { ticket: r6.json().ticket, code: backup[1] } });
    expect((await call('POST', '/api/auth/two-step/disable', { cookie: fin.cookie, body: { code: '000000' } })).status).toBe(400);
    const off = await call('POST', '/api/auth/two-step/disable', { cookie: fin.cookie, body: { code: backup[2] } });
    expect(off.body.user.twoStep).toBe(false);
    expect((await call('POST', '/api/auth/login', { body: { email, password: 'tara-new-pass-2026' } })).body.user.email).toBe(email);
    const actions = (await db.query<{ action: string; detail: string }>(`select action, detail from audit_log where actor = $1`, [email])).map((a) => `${a.action}|${a.detail}`);
    expect(actions).toEqual(expect.arrayContaining(['Two-step sign-in turned on|', 'Sign-in failed|Wrong two-step code', 'Signed in|Two-step: backup code', 'Two-step sign-in turned off|']));
  });

  it('the team cannot turn it off; ADMIN_RESET_TWO_STEP turns the super user\'s off at start-up (lost phone)', async () => {
    const sup = await teamIn('admin', 'render-pass-4567');
    expect((await call('POST', '/api/auth/two-step/disable', { cookie: sup, body: { code: team.get(ADMIN.email.toLowerCase())!.backup.shift() } })).status).toBe(403);
    const cfg3 = loadConfig({ NODE_ENV: 'test', PGLITE_DIR: 'memory://', LOG_LEVEL: 'silent', ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: 'render-pass-4567', ADMIN_RESET_TWO_STEP: 'true', WORKER: 'off' });
    expect(await resetAdminTwoStep(db, cfg3)).toBe(true);
    const r = await call('POST', '/api/auth/login', { body: { email: ADMIN.email, password: 'render-pass-4567' } });
    expect(r.body.user).toMatchObject({ role: 'super', twoStep: false });
    // …and the dashboard asks for it again.
    expect((await call('GET', '/api/admin/support', { cookie: r.cookie })).status).toBe(403);
  });


  it('confirm it is you: adding fingerprint/face and clearing all data need a sign-in or confirmation in the last 10 minutes', async () => {
    const c = (await call('POST', '/api/auth/signup', { body: { name: 'Robin Lee', email: 'robin@lee.ca', password: 'cedar-lane-2026' } })).cookie!;
    expect((await call('GET', '/api/auth/confirm', { cookie: c })).body).toMatchObject({ fresh: true, ways: { password: true } });
    await db.query(`update sessions set created_at = now() - interval '1 hour', verified_at = null`);
    expect((await call('GET', '/api/auth/confirm', { cookie: c })).body.fresh).toBe(false);
    expect((await call('POST', '/api/auth/passkey/register-options', { cookie: c, body: {} })).status).toBe(403);
    expect((await call('POST', '/api/state/clear', { cookie: c, body: {} })).status).toBe(403);
    expect((await call('POST', '/api/auth/confirm', { cookie: c, body: { password: 'wrong-one-here' } })).status).toBe(400);
    expect((await call('POST', '/api/auth/confirm', { cookie: c, body: { password: 'cedar-lane-2026' } })).body).toEqual({ fresh: true });
    expect((await call('POST', '/api/auth/passkey/register-options', { cookie: c, body: {} })).status).toBe(200);
    const cleared = await call('POST', '/api/state/clear', { cookie: c, body: {} });
    expect(cleared.status).toBe(200);
    const st = (await call('GET', '/api/state', { cookie: c })).body.data as AppState;
    expect(st.properties).toEqual([]);
    const acts = (await db.query<{ action: string }>(`select action from audit_log where lower(actor) = 'robin@lee.ca'`)).map((a) => a.action);
    expect(acts).toEqual(expect.arrayContaining(['Confirm it is you failed', 'Confirmed it is them', 'All data cleared']));
  });

  it('two-step by email: a 6-digit code to the account email signs in once (no app or Face ID needed); at most 3 per sign-in', async () => {
    await call('POST', '/api/auth/signup', { body: { name: 'Sam Ortiz', email: 'sam@ortiz.ca', password: 'willow-court-2026' } });
    await db.query(`update users set totp_enabled_at = now(), backup_codes = '[]' where lower(email) = 'sam@ortiz.ca'`);
    const login = await call('POST', '/api/auth/login', { body: { email: 'sam@ortiz.ca', password: 'willow-court-2026' } });
    expect(login.body.twoStep).toBe(true);
    const ticket = login.body.ticket as string;
    const sent = await call('POST', '/api/auth/two-step/email', { body: { ticket } });
    expect(sent.body.sentTo).toBe('s•••@ortiz.ca');
    const code = (await latestMail('sam@ortiz.ca', 'two-step-code')).subject.slice(0, 6);
    expect(code).toMatch(/^\d{6}$/);
    expect((await call('POST', '/api/auth/two-step', { body: { ticket, code: code === '000000' ? '111111' : '000000' } })).status).toBe(401);
    const ok = await call('POST', '/api/auth/two-step', { body: { ticket, code } });
    expect(ok.body.user.email).toBe('sam@ortiz.ca');
    expect((await call('POST', '/api/auth/two-step', { body: { ticket, code } })).status).toBe(400); // used
    const t2 = (await call('POST', '/api/auth/login', { body: { email: 'sam@ortiz.ca', password: 'willow-court-2026' } })).body.ticket;
    for (let i = 0; i < 3; i++) expect((await call('POST', '/api/auth/two-step/email', { body: { ticket: t2 } })).status).toBe(200);
    expect((await call('POST', '/api/auth/two-step/email', { body: { ticket: t2 } })).status).toBe(429);
  });

  it('Face ID sign-in (no password): options for any email, and a wrong or missing answer is refused', async () => {
    const o = await call('POST', '/api/auth/passkey/login-options', { body: { email: 'nobody-here@ortiz.ca' } });
    expect(o.status).toBe(200); expect(o.body.options.challenge).toBeTruthy();
    expect((await call('POST', '/api/auth/passkey/login', { body: { email: 'sam@ortiz.ca', passkey: { id: 'x', response: {} } } })).status).toBe(401);
  });
});

