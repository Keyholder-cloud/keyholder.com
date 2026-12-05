import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppState, Notice, Repair, Tenant } from '../src/data/types';
import { tenantPeople } from '../src/lib/people';
import { formById } from '../src/lib/forms';
import { addMonths, periodOf, todayISO } from '../src/lib/dates';
import { leaseBalance, leaseLedger, leasePlace } from '../src/lib/finance';
import { receiptData, receiptMethod } from '../src/lib/receiptData';
import { hasOfficialForm } from '../src/lib/ltbForms';
import { insuranceExpiring, portalAccess, URGENCY_SHORT, repairStatusLine } from '../src/lib/repairs';
import type { Config } from './config';
import type { Db } from './db';
import { inspectionPhotos, queueMail, signerImages } from './email';
import { inspectionPdf } from './inspectionPdf';
import { leasePdf } from './leasePdf';
import { fillOfficial, formFilename } from './officialForms';
import { receiptPdf } from './receiptPdf';
import { inspectionReport, leaseSigners } from './docs';
import { newToken, sha256 } from './security';
import { audit, readState, setSiteUrl, writeState, type User } from './services';

// The tenant portal (keyholder.cloud/portal) and repair requests.
//
// A tenant has no password: the landlord invites them (one invite per person on the lease, by email), and each
// sign-in is a one-time link emailed to them. A signed-in browser keeps a portal session (its own cookie, apart from
// landlord sign-ins). A tenant sees only their own tenancy (a room rented on its own is its own tenancy), and after
// they move out they can read it for 12 months but not send anything.
//
// Tenants can send repair requests and upload their insurance; nothing else they do changes the landlord's data.
// The landlord's side (scheduling, the contractor's email, telling the tenant) is sent only when the landlord slides
// to send in the app.

type Deps = {
  db: Db; cfg: Config; fail: (status: number, message: string) => never;
  ownerAccount: (req: FastifyRequest) => Promise<{ u: User; accountId: string }>;
  ip: (req: FastifyRequest) => string;
};

export const PORTAL_COOKIE = 'kh_portal';
const SESSION_DAYS = 30;
const INVITE_DAYS = 7;
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const lower = (s: string) => s.trim().toLowerCase();
const fileOk = (mime: string, b: Buffer) => mime === 'application/pdf' ? b.subarray(0, 4).toString('latin1') === '%PDF'
  : mime === 'image/png' ? b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Where a tenant lives, as people say it: "Room 2, 12 Faraday St, Kingston". */
export function homePlace(d: AppState, t: Tenant) {
  const l = d.leases.filter((x) => x.tenantId === t.id).sort((a, b) => b.start.localeCompare(a.start))[0];
  const un = d.units.find((x) => x.id === (l?.unitId ?? t.unitId)); const pr = d.properties.find((x) => x.id === un?.propertyId);
  if (!pr) return 'your rental';
  const where = leasePlace(un, l);
  return `${where && where !== pr.address ? `${where}, ` : ''}${pr.address}${pr.city ? `, ${pr.city}` : ''}`;
}

/** Documents a tenant sees: their signed (or sent) lease, inspection reports sent to them, and notices served on them. */
export function tenantDocs(d: AppState, t: Tenant): { n: Notice; kind: 'lease' | 'inspection' | 'notice'; title: string; date: string; pdf: boolean }[] {
  const out: ReturnType<typeof tenantDocs> = [];
  for (const n of d.notices.filter((x) => x.tenantId === t.id)) {
    const f = formById(n.formId);
    if (n.inspection) { if (n.inspection.sentAt) out.push({ n, kind: 'inspection', title: `${n.inspection.moveType} inspection report`, date: n.inspection.date, pdf: true }); continue; }
    if (f?.kind === 'agreement') {
      if (n.status === 'signed' || n.signing?.sentAt || n.emailedAt) out.push({ n, kind: 'lease', title: n.status === 'signed' ? 'Your signed lease' : 'Your lease', date: n.tenantSignedOn ?? n.servedOn ?? n.createdAt.slice(0, 10), pdf: !!n.official });
      continue;
    }
    if (f?.kind !== 'notice' || !n.servedOn) continue;
    // Served by email only counts where the tenant agreed to notices by email; by hand or mail, as the landlord recorded it.
    if (n.serveMethod === 'email' && !t.emailConsent) continue;
    out.push({ n, kind: 'notice', title: `${f.code}: ${f.title}`, date: n.servedOn, pdf: !!n.official && hasOfficialForm(n.formId) });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** A repair as the tenant sees it (no costs, invoices or contractor details). */
const repairForTenant = (r: Repair) => ({
  id: r.id, title: r.title, details: r.details, area: r.area, urgency: r.urgency, urgencyLabel: URGENCY_SHORT[r.urgency], status: r.status,
  statusLine: repairStatusLine(r), createdAt: r.createdAt, by: r.by, photos: r.photos.filter(isUuid), declinedReason: r.declinedReason ?? '',
  history: r.history.filter((h) => h.what !== 'invoice' && h.what !== 'job-sent' && h.what !== 'note').map((h) => ({ at: h.at, text: h.text })),
});

export function registerPortal(app: FastifyInstance, { db, cfg, fail, ownerAccount, ip }: Deps) {
  setSiteUrl(cfg.appUrl);
  const portalUrl = (token?: string) => `${cfg.appUrl}/portal${token ? `?k=${token}` : ''}`;
  const sendPdf = (reply: FastifyReply, pdf: Uint8Array, filename: string) =>
    reply.header('Content-Type', 'application/pdf').header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', `inline; filename="${filename.replace(/[^\w &.#-]/g, '')}"`).send(Buffer.from(pdf));

  /** A one-time sign-in link for this email. */
  const newSignIn = async (email: string, days: number) => {
    const token = newToken();
    await db.query('insert into portal_links (token_hash, email, expires_at) values ($1, $2, $3)', [sha256(token), lower(email), new Date(Date.now() + days * 86400_000)]);
    return portalUrl(token);
  };

  /** Every tenancy this email can see: each invite whose person is still on the lease, within the 12 months after. */
  const homesFor = async (email: string) => {
    const rows = await db.query<{ account_id: string; tenant_id: string; name: string }>('select account_id, tenant_id, name from portal_invites where email = $1 order by invited_at', [lower(email)]);
    const states = new Map<string, Awaited<ReturnType<typeof readState>>>();
    const out: { key: string; accountId: string; d: AppState; t: Tenant; me: string; access: 'active' | 'read-only'; revision: number }[] = [];
    for (const r of rows) {
      if (!states.has(r.account_id)) states.set(r.account_id, await readState(db, r.account_id));
      const s = states.get(r.account_id)!;
      const d = s.data; if (!d || d.profile.sample) continue;
      const t = d.tenants.find((x) => x.id === r.tenant_id); if (!t) continue;
      const me = tenantPeople(t).find((p) => p.email && lower(p.email) === lower(email)); if (!me) continue;
      const access = portalAccess(d, t, todayISO()); if (!access) continue;
      out.push({ key: `${r.account_id}.${r.tenant_id}`, accountId: r.account_id, d, t, me: me.name || t.names[0], access, revision: s.revision });
    }
    return out;
  };

  /** The signed-in tenant's email (from the portal cookie), or a 401. */
  const portalEmail = async (req: FastifyRequest) => {
    const token = req.cookies[PORTAL_COOKIE];
    if (!token) fail(401, 'Sign in to your tenant portal.');
    const s = await db.one<{ email: string }>('update portal_sessions set last_seen_at = now() where token_hash = $1 and expires_at > now() returning email', [sha256(token!)]);
    if (!s) fail(401, 'Your sign-in has ended. Ask for a new link.');
    return s!.email;
  };
  const homeOf = async (req: FastifyRequest, key: string, write = false) => {
    const email = await portalEmail(req);
    const h = (await homesFor(email)).find((x) => x.key === key);
    if (!h) fail(404, 'This rental is not in your portal any more. Ask your landlord.');
    if (write && h!.access !== 'active') fail(403, 'Your tenancy has ended: you can read your documents, but not send anything new.');
    return { ...h!, email };
  };
  const Key = z.object({ key: z.string().max(200) });

  // ---------------- The landlord: invite, and who has signed in ----------------
  app.post('/api/portal/invite', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const { u, accountId } = await ownerAccount(req);
    const { tenantId } = z.object({ tenantId: z.string().max(80) }).parse(req.body);
    const s = await readState(db, accountId);
    const d = s.data;
    const t = d?.tenants.find((x) => x.id === tenantId);
    if (!d || !t) fail(404, 'That tenant is not saved yet. Try again in a moment.');
    if (!portalAccess(d!, t!, todayISO())) fail(400, 'This tenancy ended more than 12 months ago.');
    const people = tenantPeople(t!).filter((p) => p.email);
    if (!people.length) fail(400, "Add the tenant's email address first.");
    const landlord = d!.profile.name || u.name;
    const place = homePlace(d!, t!);
    for (const p of people) {
      await db.query(`insert into portal_invites (account_id, tenant_id, email, name) values ($1, $2, $3, $4)
        on conflict (account_id, tenant_id, email) do update set invited_at = now(), name = excluded.name`, [accountId, t!.id, lower(p.email), p.name || t!.names[0]]);
      const link = await newSignIn(p.email, INVITE_DAYS);
      await queueMail(db, { accountId, kind: 'portal-invite', to: p.email, toName: p.name, replyTo: u.email, dedupeKey: `portal-invite:${accountId}:${t!.id}:${lower(p.email)}:${new Date().toISOString().slice(0, 16)}`,
        subject: `Your tenant portal for ${place}`,
        text: [`Hello ${p.name || t!.names.join(' & ')},`, '', `${landlord} uses Keyholder for ${place}. Your tenant portal is ready. It is free, and there is no password.`, '',
          'In it you can see your rent and receipts, your lease and other documents, and send a repair request with photos.', '',
          'Open your portal with the link below. It works once, for 7 days.', '', link, '',
          `Next time, go to ${portalUrl()} and enter this email address: we send you a new link.`, '', `Reply to this email to reach ${landlord}.`].join('\n') });
    }
    await audit(db, { actor: u.email, actorId: u.id, accountId, scope: 'app', action: 'Tenant portal invite sent', detail: people.map((p) => p.email).join(', '), ip: ip(req) });
    return { to: people.map((p) => p.email) };
  });
  app.get('/api/portal/people', async (req) => {
    const { accountId } = await ownerAccount(req);
    const rows = await db.query<{ tenant_id: string; email: string; invited_at: Date; last_signed_in_at: Date | null }>('select tenant_id, email, invited_at, last_signed_in_at from portal_invites where account_id = $1', [accountId]);
    return { people: rows.map((r) => ({ tenantId: r.tenant_id, email: r.email, invitedAt: r.invited_at, signedInAt: r.last_signed_in_at })) };
  });

  // ---------------- The tenant: sign in by email link ----------------
  // Asking for a link never says whether the email is known (the same answer either way).
  app.post('/api/portal/link', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req) => {
    const { email } = z.object({ email: z.string().trim().email().max(200) }).parse(req.body);
    const homes = await homesFor(email);
    if (homes.length) {
      const link = await newSignIn(email, 1 / 24);
      await queueMail(db, { kind: 'portal-link', to: email, toName: homes[0].me, dedupeKey: `portal-link:${lower(email)}:${new Date().toISOString().slice(0, 15)}`,
        subject: 'Your link to your tenant portal',
        text: [`Hello ${homes[0].me},`, '', 'Here is your link to sign in to your tenant portal. It works once, for 1 hour.', '', link, '', 'If you did not ask for it, you can ignore this email.'].join('\n') });
    }
    return { ok: true };
  });
  app.post('/api/portal/session', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { token } = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{30,80}$/) }).parse(req.body);
    const l = await db.one<{ email: string }>('update portal_links set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning email', [sha256(token)]);
    if (!l) fail(410, 'This link has been used or has expired. Enter your email to get a new one.');
    const s = newToken();
    await db.query('insert into portal_sessions (token_hash, email, expires_at) values ($1, $2, $3)', [sha256(s), l!.email, new Date(Date.now() + SESSION_DAYS * 86400_000)]);
    await db.query('update portal_invites set last_signed_in_at = now(), first_signed_in_at = coalesce(first_signed_in_at, now()) where email = $1', [l!.email]);
    reply.setCookie(PORTAL_COOKIE, s, { httpOnly: true, sameSite: 'lax', secure: cfg.cookieSecure, path: '/api/portal', maxAge: SESSION_DAYS * 86400 });
    return { ok: true };
  });
  app.post('/api/portal/signout', async (req, reply) => {
    const token = req.cookies[PORTAL_COOKIE];
    if (token) await db.query('delete from portal_sessions where token_hash = $1', [sha256(token)]);
    reply.clearCookie(PORTAL_COOKIE, { path: '/api/portal' });
    return { ok: true };
  });
  app.get('/api/portal/me', async (req) => {
    const email = await portalEmail(req);
    const homes = await homesFor(email);
    return { email, homes: homes.map((h) => ({ key: h.key, place: homePlace(h.d, h.t), landlord: h.d.profile.name || 'Your landlord', access: h.access })) };
  });

  // ---------------- The tenant's own tenancy ----------------
  app.get('/api/portal/homes/:key', async (req) => {
    const h = await homeOf(req, Key.parse(req.params).key);
    const { d, t } = h;
    const today = todayISO();
    const leases = d.leases.filter((l) => l.tenantId === t.id).sort((a, b) => b.start.localeCompare(a.start));
    const cur = leases.find((l) => l.start <= today && (!l.end || l.end >= today)) ?? leases[0];
    const owing = leases.reduce((n, l) => n + Math.max(0, leaseBalance(l, d.payments, today)), 0);
    const next = h.access === 'active' && cur ? leaseLedger(cur, d.payments, today, periodOf(addMonths(today, 1))).find((l) => l.due > today && l.paid < l.charge) : undefined;
    const ids = new Set(leases.map((l) => l.id));
    const receipts = d.receipts.filter((r) => r.status === 'sent');
    const payments = d.payments.filter((p) => ids.has(p.leaseId) && !p.voided).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60).map((p) => {
      const r = receipts.find((x) => x.paymentId === p.id);
      return { id: p.id, date: p.date, what: `Rent, ${p.period}`, amount: p.amount, method: receiptMethod(p.method), receipt: r ? { id: r.id, number: r.number } : null };
    });
    const other = (d.income ?? []).filter((x) => x.leaseId && ids.has(x.leaseId) && !x.voided).map((x) => {
      const r = receipts.find((y) => y.incomeId === x.id);
      return { id: x.id, date: x.date, what: x.label, amount: x.amount, method: receiptMethod(x.method), receipt: r ? { id: r.id, number: r.number } : null };
    });
    return {
      key: h.key, me: h.me, names: t.names, access: h.access, place: homePlace(d, t), landlord: d.profile.name || 'Your landlord',
      rent: cur ? { amount: cur.rent, dueDay: cur.dueDay, start: cur.start, end: cur.end ?? '' } : null,
      balance: { owing, next: next ? { date: next.due, amount: next.charge - next.paid } : null },
      payments: [...payments, ...other].sort((a, b) => b.date.localeCompare(a.date)),
      documents: tenantDocs(d, t).map((x) => ({ id: x.n.id, kind: x.kind, title: x.title, date: x.date, pdf: x.pdf })),
      repairs: (d.repairs ?? []).filter((r) => r.tenantId === t.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(repairForTenant),
      insurance: t.insurance ? { fileName: t.insurance.fileName, expires: t.insurance.expires, insurer: t.insurance.insurer ?? '', fileId: t.insurance.fileId } : null,
    };
  });
  app.get('/api/portal/homes/:key/receipts/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { key, id } = z.object({ key: z.string().max(200), id: z.string().max(80) }).parse(req.params);
    const { d, t } = await homeOf(req, key);
    const r = d.receipts.find((x) => x.id === id && x.status === 'sent');
    const leaseIds = new Set(d.leases.filter((l) => l.tenantId === t.id).map((l) => l.id));
    const mine = r && (r.paymentId ? leaseIds.has(d.payments.find((p) => p.id === r.paymentId)?.leaseId ?? '') : leaseIds.has((d.income ?? []).find((x) => x.id === r.incomeId)?.leaseId ?? ''));
    if (!r || !mine) fail(404, 'Not found.');
    const data = receiptData(d, r!, (r!.sentAt ?? todayISO()).slice(0, 10));
    if (!data) fail(404, 'This receipt is no longer kept.');
    return sendPdf(reply, await receiptPdf(data!), `Receipt #${r!.number}.pdf`);
  });
  app.get('/api/portal/homes/:key/documents/:id', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { key, id } = z.object({ key: z.string().max(200), id: z.string().max(80) }).parse(req.params);
    const { d, t } = await homeOf(req, key);
    const doc = tenantDocs(d, t).find((x) => x.n.id === id && x.pdf);
    if (!doc) fail(404, 'Not found.');
    const n = doc!.n;
    if (doc!.kind === 'inspection') { const r = inspectionReport(d, n); return sendPdf(reply, await inspectionPdf(r.data, await inspectionPhotos(db, r.photos)), r.filename); }
    if (doc!.kind === 'lease') return sendPdf(reply, await leasePdf(n.formId, n.official!.values, await signerImages(db, leaseSigners(d, n))), formFilename(n.kind, t.names.join(' & '), n.servedOn ?? n.createdAt.slice(0, 10)));
    return sendPdf(reply, await fillOfficial(n.formId, n.official!.values), formFilename(n.kind, t.names.join(' & '), n.servedOn ?? ''));
  });
  /** Pictures and files that belong to this tenancy: their repair photos and their insurance. */
  app.get('/api/portal/homes/:key/files/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { key, id } = z.object({ key: z.string().max(200), id: z.string().max(40) }).parse(req.params);
    const { d, t, accountId } = await homeOf(req, key);
    const mine = new Set([...(d.repairs ?? []).filter((r) => r.tenantId === t.id).flatMap((r) => r.photos), ...(t.insurance ? [t.insurance.fileId] : [])]);
    if (!isUuid(id) || !mine.has(id)) fail(404, 'Not found.');
    const f = await db.one<{ mime: string; data: Buffer }>('select mime, data from doc_files where id = $1 and account_id = $2', [id, accountId]);
    if (!f) fail(404, 'This file is no longer kept.');
    return reply.header('Content-Type', f!.mime).header('Cache-Control', 'private, max-age=86400').header('Content-Disposition', 'inline').send(f!.data);
  });
  // A photo (JPEG or PNG) or a PDF, up to 5 MB. Kept with the landlord's files; shown once it is part of a request.
  const Upload = z.object({ name: z.string().trim().max(160), mime: z.enum(['image/jpeg', 'image/png', 'application/pdf']), data: z.string().max(7_000_000) });
  app.post('/api/portal/homes/:key/files', { bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const h = await homeOf(req, Key.parse(req.params).key, true);
    const b = Upload.parse(req.body);
    const bytes = Buffer.from(b.data, 'base64');
    if (!fileOk(b.mime, bytes) || bytes.length < 100 || bytes.length > 5 * 1024 * 1024) fail(400, `${b.name || 'That file'}: use a photo (JPEG or PNG) or a PDF up to 5 MB.`);
    const id = randomUUID();
    await db.query('insert into doc_files (id, account_id, kind, label, mime, data) values ($1, $2, $3, $4, $5, $6)', [id, h.accountId, 'tenant', `${h.me} - ${b.name || 'file'}`.slice(0, 160), b.mime, bytes]);
    return reply.code(201).send({ id });
  });
  /** Files this tenant uploaded to this landlord in the last day (so a request can only use its own uploads). */
  const ownUploads = async (accountId: string, me: string, ids: string[]) => {
    if (!ids.length) return true;
    if (!ids.every(isUuid)) return false;
    const rows = await db.query<{ id: string }>(`select id from doc_files where account_id = $1 and kind = 'tenant' and id = any($2::uuid[]) and label like $3 and created_at > now() - interval '1 day'`, [accountId, ids, `${me.replace(/[%_\\]/g, '')} - %`]);
    return rows.length === new Set(ids).size;
  };

  /** Saves a change to the landlord's data made by the tenant, then returns the saved copy. */
  const saveAs = async (h: Awaited<ReturnType<typeof homeOf>>, change: (d: AppState) => void) => {
    const next = structuredClone(h.d);
    change(next);
    return (await writeState(db, h.accountId, h.revision, next, 'Tenant')).data;
  };

  const RepairIn = z.object({
    title: z.string().trim().min(3).max(120), details: z.string().trim().max(2000).default(''), area: z.string().trim().min(1).max(60),
    urgency: z.enum(['urgent', 'soon', 'whenever']), enterOk: z.boolean(), availability: z.string().trim().max(300).default(''),
    photos: z.array(z.string().max(40)).max(6).default([]),
  });
  app.post('/api/portal/homes/:key/repairs', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const h = await homeOf(req, Key.parse(req.params).key, true);
    const b = RepairIn.parse(req.body);
    if (!(await ownUploads(h.accountId, h.me, b.photos))) fail(400, 'A photo could not be found. Add it again.');
    const lease = h.d.leases.filter((l) => l.tenantId === h.t.id).sort((a, b2) => b2.start.localeCompare(a.start))[0];
    const at = new Date().toISOString();
    const r: Repair = {
      id: randomUUID(), tenantId: h.t.id, leaseId: lease?.id ?? '', unitId: lease?.unitId ?? h.t.unitId, title: b.title, details: b.details, area: b.area,
      photos: b.photos, urgency: b.urgency, enterOk: b.enterOk, availability: b.availability, by: h.me, byEmail: h.email, createdAt: at, status: 'new',
      history: [{ at, what: 'reported', text: `Reported by ${h.me}` }],
    };
    const place = homePlace(h.d, h.t);
    const saved = await saveAs(h, (d) => {
      d.repairs = [r, ...(d.repairs ?? [])];
      d.audit.unshift({ id: randomUUID(), at, action: `${h.me} sent a repair request`, detail: `${r.title} (${URGENCY_SHORT[r.urgency]})` });
    });
    // Urgent requests also come to the landlord by email; the others wait on Home.
    const owner = saved.profile.email;
    if (owner && r.urgency === 'urgent') {
      await queueMail(db, { accountId: h.accountId, kind: 'repair-urgent', to: owner, replyTo: h.email, dedupeKey: `repair-urgent:${r.id}`,
        subject: `Urgent repair: ${r.title} at ${place}`,
        text: [`${h.me} sent an urgent repair request for ${place}.`, '', `What: ${r.title}`, `Where: ${r.area}`, ...(r.details ? ['', r.details] : []), '',
          `Can someone come in when they are not home: ${r.enterOk ? 'Yes' : 'No'}`, ...(r.availability ? [`Usually home: ${r.availability}`] : []), '',
          `Open it in Keyholder: ${cfg.appUrl}/#/repairs`, '', `Reply to this email to reach ${h.me}.`].join('\n') }).catch(() => null);
    }
    return reply.code(201).send({ id: r.id });
  });
  const InsuranceIn = z.object({ fileId: z.string().max(40), fileName: z.string().trim().max(160), expires: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), insurer: z.string().trim().max(120).default('') });
  app.post('/api/portal/homes/:key/insurance', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req) => {
    const h = await homeOf(req, Key.parse(req.params).key, true);
    const b = InsuranceIn.parse(req.body);
    if (b.expires < todayISO()) fail(400, 'That date has passed. Upload your current insurance.');
    if (!(await ownUploads(h.accountId, h.me, [b.fileId]))) fail(400, 'The file could not be found. Add it again.');
    const at = new Date().toISOString();
    await saveAs(h, (d) => {
      const t = d.tenants.find((x) => x.id === h.t.id)!;
      t.insurance = { fileId: b.fileId, fileName: b.fileName || 'Insurance', expires: b.expires, ...(b.insurer ? { insurer: b.insurer } : {}), uploadedAt: at, by: h.me };
      d.audit.unshift({ id: randomUUID(), at, action: `${h.me} uploaded their tenant insurance`, detail: `Ends ${b.expires}` });
    });
    return { ok: true };
  });

  // ---------------- The landlord's side of a repair (sent only when they slide to send) ----------------
  const repairOf = async (accountId: string, id: string) => {
    const s = await readState(db, accountId);
    const r = s.data?.repairs?.find((x) => x.id === id);
    if (!r) fail(404, 'That repair is not saved yet. Try again in a moment.');
    const t = s.data!.tenants.find((x) => x.id === r!.tenantId);
    return { d: s.data!, r: r!, t };
  };
  const Id = z.object({ id: z.string().max(80) });
  // The job, to the contractor: where, what, photos (a private link), when the tenant is home, and whether they can go in.
  app.post('/api/repairs/:id/job', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const { u, accountId } = await ownerAccount(req);
    const { d, r, t } = await repairOf(accountId, Id.parse(req.params).id);
    const c = d.contractors?.find((x) => x.id === r.contractorId);
    if (!c?.email) fail(400, 'Pick a contractor with an email address first.');
    const token = newToken();
    await db.query('insert into share_links (token_hash, account_id, kind, notice_id, person, email, expires_at) values ($1, $2, $3, $4, $5, $6, $7)',
      [sha256(token), accountId, 'repair', r.id, c!.name, c!.email, new Date(Date.now() + 90 * 86400_000)]);
    const place = t ? homePlace(d, t) : 'the rental';
    const landlord = d.profile.name || u.name;
    const when = r.scheduledOn ? `${r.scheduledOn}${r.scheduledTime ? ` at ${r.scheduledTime}` : ''}` : 'to be agreed';
    const id = await queueMail(db, { accountId, kind: 'repair-job', to: c!.email, toName: c!.name, replyTo: u.email, cc: u.email, dedupeKey: `repair-job:${r.id}:${r.scheduledOn ?? ''}:${new Date().toISOString().slice(0, 16)}`,
      subject: `Repair job: ${r.title} at ${place}`,
      text: [`Hello ${c!.name.split(' ')[0]},`, '', `${landlord} would like you to do this repair.`, '', `Where: ${place}`, `What: ${r.title} (${r.area})`, ...(r.details ? [r.details] : []), `When: ${when}`, '',
        `Tenant usually home: ${r.availability || 'not given'}`, `You can go in when the tenant is not home: ${r.enterOk ? 'Yes' : 'No, only when they are home'}`, '',
        `Photos and details: ${cfg.appUrl}/job/${token}`, '', `Reply to this email to reach ${landlord}. Send your invoice by replying when the work is done.`].join('\n') });
    await audit(db, { actor: u.email, actorId: u.id, accountId, scope: 'app', action: 'Repair job emailed', detail: `${r.title} to ${c!.email}`, ip: ip(req) });
    return { to: id ? c!.email : null };
  });
  // The tenant is told where their request stands: scheduled, fixed or declined.
  app.post('/api/repairs/:id/tell', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const { u, accountId } = await ownerAccount(req);
    const { d, r, t } = await repairOf(accountId, Id.parse(req.params).id);
    if (r.status === 'new') fail(400, 'Schedule, finish or decline the repair first.');
    const people = (t ? tenantPeople(t) : []).filter((p) => p.email);
    if (!people.length) fail(400, "Add the tenant's email address first.");
    const landlord = d.profile.name || u.name;
    const line = r.status === 'scheduled' ? `It is scheduled for ${r.scheduledOn ?? 'a date to be agreed'}${r.scheduledTime ? ` at ${r.scheduledTime}` : ''}.`
      : r.status === 'done' ? `It is fixed${r.doneOn ? ` (${r.doneOn})` : ''}.` : `${landlord} will not do this repair${r.declinedReason ? `: ${r.declinedReason}` : '.'}`;
    const [p, ...rest] = people;
    await queueMail(db, { accountId, kind: 'repair-update', to: p.email, toName: p.name, also: rest.map((x) => ({ email: x.email, name: x.name })), replyTo: u.email,
      dedupeKey: `repair-update:${r.id}:${r.status}:${r.scheduledOn ?? ''}:${r.scheduledTime ?? ''}`,
      subject: `Your repair request: ${r.title}`,
      text: [`Hello ${people.map((x) => x.name.split(' ')[0]).filter(Boolean).join(' & ') || 'there'},`, '', `About your repair request "${r.title}": ${line}`, '',
        `See it in your tenant portal: ${portalUrl()}`, '', `Reply to this email to reach ${landlord}.`].join('\n') });
    return { to: people.map((x) => x.email) };
  });

  // ---------------- What a contractor opens from the job email (/job/<token>) ----------------
  const jobOf = async (token: string) => {
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) fail(404, 'This link is not right.');
    const l = await db.one<{ account_id: string; notice_id: string; person: string; expires_at: Date }>(`select account_id, notice_id, person, expires_at from share_links where token_hash = $1 and kind = 'repair'`, [sha256(token)]);
    if (!l || new Date(l.expires_at) < new Date()) fail(404, 'This link has expired. Ask the landlord to send the job again.');
    const s = await readState(db, l!.account_id);
    const r = s.data?.repairs?.find((x) => x.id === l!.notice_id);
    if (!r) fail(404, 'The landlord removed this job.');
    return { l: l!, d: s.data!, r: r! };
  };
  app.get('/api/job/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = z.object({ token: z.string().max(100) }).parse(req.params);
    const { l, d, r } = await jobOf(token);
    const t = d.tenants.find((x) => x.id === r.tenantId);
    return { contractor: l.person, landlord: d.profile.name || 'The landlord', landlordEmail: d.profile.email ?? '', place: t ? homePlace(d, t) : 'The rental',
      title: r.title, area: r.area, details: r.details, urgency: URGENCY_SHORT[r.urgency], when: r.scheduledOn ? `${r.scheduledOn}${r.scheduledTime ? ` at ${r.scheduledTime}` : ''}` : '',
      availability: r.availability, enterOk: r.enterOk, photos: r.photos.filter(isUuid), done: r.status === 'done' || r.status === 'declined' };
  });
  app.get('/api/job/:token/files/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { token, id } = z.object({ token: z.string().max(100), id: z.string().max(40) }).parse(req.params);
    const { l, r } = await jobOf(token);
    if (!r.photos.includes(id) || !isUuid(id)) fail(404, 'Not found.');
    const f = await db.one<{ mime: string; data: Buffer }>('select mime, data from doc_files where id = $1 and account_id = $2', [id, l.account_id]);
    if (!f) fail(404, 'This photo is no longer kept.');
    return reply.header('Content-Type', f!.mime).header('Cache-Control', 'private, max-age=86400').send(f!.data);
  });
}

/**
 * Daily: tenant insurance that ends in 30 days. The landlord and each person on the lease get one email each
 * (once per policy end date). The landlord's email lists every tenant whose insurance is ending.
 */
export async function insuranceReminders(cfg: Config, db: Db, today = todayISO()) {
  const rows = await db.query<{ account_id: string }>(`select account_id from account_state where jsonb_path_exists(data, '$.tenants[*].insurance')`);
  let sent = 0;
  for (const { account_id } of rows) {
    const s = await readState(db, account_id);
    const d = s.data; if (!d || d.profile.sample) continue;
    for (const t of insuranceExpiring(d, today, 30)) {
      const ins = t.insurance!;
      if (ins.expires < today) continue; // already ended: the landlord sees it on the tenant's page
      const place = homePlace(d, t);
      for (const p of tenantPeople(t).filter((x) => x.email)) {
        const id = await queueMail(db, { accountId: account_id, kind: 'insurance-tenant', to: p.email, toName: p.name, ...(d.profile.email ? { replyTo: d.profile.email } : {}), dedupeKey: `insurance:${account_id}:${t.id}:${ins.expires}:${lower(p.email)}`,
          subject: 'Your tenant insurance ends soon',
          text: [`Hello ${p.name.split(' ')[0] || 'there'},`, '', `The tenant insurance on file for ${place} ends on ${ins.expires}. When you renew it, upload the new copy in your tenant portal.`, '', `Open my portal: ${cfg.appUrl}/portal`, '', `Reply to this email to reach ${d.profile.name || 'your landlord'}.`].join('\n') });
        if (id) sent++;
      }
      if (d.profile.email) {
        const id = await queueMail(db, { accountId: account_id, kind: 'insurance-landlord', to: d.profile.email, toName: d.profile.name, dedupeKey: `insurance:${account_id}:${t.id}:${ins.expires}:landlord`,
          subject: `${t.names.join(' & ')}: tenant insurance ends ${ins.expires}`,
          text: [`The tenant insurance for ${t.names.join(' & ')} (${place}) ends on ${ins.expires}. They were reminded to upload the new copy.`, '', `See it in Keyholder: ${cfg.appUrl}/#/rent/tenant/${t.id}`].join('\n') });
        if (id) sent++;
      }
    }
  }
  return { sent };
}
