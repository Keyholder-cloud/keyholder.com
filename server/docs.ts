import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppState, Notice } from '../src/data/types';
import { tenantPeople } from '../src/lib/people';
import type { Config } from './config';
import type { Db, Q } from './db';
import { inspectionPhotos, queueMail, signerImages, type LeaseSigner } from './email';
import { leasePdf } from './leasePdf';
import { formById } from '../src/lib/forms';
import { fmt as fmtMoney } from '../src/lib/money';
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
const OFFICIAL_NAME: Record<string, string> = { 'on-lease': "Ontario's Standard Form of Lease", 'bc-1': "BC's Residential Tenancy Agreement" };
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const XLS = 'application/vnd.ms-excel';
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

/** Who signs a lease, in the form's order (landlord, then each tenant), with what they signed. */
export function leaseSigners(d: AppState, n: Notice): LeaseSigner[] {
  const sg = n.signing;
  if (!sg) return [];
  const ll = sg.landlord;
  return [
    { role: 'Landlord', index: 0, name: ll?.name || d.profile.name || 'Landlord', email: d.profile.email, ...(ll ? { signed: { how: ll.how, at: ll.at, fileId: ll.fileId } } : {}) },
    ...sg.tenants.map((t, i): LeaseSigner => ({ role: 'Tenant', index: i, name: t.name, email: t.email, ...(t.signed ? { signed: { how: t.signed.how, at: t.signed.at, fileId: t.signed.fileId, ip: t.signed.ip } } : {}) })),
  ];
}
const leaseFile = (n: Notice, who: string) => `${n.kind} - ${who} - ${n.servedOn ?? n.createdAt.slice(0, 10)}${n.status === 'signed' ? ' - signed' : ''}`.replace(/[^\w &.-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) + '.pdf';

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
  const Upload = z.object({ kind: z.enum(['photo', 'signature', 'bill', 'receipt']), name: z.string().trim().max(160), mime: z.enum(['image/jpeg', 'image/png', 'application/pdf', XLSX, XLS]), data: z.string().max(7_000_000) });
  app.post('/api/docs/files', { bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { accountId } = await ownerAccount(req);
    const b = Upload.parse(req.body);
    const bytes = Buffer.from(b.data, 'base64');
    // A copy of a bill or a receipt can be a PDF or an Excel file too; photos and signatures are pictures only.
    const doc = b.kind === 'bill' || b.kind === 'receipt';
    const okBytes = b.mime === 'application/pdf' ? bytes.subarray(0, 4).toString('latin1') === '%PDF'
      : b.mime === XLSX ? bytes.subarray(0, 4).toString('hex') === '504b0304'
      : b.mime === XLS ? bytes.subarray(0, 4).toString('hex') === 'd0cf11e0'
      : fileOk(b.mime, bytes);
    if ((!doc && !b.mime.startsWith('image/')) || !okBytes || bytes.length < 100 || bytes.length > 5 * 1024 * 1024)
      fail(400, `${b.name || 'That file'}: use a photo (JPEG or PNG)${doc ? ', a PDF or an Excel file' : ''} up to 5 MB.`);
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
    if (l.kind === 'lease') {
      const sg = n.signing;
      const me = sg ? sg.tenants.findIndex((t) => (l.email && t.email?.toLowerCase() === l.email.toLowerCase()) || t.name === l.person) : -1;
      const lease = d.leases.find((x) => x.id === n.leaseId);
      return { ...base, lease: {
        code: n.kind, title: formById(n.formId)?.title ?? 'Residential lease', start: lease?.start ?? '', end: n.details?.termType === 'fixed' ? n.details?.termEnd ?? '' : '',
        rent: lease ? `${fmtMoney(lease.rent)} a month` : '', complete: n.status === 'signed',
        landlordSigned: !!sg?.landlord, signers: (sg?.tenants ?? []).map((t) => ({ name: t.name, signed: !!t.signed, at: t.signed?.at ?? '' })),
        me, mine: me >= 0 ? { signed: !!sg!.tenants[me].signed, at: sg!.tenants[me].signed?.at ?? '' } : null,
      } };
    }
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
    if (l.kind === 'lease' && leaseOf(n)) {
      const t = d.tenants.find((x) => x.id === n.tenantId);
      return sendPdf(reply, await leaseBytes(d, n), leaseFile(n, t?.names.join(' & ') ?? 'Tenant'));
    }
    if (l.kind !== 'inspection' || !n.inspection) fail(404, 'Not found.');
    const r = inspectionReport(d, n);
    return sendPdf(reply, await inspectionPdf(r.data, await inspectionPhotos(db, r.photos)), r.filename);
  });
  // A tenant signs their lease: their signature is kept, the landlord is told, and once everyone has signed,
  // everyone gets the signed lease.
  const Sign = z.object({ how: z.enum(['type', 'draw', 'upload']), mime: z.enum(['image/png', 'image/jpeg']), data: z.string().min(100).max(3_000_000), agree: z.literal(true) });
  app.post('/api/t/:token/sign', { bodyLimit: 4 * 1024 * 1024, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { token } = Token.parse(req.params);
    const b = Sign.parse(req.body);
    const { l, s, n, d } = await linkOf(token);
    if (l.kind !== 'lease' || !leaseOf(n) || !n.signing) fail(404, 'Not found.');
    if (n.status === 'signed') fail(409, 'Everyone has signed this lease already. Your signed copy was emailed to you.');
    const me = n.signing!.tenants.findIndex((t) => (l.email && t.email?.toLowerCase() === l.email.toLowerCase()) || t.name === l.person);
    if (me < 0) fail(404, 'This link is not for anyone on this lease. Ask your landlord to send it again.');
    if (n.signing!.tenants[me].signed) fail(409, 'You have signed this lease already.');
    const bytes = Buffer.from(b.data, 'base64');
    if (!fileOk(b.mime, bytes) || bytes.length > 2 * 1024 * 1024) fail(400, 'That signature picture could not be read. Try again.');
    const fileId = randomUUID();
    await db.query('insert into doc_files (id, account_id, kind, label, mime, data) values ($1, $2, $3, $4, $5, $6)', [fileId, l.account_id, 'signature', `Signature - ${l.person}`.slice(0, 160), b.mime, bytes]);
    const at = new Date().toISOString();
    const next = structuredClone(d);
    const nn = next.notices.find((x) => x.id === n.id)!;
    nn.signing!.tenants[me].signed = { name: nn.signing!.tenants[me].name, how: b.how, at, fileId, ip: ip(req) };
    const done = !!nn.signing!.landlord && nn.signing!.tenants.every((t) => t.signed);
    if (done) { nn.status = 'signed'; nn.tenantSignedOn = at.slice(0, 10); nn.signing!.completedAt = at; }
    next.audit.unshift({ id: randomUUID(), at, action: `${nn.signing!.tenants[me].name} signed the lease`, detail: done ? 'Everyone has signed' : `${nn.signing!.tenants.filter((t) => !t.signed).length} still to sign` });
    const w = await writeState(db, l.account_id, s.revision, next, 'Tenant');
    const saved = w.data.notices.find((x) => x.id === n.id) ?? nn;
    if (done) await sendSigned(l.account_id, w.data, saved);
    else if (d.profile.email) {
      await queueMail(db, { accountId: l.account_id, kind: 'lease-signed-one', to: d.profile.email, dedupeKey: `lease-signed-one:${n.id}:${me}`,
        subject: `${nn.signing!.tenants[me].name} signed the lease`,
        text: [`${nn.signing!.tenants[me].name} signed the lease for ${placeOf(d, n)}. Still to sign: ${nn.signing!.tenants.filter((t) => !t.signed).map((t) => t.name).join(', ')}.`, '', `See it in Keyholder: ${cfg.appUrl}/#/paperwork/leases`].join('\n') }).catch(() => null);
    }
    return reply.code(201).send({ ok: true, complete: done });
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

  // ---------------- Leases signed in Keyholder ----------------
  const leaseOf = (n: Notice | undefined) => !!n && formById(n.formId)?.situation === 'lease' && !!n.official;
  const leaseBytes = async (d: AppState, n: Notice) => leasePdf(n.formId, n.official!.values, await signerImages(db, leaseSigners(d, n)));
  app.get('/api/notices/:id/lease.pdf', async (req, reply) => {
    const { accountId } = await ownerAccount(req);
    const { s, n } = await noticeOf(accountId, z.object({ id: z.string().max(80) }).parse(req.params).id);
    if (!leaseOf(n)) fail(404, 'That lease is not saved yet. Try again in a moment.');
    const t = s.data!.tenants.find((x) => x.id === n!.tenantId);
    return sendPdf(reply, await leaseBytes(s.data!, n!), leaseFile(n!, t?.names.join(' & ') ?? 'Tenant'), (req.query as { download?: string }).download === '1');
  });
  /** Everyone has signed: the signed lease to each tenant and to the landlord. */
  const sendSigned = async (accountId: string, d: AppState, n: Notice) => {
    const t = d.tenants.find((x) => x.id === n.tenantId);
    const who = t?.names.join(' & ') ?? 'Tenant';
    const place = placeOf(d, n);
    const landlord = d.profile.name || 'Your landlord';
    const att = { kind: 'lease' as const, formId: n.formId, values: n.official!.values, signers: leaseSigners(d, n), filename: leaseFile({ ...n, status: 'signed' }, who) };
    const to: string[] = [];
    for (const p of n.signing!.tenants.filter((x) => x.email)) {
      const id = await queueMail(db, { accountId, kind: 'lease-signed', to: p.email!, toName: p.name, ...(d.profile.email ? { replyTo: d.profile.email } : {}), dedupeKey: `lease-signed:${n.id}:${p.email!.toLowerCase()}`,
        subject: `Your signed lease: ${place}`,
        text: [`Hello ${p.name},`, '', `Everyone has signed the lease for ${place}. Your signed copy is attached as a PDF, with a last page that records who signed and when. Keep it somewhere safe.`, '', `Reply to this email to reach ${landlord}.`].join('\n'),
        attachment: att });
      if (id) to.push(p.email!);
    }
    if (d.profile.email) {
      await queueMail(db, { accountId, kind: 'lease-signed', to: d.profile.email, toName: d.profile.name, dedupeKey: `lease-signed:${n.id}:landlord`,
        subject: `Signed by everyone: ${n.kind} for ${who}`,
        text: [`${who} signed the lease for ${place}. The signed lease is attached, and it is in Keyholder under Paperwork → Leases.`, '', `Open Keyholder: ${cfg.appUrl}/#/paperwork/leases`].join('\n'),
        attachment: att });
      to.push(d.profile.email);
    }
    return to;
  };
  // Sent when the landlord slides to sign and send: each tenant who has not signed gets their own link; the landlord a copy.
  app.post('/api/notices/:id/lease/send', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { u, accountId } = await ownerAccount(req);
    const { s, n } = await noticeOf(accountId, z.object({ id: z.string().max(80) }).parse(req.params).id);
    if (!leaseOf(n) || !n!.signing) fail(404, 'That lease is not saved yet. Try again in a moment.');
    if (!n!.signing!.landlord) fail(400, 'Sign the lease first.');
    if (n!.status === 'signed') fail(409, 'Everyone has signed this lease already.');
    const d = s.data!;
    const people = n!.signing!.tenants.filter((t) => !t.signed && t.email);
    if (!people.length) fail(400, "Add the tenant's email address first, or have them sign on your device.");
    const landlord = d.profile.name || u.name;
    const place = placeOf(d, n!);
    const t = d.tenants.find((x) => x.id === n!.tenantId);
    const att = { kind: 'lease' as const, formId: n!.formId, values: n!.official!.values, signers: leaseSigners(d, n!), filename: leaseFile(n!, t?.names.join(' & ') ?? 'Tenant') };
    const expires = new Date(Date.now() + 60 * 86400_000);
    const round = new Date().toISOString().slice(0, 16);
    for (const [k, p] of people.entries()) {
      const link = await newLink(db, accountId, 'lease', n!.id, p.name, p.email!, expires);
      await queueMail(db, {
        to: p.email!, toName: p.name, replyTo: u.email, ...(k === 0 ? { cc: u.email } : {}), kind: 'lease-sign', accountId, dedupeKey: `lease-sign:${n!.id}:${p.email!.toLowerCase()}:${round}`,
        subject: `Your lease to sign: ${place}`,
        text: [`Hello ${p.name},`, '', `${landlord} has prepared and signed your lease for ${place}${OFFICIAL_NAME[n!.formId] ? ` (${OFFICIAL_NAME[n!.formId]})` : ''}. It is attached as a PDF so you can read it.`, '',
          'To sign it, open your own secure link. You can type your name, draw your signature, or upload a picture of it:', link, '',
          `When everyone has signed, you will get the signed lease by email. Reply to this email to reach ${landlord}.`].join('\n'),
        attachment: att,
      });
    }
    await audit(db, { actor: u.email, actorId: u.id, accountId, scope: 'app', action: 'Lease sent to sign', detail: `${n!.kind} to ${people.map((p) => p.email).join(', ')}`, ip: ip(req) });
    return { queued: people.length, to: people.map((p) => p.email!) };
  });
  // Signed in person on the landlord's device: once everyone has, the signed copies go out.
  app.post('/api/notices/:id/lease/complete', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { accountId } = await ownerAccount(req);
    const { s, n } = await noticeOf(accountId, z.object({ id: z.string().max(80) }).parse(req.params).id);
    if (!leaseOf(n) || !n!.signing) fail(404, 'That lease is not saved yet. Try again in a moment.');
    if (!n!.signing!.landlord || n!.signing!.tenants.some((t) => !t.signed)) fail(409, 'Not everyone has signed yet.');
    return { to: await sendSigned(accountId, s.data!, n!) };
  });

}
