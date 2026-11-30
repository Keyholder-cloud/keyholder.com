import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Applicant, AppState } from '../src/data/types';
import { CREDIT_SOURCES, ID_TYPES } from '../src/lib/applyDocs';
import { fmt as fmtMoney } from '../src/lib/money';
import type { Config } from './config';
import type { Db, Q } from './db';
import { queueMail } from './email';
import { newToken, sha256 } from './security';
import { readState, writeState, type User } from './services';

// Co-applicants: everyone after the first person on an application gets their own private link
// (keyholder.cloud/co/<token>) to send their own ID, credit score and report, and pay stubs. The first applicant
// sends theirs on the application form. The landlord sees who has sent theirs, and can send a reminder or copy a link.

export const LINK_DAYS = 14;
export const MAX_STUBS = 12;

type UploadT = { name: string; mime: 'image/jpeg' | 'image/png' | 'application/pdf'; data: string };
type Deps = {
  db: Db; cfg: Config; fail: (status: number, message: string) => never;
  ownerAccount: (req: FastifyRequest) => Promise<{ u: User; accountId: string }>;
  UploadFile: z.ZodType<UploadT>; fileBytes: (f: UploadT) => Buffer;
};

/** Where the rental is, for the emails and the page: "Unit 2 · 12 Faraday St, Toronto". */
export function rentalOf(d: AppState, a: Applicant) {
  const unit = d.units.find((u) => u.id === a.unitId);
  const prop = d.properties.find((p) => p.id === unit?.propertyId);
  return { unit, prop, place: prop ? `${unit ? `Unit ${unit.label} · ` : ''}${prop.address}${prop.city ? `, ${prop.city}` : ''}` : 'the rental' };
}

/** A new private link for co-applicant `i` (the token is shown only in their email, or to the landlord to copy). */
export async function coLink(q: Q, cfg: Config, accountId: string, a: Applicant, i: number) {
  const p = a.people?.[i];
  if (!p || i < 1) throw new Error('No such person on this application.');
  const token = newToken();
  const expires = new Date(Date.now() + LINK_DAYS * 86400_000);
  await q.query('insert into share_links (token_hash, account_id, kind, notice_id, person, email, expires_at) values ($1, $2, $3, $4, $5, $6, $7)',
    [sha256(token), accountId, 'coapplicant', a.id, `${i}:${p.name}`.slice(0, 200), p.email || null, expires]);
  return { url: `${cfg.appUrl.replace(/\/$/, '')}/co/${token}`, expires };
}

/** The email asking a co-applicant for their documents. */
export async function askCoApplicant(q: Q, cfg: Config, accountId: string, d: AppState, a: Applicant, i: number, reminder = false) {
  const p = a.people![i];
  if (!p.email) return null;
  const { url, expires } = await coLink(q, cfg, accountId, a, i);
  const landlord = d.profile.name || 'The landlord';
  const main = a.people![0]?.name ?? a.names[0];
  const { place } = rentalOf(d, a);
  const by = expires.toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric' });
  await queueMail(q, {
    accountId, kind: 'coapplicant', to: p.email, toName: p.name, ...(d.profile.email ? { replyTo: d.profile.email } : {}),
    subject: `${reminder ? 'Reminder: ' : ''}Send your documents for ${place}`,
    text: [`Hi ${p.name.split(' ')[0]},`, '',
      `${main} applied to rent ${place} from ${landlord}, and listed you as someone on the lease.`, '',
      `To finish the application, please send your own documents here (your private link, about 5 minutes):`, url, '',
      'You will need:',
      '- Two different pieces of government photo ID',
      '- Your credit score and the report or a screenshot of it (a soft check: it does not affect your score)',
      '- Pay stubs for at least the last 3 months (self-employed: your last Notice of Assessment or 3 months of bank statements)', '',
      `The link works until ${by}. Your documents go only to ${landlord}.`, '',
      `—\nSent for ${landlord} by Keyholder. Reply to this email to reach the landlord.`].join('\n'),
    dedupeKey: `coapplicant:${a.id}:${i}:${Date.now()}`,
  });
  return url;
}

export function registerCoApply(app: FastifyInstance, { db, cfg, fail, ownerAccount, UploadFile, fileBytes }: Deps) {
  type Link = { account_id: string; notice_id: string; person: string; email: string | null; expires_at: Date };
  const linkOf = async (token: string) => {
    if (!/^[A-Za-z0-9_-]{30,80}$/.test(token)) fail(404, 'This link is not right. Ask the person who applied, or the landlord, for a new one.');
    const l = await db.one<Link>(`select account_id, notice_id, person, email, expires_at from share_links where token_hash = $1 and kind = 'coapplicant'`, [sha256(token)]);
    if (!l) fail(404, 'This link is not right. Ask the person who applied, or the landlord, for a new one.');
    if (new Date(l!.expires_at) < new Date()) fail(410, 'This link has expired. Ask the landlord to send you a new one.');
    const s = await readState(db, l!.account_id);
    const d = s.data;
    const a = d?.applicants.find((x) => x.id === l!.notice_id);
    if (!d || !a) fail(404, 'This application was closed by the landlord.');
    const i = Number(l!.person.split(':')[0]);
    if (!a!.people?.[i] || i < 1) fail(404, 'This link is not for anyone on this application. Ask the landlord for a new one.');
    return { l: l!, s, d: d!, a: a!, i };
  };
  const Token = z.object({ token: z.string().max(100) });

  app.get('/api/co/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { token } = Token.parse(req.params);
    const { d, a, i } = await linkOf(token);
    await db.query('update share_links set last_opened_at = now() where token_hash = $1', [sha256(token)]);
    const p = a.people![i];
    const { place } = rentalOf(d, a);
    const listing = d.listings.find((x) => x.unitId === a.unitId);
    return {
      landlord: (d.profile.name || '').split(' ')[0] || 'The landlord', place, rent: listing ? `${fmtMoney(listing.askingRent)} a month` : '',
      main: a.people![0]?.name ?? a.names[0], person: { name: p.name, employer: p.employer, jobTitle: p.jobTitle ?? '', monthlyIncome: p.monthlyIncome },
      done: !!p.docs, at: p.docs?.at ?? '',
    };
  });

  const Docs = z.object({
    employer: z.string().trim().max(120), jobTitle: z.string().trim().max(80).optional(), monthlyIncome: z.number().int().min(0).max(100_000_00),
    ids: z.array(z.object({ type: z.enum(ID_TYPES), file: UploadFile })).length(2).refine((x) => x[0].type !== x[1].type || x[0].type === 'Other government ID', 'Add two different kinds of ID.'),
    credit: z.object({ score: z.number().int().min(300).max(900), source: z.enum(CREDIT_SOURCES), report: UploadFile }),
    payStubs: z.array(UploadFile).min(1, 'Add your pay stubs (at least the last 3 months).').max(MAX_STUBS),
    consentReferences: z.literal(true), creditConsent: z.literal(true),
  });
  app.post('/api/co/:token', { bodyLimit: 64 * 1024 * 1024, config: { rateLimit: { max: 6, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const { token } = Token.parse(req.params);
    const b = Docs.parse(req.body);
    const report = b.credit.report ? [b.credit.report] : [];
    const files = [...b.ids.map((x) => x.file), ...report, ...b.payStubs];
    const bytes = files.map(fileBytes);
    if (bytes.reduce((n, x) => n + x.length, 0) > 45 * 1024 * 1024) fail(413, 'These files are too big together. Use photos instead of large PDFs.');
    const { l, s, d, a, i } = await linkOf(token);
    if (a.people![i].docs) fail(409, 'You have sent your documents already. Thank you!');
    const ids = files.map(() => randomUUID());
    const name = a.people![i].name;
    const label = (x: string) => `${name}: ${x}`.slice(0, 160);
    const kinds = [`co${i}-id1`, `co${i}-id2`, ...report.map(() => `co${i}-credit`), ...b.payStubs.map((_, k) => `co${i}-paystub${k + 1}`)];
    const labels = [label(b.ids[0].type), label(b.ids[1].type), ...report.map(() => label('Credit report')), ...b.payStubs.map((_, k) => label(`Pay stub ${k + 1}`))];
    const stub0 = 2 + report.length;
    for (const [k, id] of ids.entries()) {
      await db.query('insert into application_files (id, account_id, applicant_id, kind, label, mime, data) values ($1, $2, $3, $4, $5, $6, $7)', [id, l.account_id, a.id, kinds[k], labels[k], files[k].mime, bytes[k]]);
    }
    const at = new Date().toISOString();
    const next = structuredClone(d);
    const na = next.applicants.find((x) => x.id === a.id)!;
    const np = na.people![i];
    Object.assign(np, {
      employer: b.employer || np.employer, jobTitle: b.jobTitle || np.jobTitle, monthlyIncome: b.monthlyIncome,
      docs: { ids: b.ids.map((x, k) => ({ type: x.type, fileId: ids[k] })), creditScore: b.credit.score, creditSource: b.credit.source, ...(report.length ? { creditReportFileId: ids[2] } : {}),
        payStubs: b.payStubs.map((x, k) => ({ fileId: ids[stub0 + k], name: x.name.slice(0, 120) })), at },
    });
    na.monthlyIncome = na.people!.reduce((n, p) => n + (p.monthlyIncome || 0), 0);
    na.employer = na.people!.map((p) => p.employer).filter(Boolean).join('; ');
    const waiting = na.people!.slice(1).filter((p) => !p.docs).map((p) => p.name);
    next.audit.unshift({ id: randomUUID(), at, action: `${name} sent their documents`, detail: waiting.length ? `Still waiting for ${waiting.join(', ')}` : 'Everyone on the application has sent theirs' });
    await writeState(db, l.account_id, s.revision, next, 'Co-applicant');
    if (d.profile.email) {
      const { place, prop } = rentalOf(d, a);
      const main = na.people![0]?.name ?? na.names[0];
      await queueMail(db, {
        accountId: l.account_id, kind: 'coapplicant-done', to: d.profile.email, dedupeKey: `coapplicant-done:${a.id}:${i}`,
        subject: waiting.length ? `${name} sent their documents` : `Everyone on ${main}'s application has sent their documents`,
        text: [`${name} sent their ID, credit score (${b.credit.score}, ${b.credit.source}) and ${b.payStubs.length} pay stub${b.payStubs.length > 1 ? 's' : ''} for ${place}.`,
          waiting.length ? `Still waiting for: ${waiting.join(', ')}.` : `Everyone on ${main}'s application has now sent their documents.`, '',
          `Review them in Keyholder: ${cfg.appUrl}/#/rent/property/${prop?.id ?? ''}/find`].join('\n'),
      }).catch(() => null);
    }
    return reply.code(201).send({ ok: true });
  });

  // The landlord: email a co-applicant a new link (a reminder), or get one to send another way.
  app.post('/api/applicants/:id/ask', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const { accountId } = await ownerAccount(req);
    const { id } = z.object({ id: z.string().max(80) }).parse(req.params);
    const b = z.object({ person: z.number().int().min(1).max(5), send: z.boolean() }).parse(req.body);
    const s = await readState(db, accountId);
    const d = s.data; const a = d?.applicants.find((x) => x.id === id);
    if (!d || !a) fail(404, 'That application is not saved yet. Try again in a moment.');
    const p = a!.people?.[b.person];
    if (!p) fail(404, 'That person is not on this application.');
    if (b.send) {
      if (!p!.email) fail(400, `${p!.name} has no email on the application. Copy the link and send it another way.`);
      await askCoApplicant(db, cfg, accountId, d!, a!, b.person, true);
      return { sent: p!.email, at: new Date().toISOString() };
    }
    const { url } = await coLink(db, cfg, accountId, a!, b.person);
    return { url, at: new Date().toISOString() };
  });
}
