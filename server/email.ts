import { randomUUID } from 'node:crypto';
import type { Config } from './config';
import type { Db, Q } from './db';
import type { Keys } from './keys';
import type { PdfValue } from '../src/lib/ltbForms';
import { fillOfficial } from './officialForms';
import { receiptPdf, type ReceiptPdfData } from './receiptPdf';
import { billPdf, type BillPdfData } from '../src/lib/billPdf';
import { applicationPdf, type ApplicationPdfData } from './applicationPdf';
import { inspectionPdf, type InspectionPdfData, type InspectionPhoto } from './inspectionPdf';
import { leasePdf, type Signer } from './leasePdf';
import { hasLeasePdf } from '../src/lib/ltbForms';
import { emailHtml } from './emailHtml';

// Email goes through an outbox table: whatever creates an email only writes a row (inside its own
// transaction), and the sender delivers queued rows in the background with retries. With
// EMAIL_PROVIDER=log nothing leaves the server; the email is kept and shown in the support dashboard.

/** An official form attached to an email: made from these values when the email is sent. */
export interface FormAttachment { formId: string; values: Record<string, PdfValue>; filename: string }
/** A rent receipt PDF, made when the email is sent (server/receiptPdf.ts). */
/** `extraFileId`: a copy of the bill the payment was for, added after the receipt (its own pages). */
export interface ReceiptAttachment { kind: 'receipt'; receipt: ReceiptPdfData; filename: string; extraFileId?: string }
/** A rental application PDF; `fileIds`: the ID and credit report added at the end (the landlord's copy only). */
export interface ApplicationAttachment { kind: 'application'; data: ApplicationPdfData; fileIds: string[]; filename: string }
/** An inspection report PDF; `photos`: the pictures of anything Fair or Damaged (doc_files), in order. */
export interface InspectionAttachment { kind: 'inspection'; data: InspectionPdfData; photos: { id: string; room: string; note?: string }[]; filename: string }
/** A lease with its signatures so far (pictures from doc_files), made when the email is sent. */
export interface LeaseSigner { role: 'Landlord' | 'Tenant'; index: number; name: string; email?: string; signed?: { how: 'type' | 'draw' | 'upload'; at: string; fileId?: string; ip?: string } }
export interface LeaseAttachment { kind: 'lease'; formId: string; values: Record<string, PdfValue>; signers: LeaseSigner[]; filename: string }
/** A bill sent with an outstanding balance notice. */
/** `extraFileId`: the original bill (photo, PDF or Excel) sent with it. */
export interface BillAttachment { kind: 'bill'; bill: BillPdfData; filename: string; extraFileId?: string }
type Attachment = FormAttachment | ReceiptAttachment | ApplicationAttachment | InspectionAttachment | LeaseAttachment | BillAttachment;
const isLease = (a: Attachment): a is LeaseAttachment => (a as LeaseAttachment).kind === 'lease';
const isBill = (a: Attachment): a is BillAttachment => (a as BillAttachment).kind === 'bill';
const isInspection = (a: Attachment): a is InspectionAttachment => (a as InspectionAttachment).kind === 'inspection';
const isReceipt = (a: Attachment): a is ReceiptAttachment => (a as ReceiptAttachment).kind === 'receipt';
const isApplication = (a: Attachment): a is ApplicationAttachment => (a as ApplicationAttachment).kind === 'application';

/** A PDF with a kept file added after it: a PDF's pages, or a photo on its own page. A missing file is skipped. */
async function withFile(pdf: Uint8Array, fileId: string, db: Q): Promise<Uint8Array> {
  if (!/^[0-9a-f-]{36}$/.test(fileId)) return pdf;
  const f = await db.one<{ mime: string; data: Buffer }>('select mime, data from doc_files where id = $1', [fileId]);
  if (!f || !/^(application\/pdf|image\/(png|jpeg))$/.test(f.mime)) return pdf;
  const { PDFDocument } = await import('@cantoo/pdf-lib');
  const doc = await PDFDocument.load(pdf);
  try {
    if (f.mime === 'application/pdf') {
      const src = await PDFDocument.load(new Uint8Array(f.data), { ignoreEncryption: true });
      for (const p of await doc.copyPages(src, src.getPageIndices())) doc.addPage(p);
    } else {
      const img = f.mime === 'image/png' ? await doc.embedPng(new Uint8Array(f.data)) : await doc.embedJpg(new Uint8Array(f.data));
      const page = doc.addPage([612, 792]);
      const s = Math.min(532 / img.width, 712 / img.height, 1);
      page.drawImage(img, { x: (612 - img.width * s) / 2, y: (792 - img.height * s) / 2, width: img.width * s, height: img.height * s });
    }
  } catch { return pdf; }
  return doc.save();
}

/** A kept file that cannot be added to the PDF (an Excel file): it goes as its own attachment. */
async function sideFile(a: Attachment | null, db: Q): Promise<{ filename: string; content: string; mime: string } | null> {
  const id = a && (isReceipt(a) || isBill(a)) ? a.extraFileId : undefined;
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const f = await db.one<{ mime: string; label: string; data: Buffer }>('select mime, label, data from doc_files where id = $1', [id]);
  if (!f || /^(application\/pdf|image\/)/.test(f.mime)) return null;
  const ext = f.mime.includes('openxml') ? '.xlsx' : '.xls';
  const name = (f.label || 'Bill').replace(/[\\/:*?"<>|]/g, '').replace(/\.(xlsx?|csv)$/i, '');
  return { filename: `${name}${ext}`, content: Buffer.from(f.data).toString('base64'), mime: f.mime };
}

async function makePdf(a: Attachment, db: Q): Promise<Uint8Array> {
  if (isReceipt(a)) return a.extraFileId ? withFile(await receiptPdf(a.receipt), a.extraFileId, db) : receiptPdf(a.receipt);
  if (isBill(a)) return a.extraFileId ? withFile(await billPdf(a.bill), a.extraFileId, db) : billPdf(a.bill);
  if (isApplication(a)) {
    const files = a.fileIds.length
      ? await db.query<{ id: string; label: string; mime: string; data: Buffer }>('select id, label, mime, data from application_files where id = any($1::uuid[])', [a.fileIds]) : [];
    const ordered = a.fileIds.map((id) => files.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => !!f);
    return applicationPdf(a.data, ordered.map((f) => ({ label: f.label, mime: f.mime, data: new Uint8Array(f.data) })));
  }
  if (isInspection(a)) return inspectionPdf(a.data, await inspectionPhotos(db, a.photos));
  if (isLease(a)) return leasePdf(a.formId, a.values, await signerImages(db, a.signers));
  return hasLeasePdf(a.formId) ? leasePdf(a.formId, a.values) : fillOfficial(a.formId, a.values);
}
/** Each signature's picture, from doc_files (or a picture kept with the record, data:…). */
export async function signerImages(db: Q, list: LeaseSigner[]): Promise<Signer[]> {
  const ids = list.map((s) => s.signed?.fileId).filter((x): x is string => !!x && /^[0-9a-f-]{36}$/.test(x));
  const rows = ids.length ? await db.query<{ id: string; mime: string; data: Buffer }>('select id, mime, data from doc_files where id = any($1::uuid[])', [ids]) : [];
  return list.map((s) => {
    if (!s.signed) return { role: s.role, index: s.index, name: s.name, email: s.email };
    const f = s.signed.fileId;
    const row = f ? rows.find((r) => r.id === f) : undefined;
    const data = row ? { mime: row.mime, data: new Uint8Array(row.data) }
      : f?.startsWith('data:image/') ? { mime: f.slice(5, f.indexOf(';')), data: new Uint8Array(Buffer.from(f.split(',')[1] ?? '', 'base64')) } : undefined;
    return { role: s.role, index: s.index, name: s.name, email: s.email, signed: { how: s.signed.how, at: s.signed.at, ip: s.signed.ip, image: data } };
  });
}
/** The photos of an inspection, from doc_files, in the report's order. */
export async function inspectionPhotos(db: Q, list: { id: string; room: string; note?: string }[]): Promise<InspectionPhoto[]> {
  const ids = list.map((x) => x.id).filter((x) => /^[0-9a-f-]{36}$/.test(x));
  if (!ids.length) return [];
  const rows = await db.query<{ id: string; mime: string; data: Buffer }>('select id, mime, data from doc_files where id = any($1::uuid[])', [ids]);
  return list.flatMap((x) => { const r = rows.find((f) => f.id === x.id); return r ? [{ room: x.room, note: x.note, mime: r.mime, data: new Uint8Array(r.data) }] : []; });
}
/** `cc`: a copy (the landlord, on every email to a tenant). */
/** `also`: more people in the To line (everyone on a shared lease gets the same email, each sees the others). */
export interface Mail { to: string; toName?: string; also?: { email: string; name?: string }[]; replyTo?: string; cc?: string; subject: string; text: string; kind: string; accountId?: string | null; dedupeKey?: string; sendAfter?: Date; attachment?: Attachment }

/** Addresses that must never get real email: sample data and reserved test domains. */
export const undeliverable = (email: string) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /@(example\.(com|org|net)|[^@]*\.(test|invalid|example|localhost))$/i.test(email);

export async function queueMail(q: Q, m: Mail): Promise<string | null> {
  const id = randomUUID();
  const skipped = undeliverable(m.to);
  const seen = new Set([m.to.toLowerCase(), (m.cc ?? '').toLowerCase()]);
  const also = (m.also ?? []).filter((a) => !undeliverable(a.email) && !seen.has(a.email.toLowerCase()) && seen.add(a.email.toLowerCase()));
  const rows = await q.query<{ id: string }>(
    `insert into outbox (id, account_id, kind, to_email, to_name, reply_to, subject, text_body, status, last_error, dedupe_key, send_after, attachment, cc, also_to)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15::jsonb)
     on conflict (dedupe_key) do nothing returning id`,
    [id, m.accountId ?? null, m.kind, m.to, m.toName ?? null, m.replyTo ?? null, m.subject.slice(0, 300), m.text, skipped ? 'skipped' : 'queued',
      skipped ? 'Test or sample address: not sent' : null, m.dedupeKey ?? null, m.sendAfter ?? new Date(), m.attachment ? JSON.stringify(m.attachment) : null,
      m.cc && !undeliverable(m.cc) && m.cc.toLowerCase() !== m.to.toLowerCase() ? m.cc : null, also.length ? JSON.stringify(also) : null],
  );
  return rows[0]?.id ?? null;
}

type Row = { id: string; kind: string; cc: string | null; to_email: string; to_name: string | null; reply_to: string | null; subject: string; text_body: string; attempts: number; attachment: Attachment | null; also_to: { email: string; name?: string }[] | null };

async function deliver(em: Config['email'], m: Row, appUrl: string, db: Q): Promise<{ providerId?: string }> {
  const html = emailHtml({ text: m.text_body, kind: m.kind, subject: m.subject, appUrl, hasPdf: !!m.attachment });
  const addr = (email: string, name?: string | null) => (name ? `${name.replace(/[<>",]/g, '')} <${email}>` : email);
  const tos = [addr(m.to_email, m.to_name), ...(m.also_to ?? []).map((a) => addr(a.email, a.name))];
  // An official form or a rent receipt goes as a PDF attachment, made now from the details kept with the email.
  const pdf = m.attachment && em.provider !== 'log'
    ? Buffer.from(await makePdf(m.attachment, db)).toString('base64') : null;
  const side = pdf ? await sideFile(m.attachment, db) : null;
  if (em.provider === 'resend') {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${em.resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: em.from, to: tos, subject: m.subject, text: m.text_body, html, ...(m.cc ? { cc: [m.cc] } : {}), reply_to: m.reply_to ?? undefined,
        ...(pdf ? { attachments: [{ filename: m.attachment!.filename, content: pdf }, ...(side ? [{ filename: side.filename, content: side.content }] : [])] } : {}) }),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return { providerId: ((await r.json()) as { id?: string }).id };
  }
  if (em.provider === 'postmark') {
    const r = await fetch('https://api.postmarkapp.com/email', {
      method: 'POST', headers: { 'X-Postmark-Server-Token': em.postmarkToken!, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ From: em.from, To: tos.join(', '), Subject: m.subject, TextBody: m.text_body, HtmlBody: html, ...(m.cc ? { Cc: m.cc } : {}), ReplyTo: m.reply_to ?? undefined, MessageStream: 'outbound',
        ...(pdf ? { Attachments: [{ Name: m.attachment!.filename, Content: pdf, ContentType: 'application/pdf' }, ...(side ? [{ Name: side.filename, Content: side.content, ContentType: side.mime }] : [])] } : {}) }),
    });
    if (!r.ok) throw new Error(`Postmark ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return { providerId: ((await r.json()) as { MessageID?: string }).MessageID };
  }
  return {};
}

/** Sends what is due. Safe to run from several processes at once (rows are claimed with SKIP LOCKED). */
export async function sendDue(cfg: Config, db: Db, limit = 20, keys?: Keys): Promise<{ sent: number; failed: number; held?: boolean }> {
  if (keys) await keys.refresh(db);
  const em = keys ? keys.email() : cfg.email;
  // Live site with no email provider yet: keep every email queued (nothing is marked sent), so support replies,
  // receipts and reminders go out once email is switched on (Support → Connections → Email).
  if (cfg.production && em.provider === 'log') return { sent: 0, failed: 0, held: true };
  // Switched on later: emails waiting more than 7 days are not sent late.
  await db.query(`update outbox set status = 'expired', last_error = 'Waited more than 7 days for email to be switched on' where status = 'queued' and created_at < now() - interval '7 days'`);
  const rows = await db.query<Row>(
    `update outbox set status = 'sending', attempts = attempts + 1
     where id in (select id from outbox where status = 'queued' and send_after <= now() order by created_at limit $1 for update skip locked)
     returning id, kind, cc, to_email, to_name, reply_to, subject, text_body, attempts, attachment, also_to`, [limit]);
  let sent = 0, failed = 0;
  for (const m of rows) {
    try {
      const r = await deliver(em, m, cfg.appUrl, db);
      await db.query(`update outbox set status = $2, provider = $3, provider_id = $4, sent_at = now(), last_error = null where id = $1`,
        [m.id, em.provider === 'log' ? 'logged' : 'sent', em.provider, r.providerId ?? null]);
      sent++;
    } catch (e) {
      failed++;
      const msg = (e as Error).message;
      // Try again after 1, 4, 16, 64 minutes; then give up and show it in the support dashboard.
      const giveUp = m.attempts >= 5;
      await db.query(`update outbox set status = $2, last_error = $3, send_after = now() + ($4 || ' minutes')::interval where id = $1`,
        [m.id, giveUp ? 'failed' : 'queued', msg, String(4 ** (m.attempts - 1))]);
      if (giveUp) await recordError(db, 'Email delivery', msg);
    }
  }
  // Rows stuck in "sending" (the process stopped mid-send) go back in the queue after 10 minutes.
  await db.query(`update outbox set status = 'queued' where status = 'sending' and coalesce(sent_at, created_at) < now() - interval '10 minutes' and attempts < 6`);
  return { sent, failed };
}

/** Problems shown under Platform → System health. Repeats of the same problem add to its count. */
export async function recordError(db: Q, area: string, message: string) {
  const msg = message.slice(0, 500);
  const hit = await db.query(`update system_errors set count = count + 1, last_at = now() where area = $1 and message = $2 and resolved_at is null returning id`, [area, msg]);
  if (!hit.length) await db.query(`insert into system_errors (id, area, message) values ($1, $2, $3) on conflict do nothing`, [randomUUID(), area, msg]);
}
