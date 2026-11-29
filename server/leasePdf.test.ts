import { describe, expect, it } from 'vitest';
import { deflateSync, crc32 } from 'node:zlib';
import { PDFDocument } from '@cantoo/pdf-lib';
import { seedState, defaultProfile } from '../src/data/seed';
import { ltbValues, SIGN_BOXES } from '../src/lib/ltbForms';
import { leasePdf, type Signer } from './leasePdf';

/** A small real PNG (a dark stroke), as a drawn signature would be. */
function png(w = 40, h = 12) {
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const rows = Buffer.alloc((w + 1) * h, 255); for (let y = 0; y < h; y++) { rows[y * (w + 1)] = 0; if (y === 6) for (let x = 2; x < w - 2; x++) rows[y * (w + 1) + 1 + x] = 0; }
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
}
const state = () => { const s = seedState({ ...defaultProfile(), name: 'Alex Morgan', email: 'alex@morgan.ca', mailingAddress: '1 Main St, Victoria, BC V8W 1A1' }); return s; };
const signers = (sign: boolean): Signer[] => [
  { role: 'Landlord', index: 0, name: 'Alex Morgan', email: 'alex@morgan.ca', signed: sign ? { how: 'draw', at: '2026-12-01T15:00:00Z', image: { mime: 'image/png', data: png() } } : undefined },
  { role: 'Tenant', index: 0, name: 'Jordan Patel', email: 'jpatel@tenants.ca', signed: sign ? { how: 'type', at: '2026-12-02T15:00:00Z', image: { mime: 'image/png', data: png() }, ip: '203.0.113.9' } : undefined },
  { role: 'Tenant', index: 1, name: 'Priya Patel', email: 'priya@tenants.ca' },
];

describe('leases as PDFs', () => {
  it("BC's RTB-1: every field Keyholder fills is on the form; signatures go on page 6 and a signing record is added", async () => {
    const s = state();
    const lease = s.leases.find((l) => l.tenantId === 't-patel')!;
    const prop = s.properties.find((p) => p.id === s.units.find((u) => u.id === lease.unitId)!.propertyId)!;
    prop.province = 'BC'; prop.city = 'Victoria'; prop.postalCode = 'V8W 2B2';
    const values = ltbValues({ formId: 'bc-1', state: s, lease, details: { termType: 'fixed', termEnd: '2027-07-31', electricity: 'tenant', heat: 'landlord', water: 'landlord', laundry: 'free', parkingDesc: '1 spot' }, servedOn: '2026-12-01', today: '2026-12-01' });
    expect(values['Province1']).toBe('BC');
    expect(values['C and is for a fixed term ending on']).toBe(true);
    expect(values['Electricity']).toBeUndefined();
    expect(values['Heat']).toBe(true);
    const unsigned = await PDFDocument.load(await leasePdf('bc-1', values, signers(false)));
    expect(unsigned.getPageCount()).toBe(6);
    const signed = await PDFDocument.load(await leasePdf('bc-1', values, signers(true)));
    expect(signed.getPageCount()).toBe(7);
    expect(signed.getForm().getTextField(SIGN_BOXES['bc-1'].tenants[0].date).getText()).toBe('02/12/2026');
  });

  it("Ontario's 2229E: signatures in section 17 with dates; a signing record page", async () => {
    const s = state();
    const lease = s.leases.find((l) => l.tenantId === 't-patel')!;
    const values = ltbValues({ formId: 'on-lease', state: s, lease, details: { termType: 'monthly', mailing: '1 Main St, Ottawa, ON K1A 0A1' }, servedOn: '2026-12-01', today: '2026-12-01' });
    const doc = await PDFDocument.load(await leasePdf('on-lease', values, signers(true)));
    expect(doc.getPageCount()).toBe(15);
    expect(doc.getForm().getTextField(SIGN_BOXES['on-lease'].landlord[0].date).getText()).toBe('2026/12/01');
  });

  it("Keyholder's lease (other provinces): the terms, a signature section and the record", async () => {
    const s = state();
    const lease = s.leases.find((l) => l.tenantId === 't-patel')!;
    const prop = s.properties.find((p) => p.id === s.units.find((u) => u.id === lease.unitId)!.propertyId)!;
    prop.province = 'AB';
    const values = ltbValues({ formId: 'gen-lease', state: s, lease, details: { termType: 'monthly', extra: 'No barbecues on the balcony.' }, servedOn: '2026-12-01', today: '2026-12-01' });
    expect(values.province).toBe('Alberta');
    expect(values.extra).toBe('No barbecues on the balcony.');
    const doc = await PDFDocument.load(await leasePdf('gen-lease', values, signers(true)));
    expect(doc.getTitle()).toMatch(/^Residential lease: /);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(2);
  });
});
