import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';

// A move-in or move-out inspection report as a PDF, in Keyholder's document style (like receipts and
// applications): emailed to the tenants and the landlord, and opened from the app. Photos of anything Fair or
// Damaged follow the table, each with its room and note.

export interface InspectionPdfData {
  moveType: 'Move-in' | 'Move-out';
  date: string; // YYYY-MM-DD
  landlord: string;
  tenants: string;
  rental: string;
  present: string[];
  rooms: { name: string; condition: string; note?: string; photos: number }[];
  disputeBy: string;
  disputes?: { room: string; text: string; by: string; at: string }[];
}
export interface InspectionPhoto { room: string; note?: string; mime: string; data: Uint8Array }

const INK = rgb(0.07, 0.09, 0.15), SOFT = rgb(0.4, 0.44, 0.52), RULE = rgb(0.85, 0.87, 0.91), BRAND = rgb(0.31, 0.27, 0.9);
const TONE: Record<string, ReturnType<typeof rgb>> = { Good: rgb(0.13, 0.55, 0.33), Fair: rgb(0.7, 0.45, 0.05), Damaged: rgb(0.75, 0.15, 0.15) };
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });
const plain = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/·/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

export async function inspectionPdf(d: InspectionPdfData, photos: InspectionPhoto[] = []): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${d.moveType} inspection: ${d.rental}`); doc.setCreator('Keyholder');
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const L = 56, R = 556, W = R - L;
  let page: PDFPage = doc.addPage([612, 792]);
  let y = 0;
  const text = (s: string, x: number, yy: number, f: PDFFont, size: number, color = INK) => page.drawText(plain(s), { x, y: yy, font: f, size, color });
  const wrap = (s: string, f: PDFFont, size: number, width: number) => {
    const out: string[] = []; let line = '';
    for (const w of plain(s).split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (f.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line);
    return out.length ? out : [''];
  };
  const header = (title: string, sub: string) => {
    page.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: BRAND });
    text(title, L, 748, bold, 22, rgb(1, 1, 1));
    text(sub, L, 730, reg, 10, rgb(0.9, 0.9, 1));
    const r = day(d.date);
    text(r, R - reg.widthOfTextAtSize(plain(r), 10), 748, reg, 10, rgb(0.9, 0.9, 1));
    y = 680;
  };
  const room = (h: number) => { if (y - h < 60) { page = doc.addPage([612, 792]); y = 740; } };
  const heading = (s: string) => { room(40); y -= 8; text(s.toUpperCase(), L, y, bold, 9, SOFT); y -= 8; page.drawLine({ start: { x: L, y }, end: { x: R, y }, thickness: 1, color: INK }); y -= 16; };
  const row = (k: string, v: string) => {
    const lines = wrap(v || '-', reg, 10.5, W * 0.62);
    room(lines.length * 14 + 8);
    text(k, L, y, reg, 10.5, SOFT);
    lines.forEach((ln, i) => text(ln, L + W * 0.36, y - i * 14, reg, 10.5));
    y -= lines.length * 14 + 6;
    page.drawLine({ start: { x: L, y: y + 2 }, end: { x: R, y: y + 2 }, thickness: 0.5, color: RULE });
    y -= 8;
  };

  header(`${d.moveType.toUpperCase()} INSPECTION`, `${d.landlord} and ${d.tenants}, through Keyholder`);
  text('RENTAL', L, y, bold, 9, SOFT); y -= 18;
  wrap(d.rental, bold, 13, W).forEach((ln, i) => text(ln, L, y - i * 16, bold, 13));
  y -= 36;

  heading('The inspection');
  row('Date', day(d.date));
  row('Landlord', d.landlord);
  row('Tenants', d.tenants);
  row('Present', d.present.join(', ') || '-');

  heading('Condition, room by room');
  for (const r of d.rooms) {
    const note = [r.note, r.photos ? `${r.photos} photo${r.photos > 1 ? 's' : ''} below` : ''].filter(Boolean).join(' · ');
    const lines = note ? wrap(note, reg, 9.5, W * 0.5) : [];
    room(18 + lines.length * 12);
    text(r.name, L, y, reg, 10.5);
    text(r.condition, L + W * 0.36, y, bold, 10.5, TONE[r.condition] ?? INK);
    lines.forEach((ln, i) => text(ln, L + W * 0.5, y - i * 12, reg, 9.5, SOFT));
    y -= Math.max(14, lines.length * 12) + 6;
    page.drawLine({ start: { x: L, y: y + 2 }, end: { x: R, y: y + 2 }, thickness: 0.5, color: RULE });
    y -= 8;
  }

  heading('If you disagree');
  for (const ln of wrap(`Tenants can tell the landlord what they disagree with, room by room, until ${day(d.disputeBy)}, using the link in the email that came with this report. What they send is added to the report.`, reg, 10, W)) { room(14); text(ln, L, y, reg, 10); y -= 14; }
  y -= 6;
  if (d.disputes?.length) {
    heading('What the tenants disagreed with');
    for (const x of d.disputes) row(`${x.room} (${x.by}, ${day(x.at)})`, x.text);
  }
  room(30); y -= 6;
  for (const ln of wrap('Made with Keyholder - keyholder.cloud. Keep this report with the lease: it is the record of the unit\'s condition.', reg, 8.5, W)) { text(ln, L, y, reg, 8.5, SOFT); y -= 11; }

  // Photos: two to a page, each with its room and note.
  for (let i = 0; i < photos.length; i += 2) {
    page = doc.addPage([612, 792]);
    header('PHOTOS', `${d.moveType} inspection - ${d.rental}`);
    for (const [k, p] of photos.slice(i, i + 2).entries()) {
      const top = k === 0 ? 690 : 380;
      let img;
      try { img = p.mime === 'image/png' ? await doc.embedPng(p.data) : await doc.embedJpg(p.data); } catch { continue; }
      const maxW = W, maxH = 260;
      const s = Math.min(maxW / img.width, maxH / img.height, 1);
      page.drawImage(img, { x: L + (maxW - img.width * s) / 2, y: top - img.height * s, width: img.width * s, height: img.height * s });
      const cap = wrap([p.room, p.note].filter(Boolean).join(': '), reg, 10, W)[0];
      text(cap, L, top - img.height * s - 16, reg, 10, SOFT);
    }
  }
  return doc.save();
}
