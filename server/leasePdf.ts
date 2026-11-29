import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from '@cantoo/pdf-lib';
import { OFFICIAL, SIGN_BOXES, type PdfValue } from '../src/lib/ltbForms';
import { fillOfficial } from './officialForms';

// Leases as PDFs: a province's own form (Ontario 2229E, BC RTB-1) filled in, or Keyholder's lease for the other
// provinces; with each signature placed in its box and, once anyone has signed, a last page that records who signed,
// how and when. The form's own pages are never changed apart from their fields and the signatures.

export interface Signer {
  role: 'Landlord' | 'Tenant';
  /** Order within the role (the form's signature boxes: landlord 1, tenant 1, tenant 2…). */
  index: number;
  name: string;
  email?: string;
  signed?: { how: 'type' | 'draw' | 'upload'; at: string; image?: { mime: string; data: Uint8Array }; ip?: string };
}

const INK = rgb(0.07, 0.09, 0.15), SOFT = rgb(0.4, 0.44, 0.52), RULE = rgb(0.85, 0.87, 0.91), BRAND = rgb(0.31, 0.27, 0.9);
const plain = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/·/g, '-').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
const longDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
const stamp = (iso: string) => `${new Date(iso).toLocaleString('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (Eastern)`;
const HOW = { type: 'Typed their name', draw: 'Drew their signature', upload: 'Uploaded a picture of their signature' } as const;

async function embed(doc: PDFDocument, img: { mime: string; data: Uint8Array }): Promise<PDFImage | null> {
  try { return img.mime === 'image/png' ? await doc.embedPng(img.data) : await doc.embedJpg(img.data); } catch { return null; }
}
/** Draws a signature picture inside a box, keeping its shape, on the box's left. */
function drawIn(page: PDFPage, img: PDFImage, r: { x: number; y: number; width: number; height: number }) {
  const s = Math.min((r.width - 4) / img.width, (r.height - 2) / img.height);
  page.drawImage(img, { x: r.x + 2, y: r.y + (r.height - img.height * s) / 2, width: img.width * s, height: img.height * s });
}

/** The lease as a PDF: filled in, with signatures so far, and the signing record once anyone has signed. */
export async function leasePdf(formId: string, values: Record<string, PdfValue>, signers: Signer[] = []): Promise<Uint8Array> {
  if (formId === 'gen-lease') return keyholderLease(values as Record<string, string>, signers);
  const spec = SIGN_BOXES[formId];
  const v: Record<string, PdfValue> = { ...values };
  if (spec) {
    for (const s of signers) {
      const box = (s.role === 'Landlord' ? spec.landlord : spec.tenants)[s.index];
      if (!box) continue;
      if (box.name) v[box.name] = s.name;
      if (s.signed && box.date) v[box.date] = spec.date(s.signed.at.slice(0, 10));
    }
  }
  const filled = await fillOfficial(formId, v);
  if (!spec || !signers.some((s) => s.signed)) return filled;
  const doc = await PDFDocument.load(filled);
  const form = doc.getForm();
  const page = doc.getPage(spec.page);
  for (const s of signers) {
    const box = (s.role === 'Landlord' ? spec.landlord : spec.tenants)[s.index];
    if (!box || !s.signed?.image) continue;
    const f = form.getFieldMaybe(box.sig); const w = f?.acroField.getWidgets()[0];
    const img = await embed(doc, s.signed.image);
    if (w && img) drawIn(page, img, w.getRectangle());
  }
  await signingRecord(doc, OFFICIAL[formId]?.version ?? formId, signers);
  return doc.save({ useObjectStreams: false });
}

/** The last page: who signed, how and when (an electronic signature's record). */
async function signingRecord(doc: PDFDocument, what: string, signers: Signer[]) {
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([612, 792]);
  const L = 56, R = 556;
  page.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: BRAND });
  page.drawText('SIGNING RECORD', { x: L, y: 748, font: bold, size: 22, color: rgb(1, 1, 1) });
  page.drawText(plain(`${what} - signed through Keyholder`), { x: L, y: 730, font: reg, size: 10, color: rgb(0.9, 0.9, 1) });
  let y = 680;
  const line = (s: string, f: PDFFont, size: number, color = INK) => { for (const ln of wrap(s, f, size, R - L)) { page.drawText(ln, { x: L, y, font: f, size, color }); y -= size + 4; } };
  line('Each person below read this lease and agreed to sign it electronically. Their signature is placed in the signature section of the lease.', reg, 10, SOFT);
  y -= 10;
  for (const s of signers) {
    page.drawLine({ start: { x: L, y: y + 6 }, end: { x: R, y: y + 6 }, thickness: 0.5, color: RULE });
    y -= 8;
    line(`${s.role}: ${s.name}${s.email ? ` (${s.email})` : ''}`, bold, 11);
    line(s.signed ? `${HOW[s.signed.how]} - ${stamp(s.signed.at)}${s.signed.ip ? ` - from ${s.signed.ip}` : ''}` : 'Not signed yet', reg, 10, s.signed ? INK : SOFT);
    y -= 6;
  }
}

function wrap(s: string, f: PDFFont, size: number, width: number) {
  const out: string[] = [];
  for (const para of plain(s).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (f.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
    }
    out.push(line);
  }
  return out;
}

/** Keyholder's residential lease (provinces without their own standard form here), in Keyholder's document style. */
async function keyholderLease(v: Record<string, string>, signers: Signer[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Residential lease: ${v.rental ?? ''}`); doc.setCreator('Keyholder');
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const L = 56, R = 556, W = R - L;
  let page = doc.addPage([612, 792]);
  let y = 0;
  const header = () => {
    page.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: BRAND });
    page.drawText('RESIDENTIAL LEASE', { x: L, y: 748, font: bold, size: 22, color: rgb(1, 1, 1) });
    page.drawText(plain(`${v.province ?? ''} - prepared with Keyholder`), { x: L, y: 730, font: reg, size: 10, color: rgb(0.9, 0.9, 1) });
    y = 680;
  };
  const room = (h: number) => { if (y - h < 60) { page = doc.addPage([612, 792]); y = 740; } };
  const heading = (s: string) => { room(44); y -= 8; page.drawText(plain(s.toUpperCase()), { x: L, y, font: bold, size: 9, color: SOFT }); y -= 8; page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 1, color: INK }); y -= 16; };
  const row = (k: string, val: string) => {
    const lines = wrap(val || '-', reg, 10.5, W * 0.6);
    room(lines.length * 14 + 8);
    page.drawText(plain(k), { x: L, y, font: reg, size: 10.5, color: SOFT });
    lines.forEach((ln, i) => page.drawText(ln, { x: L + W * 0.38, y: y - i * 14, font: reg, size: 10.5, color: INK }));
    y -= lines.length * 14 + 6;
    page.drawLine({ start: { x: L, y: y + 2 }, end: { x: R, y: y + 2 }, thickness: 0.5, color: RULE });
    y -= 8;
  };
  const para = (s: string) => { for (const ln of wrap(s, reg, 10, W)) { room(14); page.drawText(ln, { x: L, y, font: reg, size: 10, color: INK }); y -= 14; } y -= 4; };

  header();
  heading('1. The parties');
  row('Landlord', v.landlord);
  row("Landlord's address for notices", v.landlordAddress);
  row("Landlord's contact", v.landlordContact);
  row('Tenants', (v.tenants ?? '').split('\n').join(', '));
  heading('2. The rental unit');
  row('Address', v.rental);
  if (v.parking) row('Parking', v.parking);
  heading('3. The term');
  row('Starts', v.start ? longDay(v.start) : '-');
  row('Term', v.termType === 'fixed' ? `A fixed term ending ${v.termEnd ? longDay(v.termEnd) : '-'}; then month to month unless ended under the law` : 'Month to month, until ended under the law');
  heading('4. Rent');
  row('Rent', `${v.rent} a month, due on day ${v.dueDay} of each month`);
  row('Paid by', v.paymentMethod);
  if (v.firstMonth) row('First month', v.firstMonth);
  row(v.depositLabel || 'Deposit', v.deposit || 'None');
  if (v.keyDeposit) row('Key deposit', v.keyDeposit);
  heading('5. Utilities and services');
  row('Included in the rent', v.included || 'None');
  row('The tenant pays', v.tenantPays || 'Nothing else');
  heading('6. Rules');
  row('Smoking', v.smoking);
  row("Tenant's insurance", v.insurance);
  row('Notices by email', v.emailNotices);
  if (v.extra) { heading('7. Additional terms'); para(v.extra); }
  heading('The law');
  para(`This lease is made under ${v.law || "the province's residential tenancy law"}. Nothing in it takes away a right that law gives the landlord or the tenant; a term that does is void. Rent increases and ending the tenancy follow that law.`);

  heading('Signatures');
  for (const s of signers) {
    room(64);
    page.drawText(plain(`${s.role}: ${s.name}`), { x: L, y, font: bold, size: 10.5, color: INK });
    const box = { x: L, y: y - 46, width: 260, height: 38 };
    page.drawLine({ start: { x: box.x, y: box.y }, end: { x: box.x + box.width, y: box.y }, thickness: 0.8, color: INK });
    page.drawText('Signature', { x: box.x, y: box.y - 11, font: reg, size: 8, color: SOFT });
    page.drawLine({ start: { x: L + 300, y: box.y }, end: { x: R, y: box.y }, thickness: 0.8, color: INK });
    page.drawText('Date', { x: L + 300, y: box.y - 11, font: reg, size: 8, color: SOFT });
    if (s.signed) {
      const img = s.signed.image ? await embed(doc, s.signed.image) : null;
      if (img) drawIn(page, img, box);
      page.drawText(longDay(s.signed.at), { x: L + 302, y: box.y + 6, font: reg, size: 10.5, color: INK });
    }
    y = box.y - 30;
  }
  if (signers.some((s) => s.signed)) await signingRecord(doc, 'Residential lease', signers);
  return doc.save();
}
