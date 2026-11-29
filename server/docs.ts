import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppState, Notice } from '../src/data/types';
import { tenantPeople } from '../src/lib/people';
import type { Config } from './config';
import type { Db, Q } from './db';
import { inspectionPhotos, queueMail } from './email';
import { inspectionPdf, type InspectionPdfData } from './inspectionPdf';
import { newToken, sha256 } from './security';
import { audit, readState, writeState, type User } from './services';

// Inspections and leases that leave the app: photos and signatures (doc_files), and the secure links tenants
// open to see an inspection report and say what they disagree with, or to sign their lease (share_links).
// Nothing here reaches a tenant unless the landlord sent it (the slide in the app calls the send routes).

type Deps = {
  db: Db; cfg: Config; fail: (status: number, message: string) => never;
  ownerAccount: (req: FastifyRequest) => Promise<{ u: User; accountId: string }>;
  ip: (req: FastifyRequest) => string;
};

const today = () => new Date().toISOString().slice(0, 10);
const fileOk = (mime: string, b: Buffer) => (mime === 'image/png' ? b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff);
const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);

/** Where the tenant lives, as people say it: "Unit 2, 12 Faraday St". */
export function placeOf(d: AppState, n: Notice) {
  const l = d.leases.find((x) => x.id === n.leaseId); const un = d.units.find((x) => x.id === l?.unitId); const pr = d.properties.find((x) => x.id === un?.propertyId);
  if (!pr) return 'your rental';
  return `${un ? (/^[A-Z0-9]{1,3}$/i.test(un.label) ? `Unit ${un.label}, ` : `${un.label}, `) : ''}${l?.room ? `${l.room}, ` : ''}${pr.address}${pr.city ? `, ${pr.city}` : ''}`;
}

/** The report PDF's content and its photos (from the notice as it is now, disputes included). */
export function inspectionReport(d: AppState, n: Notice) {
  const i = n.inspection!;
  const t = d.tenants.find((x) => x.id === n.tenantId);
  const photos = i.rooms.flatMap((r) => (r.photos ?? []).filter(isUuid).map((id) => ({ id, room: r.name, note: r.note })));
  const data: InspectionPdfData = {
    moveType: i.moveType, date: i.date, landlord: d.profile.name || 'The landlord', tenants: t?.names.join(' & ') ?? 'The tenant', rental: placeOf(d, n),
    present: i.present, rooms: i.rooms.map((r) => ({ name: r.name, condition: r.condition, note: r.note, photos: (r.photos ?? []).filter(isUuid).length })),
    disputeBy: i.disputeBy, disputes: i.disputes?.map((x) => ({ room: x.room, text: x.text, by: x.by, at: x.at })),
  };
  const filename = `${i.moveType} inspection - ${data.tenants} - ${i.date}`.replace(/[^\w &.-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) + '.pdf';
  return { data, photos, filename };
}

export function registerDocs(app: FastifyInstance, { db, cfg, fail, ownerAccount, ip }: Deps) {
  const sendPdf = (reply: FastifyReply, pdf: Uint8Array, filename: string, download = false) =>
    reply.header('Content-Type', 'application/pdf').header('Cache-Control', 'private, no-store')
      .header('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${filename.replace(/[^\w &.-]/g, '')}"`).send(Buffer.from(pdf));
  const noticeOf = async (accountId: string, id: string) => {
    const s = await readState(db, accountId);
    const n = s.data?.notices?.find((x) => x.id === id);
    return { s, n };
  };

  // ---------------- Photos and signature pictures (the landlord's) ----------------
  const Upload = z.object({ kind: z.enum(['photo', 'signature']), name: z.string().trim().max(160), mime: z.enum(['image/jpeg', 'image/png']), data: z.string().max(7_000_000) });
  app.post('/api/docs/files', { bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { accountId } = await ownerAccount(req);
    const b = Upload.parse(req.body);
    const bytes = Buffer.from(b.data, 'base64');
    if (!fileOk(b.mime, bytes) || bytes.length < 100 || bytes.length > 5 * 1024 * 1024) fail(400, `${b.name || 'That file'}: use a photo (JPEG or PNG) up to 5 MB.`);
    const id = randomUUID();
    await db.query('insert into doc_files (id, account_id, kind, label, mime, data) values ($1, $2, $3, $4, $5, $6)', [id, accountId, b.kind, b.name || b.kind, b.mime, bytes]);
    return reply.code(201).send({ id });
  });
  const sendFile = async (reply: FastifyReply, accountId: string, id: string) => {
    if (!isUuid(id)) fail(404, 'Not found.');
    const f = await db.one<{ mime: string; data: Buffer }>('select mime, data from doc_files where id = $1 and account_id = $2', [id, accountId]);
    if (!f) fail(404, 'This photo is no longer kept.');
    return reply.header('Content-Type', f!.mime).header('Cache-Control', 'private, max-age=86400').send(f!.data);
  };
  app.get('/api/docs/files/:id', async (req, reply) => {
    const { accountId } = await ownerAccount(req);
    return sendFile(reply, accountId, z.object({ id: z.string().max(40) }).parse(req.params).id);
  });

  // ---------------- Inspection reports ----------------
  app.get('/api/notices/:id/inspection.pdf', async (req, reply) => {
    const { accountId } = await ownerAccount(req);
    const { s, n } = await noticeOf(accountId, z.object({ id: z.string().max(80) }).parse(req.params).id);
    if (!n?.inspection) fail(404, 'That inspection is not saved yet. Try again in a moment.');
    const r = inspectionReport(s.data!, n!);
    return sendPdf(reply, await inspectionPdf(r.data, await inspectionPhotos(db, r.photos)), r.filename, (req.query as { download?: string }).download === '1');
  });
  /** A secure link for one person (its token is shown once, in their email). */
  const newLink = async (q: Q, accountId: string, kind: 'inspection' | 'lease', noticeId: string, person: string, email: string | null, expires: Date) => {
    const token = newToken();
    await q.query('insert into share_links (token_hash, account_id, kind, notice_id, person, email, expires_at) values ($1, $2, $3, $4, $5, $6, $7)', [sha256(token), accountId, kind, noticeId, person, email, expires]);
    return `${cfg.appUrl}/t/${token}`;
  };
  // Sent when the landlord slides to send: to every tenant on the lease with an email, a copy to the landlord.
  app.post('/api/notices/:id/inspection/send', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { u, accountId } = await ownerAccount(req);
    const { s, n } = await noticeOf(accountId, z.object({ id: z.string().max(80) }).parse(req.params).id);
    if (!n?.inspection) fail(404, 'That inspection is not saved yet. Try again in a moment.');
    const d = s.data!;
    const t = d.tenants.find((x) => x.id === n!.tenantId);
    const people = (t ? tenantPeople(t) : []).filter((p) => p.email);
    if (!people.length) fail(400, "Add the tenant's email address first.");
    const landlord = d.profile.name || u.name;
    const r = inspectionReport(d, n!);
    const i = n!.inspection!;
    const place = placeOf(d, n!);
    const until = new Date(`${i.disputeBy}T23:59:59`);
    const expires = new Date(until.getTime() + 60 * 86400_000);
    const byDay = new Date(`${i.disputeBy}T12:00:00`).toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    let queued = 0;
    for (const [k, p] of people.entries()) {
      const link = await newLink(db, accountId, 'inspection', n!.id, p.name || t!.names[0], p.email, expires);
      const id = await queueMail(db, {
        to: p.email, toName: p.name, replyTo: u.email, ...(k === 0 ? { cc: u.email } : {}), kind: 'inspection', accountId, dedupeKey: `inspection:${n!.id}:${p.email.toLowerCase()}:${i.sentAt ?? 'first'}`,
        subject: `${i.moveType} inspection report: ${place}`,
        text: [`Hello ${p.name || t!.names.join(' & ')},`, '',
          `Here is the ${i.moveType.toLowerCase()} inspection report for ${place}, done on ${new Date(`${i.date}T12:00:00`).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' })}. It is attached as a PDF, with photos of anything in fair or damaged condition.`, '',
          `If you disagree with anything in it, tell ${landlord} by ${byDay}, room by room, here:`, link, '',
          'What you send is added to the report. Keep this report with your lease.', '',
          `Reply to this email to reach ${landlord}.`].join('\n'),
        attachment: { kind: 'inspection', data: r.data, photos: r.photos, filename: r.filename },
      });
      if (id) queued++;
    }
    await audit(db, { actor: u.email, actorId: u.id, accountId, scope: 'app', action: 'Inspection report emailed', detail: `${i.moveType} to ${people.length} tenant${people.length > 1 ? 's' : ''}`, ip: ip(req) });
    return { queued, to: people.map((p) => p.email) };
  });

  // ---------------- What a tenant opens from their email (/t/<token>) ----------------
  type Link = { account_id: string; kind: 'inspection' | 'lease'; notice_id: string; person: string; email: string | null; expires_at: Date };
  const linkOf = async (token: string) => {
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) fail(404, 'This link is not right. Ask your landlord to send it again.');
    const l = await db.one<Link>('select account_id, kind, notice_id, person, email, expires_at from share_links where token_hash = $1', [sha256(token)]);
    if (!l) fail(404, 'This link is not right. Ask your landlord to send it again.');
    if (new Date(l!.expires_at) < new Date()) fail(410, 'This link has expired. Ask your landlord to send it again.');
    const s = await readState(db, l!.account_id);
    const n = s.data?.notices?.find((x) => x.id === l!.notice_id);
    if (!n) fail(404, 'Your landlord removed this document.');
    return { l: l!, s, n: n!, d: s.data! };
  };
  const Token = z.object({ token: z.string().max(100) });
  app.get('/api/t/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = Token.parse(req.params);
    const { l, n, d } = await linkOf(token);
    await db.query('update share_links set last_opened_at = now() where token_hash = $1', [sha256(token)]);
    const base = { kind: l.kind, person: l.person, landlord: d.profile.name || 'Your landlord', place: placeOf(d, n) };
    if (l.kind === 'inspection') {
      const i = n.inspection!;
      return { ...base, inspection: {
        moveType: i.moveType, date: i.date, present: i.present, disputeBy: i.disputeBy, open: today() <= i.disputeBy,
        rooms: i.rooms.map((r) => ({ name: r.name, condition: r.condition, note: r.note ?? '', photos: (r.photos ?? []).filter(isUuid) })),
        disputes: (i.disputes ?? []).filter((x) => x.by === l.person).map((x) => ({ room: x.room, text: x.text, at: x.at })),
      } };
    }
    return base;
  });
  app.get('/api/t/:token/files/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { token, id } = z.object({ token: z.string().max(100), id: z.string().max(40) }).parse(req.params);
    const { l, n } = await linkOf(token);
    // Only the pictures in this document.
    const mine = l.kind === 'inspection' ? (n.inspection?.rooms ?? []).flatMap((r) => r.photos ?? []) : [];
    if (!mine.includes(id)) fail(404, 'Not found.');
    return sendFile(reply, l.account_id, id);
  });
  app.get('/api/t/:token/pdf', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { token } = Token.parse(req.params);
    const { l, n, d } = await linkOf(token);
    if (l.kind !== 'inspection' || !n.inspection) fail(404, 'Not found.');
    const r = inspectionReport(d, n);
    return sendPdf(reply, await inspectionPdf(r.data, await inspectionPhotos(db, r.photos)), r.filename);
  });
  // The tenant disagrees: added to the report, and the landlord gets an email.
  const Dispute = z.object({ items: z.array(z.object({ room: z.string().trim().min(1).max(80), text: z.string().trim().min(3).max(1500) })).min(1).max(30) });
  app.post('/api/t/:token/dispute', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { token } = Token.parse(req.params);
    const b = Dispute.parse(req.body);
    const { l, s, n, d } = await linkOf(token);
    if (l.kind !== 'inspection' || !n.inspection) fail(404, 'Not found.');
    if (today() > n.inspection!.disputeBy) fail(409, `The time to disagree ended on ${n.inspection!.disputeBy}. Talk to your landlord directly.`);
    const rooms = new Set(n.inspection!.rooms.map((r) => r.name));
    if (b.items.some((x) => !rooms.has(x.room) && x.room !== 'Other')) fail(400, 'Pick a room from the report.');
    const at = new Date().toISOString();
    const next = structuredClone(d);
    const nn = next.notices.find((x) => x.id === n.id)!;
    nn.inspection!.disputes = [...(nn.inspection!.disputes ?? []), ...b.items.map((x) => ({ id: randomUUID(), room: x.room, text: x.text, by: l.person, at }))];
    next.audit.unshift({ id: randomUUID(), at, action: `${l.person} disagreed with the ${n.inspection!.moveType.toLowerCase()} inspection`, detail: b.items.map((x) => x.room).join(', ') });
    await writeState(db, l.account_id, s.revision, next, 'Tenant');
    const owner = d.profile.email;
    if (owner) {
      await queueMail(db, { accountId: l.account_id, kind: 'inspection-dispute', to: owner, ...(l.email ? { replyTo: l.email } : {}),
        subject: `${l.person} disagrees with the ${n.inspection!.moveType.toLowerCase()} inspection`,
        text: [`${l.person} sent what they disagree with in the ${n.inspection!.moveType.toLowerCase()} inspection report for ${placeOf(d, n)}:`, '',
          ...b.items.map((x) => `${x.room}: ${x.text}`), '', 'It is added to the report. See it in Keyholder: ' + `${cfg.appUrl}/#/rent/tenant/${n.tenantId}`,
          ...(l.email ? ['', `Reply to this email to answer ${l.person}.`] : [])].join('\n') }).catch(() => null);
    }
    return reply.code(201).send({ ok: true });
  });
}
