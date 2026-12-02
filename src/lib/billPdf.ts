import { PDFDocument, rgb, StandardFonts, type PDFFont } from '@cantoo/pdf-lib';

// A bill as a one-page PDF (letter size), in the receipts' style: sent with an outstanding balance notice so the
// tenant knows exactly what to pay (rent not paid in full, a share of a utility bill, an NSF charge…), by when and how.

export interface BillPdfData {
  number: string;
  issued: string; // YYYY-MM-DD
  landlord: { name: string; email?: string; phone?: string };
  tenant: string;
  rental: string;
  lines: { label: string; amount: string }[];
  total: string;
  payBy: string; // YYYY-MM-DD
  /** What the bill covers: "October 1, 2026 to November 30, 2026". */
  period?: { from: string; to: string };
  howToPay: string;
}

const INK = rgb(0.07, 0.09, 0.15), SOFT = rgb(0.4, 0.44, 0.52), RULE = rgb(0.85, 0.87, 0.91), BRAND = rgb(0.31, 0.27, 0.9), DUE = rgb(0.75, 0.2, 0.13);
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' });

export async function billPdf(d: BillPdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Bill ${d.number}`); doc.setAuthor(d.landlord.name); doc.setCreator('Keyholder');
  const page = doc.addPage([612, 792]);
  const reg = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const L = 56, R = 556;
  const text = (s: string, x: number, y: number, f: PDFFont, size: number, color = INK) => page.drawText(s, { x, y, font: f, size, color });
  const right = (s: string, y: number, f: PDFFont, size: number, color = INK, end = R) => text(s, end - f.widthOfTextAtSize(s, size), y, f, size, color);
  const wrap = (s: string, f: PDFFont, size: number, max: number): string[] => {
    const out: string[] = []; let cur = '';
    for (const w of s.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) <= max) { cur = next; continue; }
      if (cur) out.push(cur);
      let word = w; while (f.widthOfTextAtSize(word, size) > max) { let k = word.length - 1; while (k > 1 && f.widthOfTextAtSize(word.slice(0, k), size) > max) k--; out.push(word.slice(0, k)); word = word.slice(k); }
      cur = word;
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  };

  // Header band
  page.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: BRAND });
  text('BILL', L, 748, bold, 22, rgb(1, 1, 1));
  text('Payment request for your rental', L, 730, reg, 10, rgb(0.9, 0.9, 1));
  right(`No. ${d.number}`, 748, bold, 16, rgb(1, 1, 1));
  right(`Issued ${day(d.issued)}`, 730, reg, 10, rgb(0.9, 0.9, 1));

  // From / To
  let y = 676;
  text('FROM (LANDLORD)', L, y, bold, 9, SOFT); text('TO (TENANT)', 316, y, bold, 9, SOFT);
  y -= 18; const top = y;
  const lw = wrap(d.landlord.name, bold, 13, 240); lw.forEach((l, i) => text(l, L, top - i * 16, bold, 13));
  let ly = top - (lw.length - 1) * 16;
  ly -= 16; if (d.landlord.email) text(d.landlord.email, L, ly, reg, 10, SOFT);
  ly -= 14; if (d.landlord.phone) text(d.landlord.phone, L, ly, reg, 10, SOFT);
  const tw = wrap(d.tenant, bold, 13, R - 316); tw.forEach((l, i) => text(l, 316, top - i * 16, bold, 13));
  y = Math.min(ly, top - (tw.length - 1) * 16) - 30;
  text('RENTAL', L, y, bold, 9, SOFT); y -= 18;
  const rw = wrap(d.rental, reg, 12, R - L); rw.forEach((l, i) => text(l, L, y - i * 15, reg, 12)); y -= (rw.length - 1) * 15;
  if (d.period) { y -= 30; text('BILLING PERIOD', L, y, bold, 9, SOFT); y -= 18; text(`${day(d.period.from)} to ${day(d.period.to)}`, L, y, reg, 12); }

  // Amount due box
  y -= 40;
  page.drawRectangle({ x: L, y: y - 64, width: R - L, height: 80, color: rgb(1, 0.97, 0.96), borderColor: RULE, borderWidth: 1 });
  text('AMOUNT DUE', L + 20, y - 4, bold, 9, SOFT);
  text(d.total, L + 20, y - 40, bold, 30, DUE);
  right(`Please pay by ${day(d.payBy)}`, y - 18, bold, 13, INK, R - 20);
  right('See how to pay below', y - 38, reg, 10, SOFT, R - 20);

  // What is owed
  y -= 104;
  text('WHAT IS OWED', L, y + 22, bold, 9, SOFT);
  for (const ln of d.lines) {
    page.drawLine({ start: { x: L, y: y + 14 }, end: { x: R, y: y + 14 }, thickness: 0.6, color: RULE });
    const lab = wrap(ln.label, reg, 11, R - L - 130);
    lab.forEach((l, i) => text(l, L, y - i * 14, reg, 11));
    right(ln.amount, y, reg, 11);
    y -= 26 + (lab.length - 1) * 14;
  }
  page.drawLine({ start: { x: L, y: y + 14 }, end: { x: R, y: y + 14 }, thickness: 1, color: INK });
  text('Total due', L, y, bold, 12); right(d.total, y, bold, 12);

  // How to pay
  y -= 44;
  text('HOW TO PAY', L, y, bold, 9, SOFT); y -= 18;
  const hw = wrap(d.howToPay, reg, 11, R - L); hw.forEach((l, i) => text(l, L, y - i * 15, reg, 11)); y -= (hw.length - 1) * 15;
  y -= 22;
  text(`Please include bill No. ${d.number} in the message with your payment. If you have already paid, thank you: please ignore this bill.`, L, y, reg, 9, SOFT);

  // Footer
  text('A receipt is sent to you when the payment is received.', L, 64, reg, 8.5, SOFT);
  text(`Issued for ${d.landlord.name} by Keyholder · keyholder.cloud`, L, 50, reg, 8.5, SOFT);
  return doc.save();
}
