import type { AppState, IncomeKind, Lease, PayMethod, Payment, Person, Property, PropertyType, Province, Tenant, Unit } from '../data/types';
import { PROVINCES } from './jurisdiction';

// Onboarding by spreadsheet: one Excel file (Properties, Units, Tenants and leases, Rent received). Download a blank
// template or your current portfolio; upload one to add or update rentals, tenants and past rent. Rows only ever add
// or update: nothing is deleted. Nothing is sent to tenants.

export type SheetId = 'properties' | 'units' | 'tenants' | 'payments';
export interface Column { key: string; header: string; required?: boolean; hint: string; options?: string[] }
export interface SheetDef { id: SheetId; name: string; about: string; columns: Column[]; example: Record<string, string> }

const YES_NO = ['Yes', 'No'];
const PAY = ['e-Transfer', 'Cheque', 'Cash', 'Direct deposit', 'Other'];
const PAY_ID: Record<string, PayMethod> = { 'e-transfer': 'etransfer', etransfer: 'etransfer', 'interac': 'etransfer', cheque: 'cheque', check: 'cheque', cash: 'cash', 'direct deposit': 'direct-deposit', deposit: 'direct-deposit', other: 'other' };
const PAY_LABEL: Record<PayMethod, string> = { etransfer: 'e-Transfer', cheque: 'Cheque', cash: 'Cash', 'direct-deposit': 'Direct deposit', other: 'Other' };
const TYPES: PropertyType[] = ['house', 'duplex', 'triplex', 'condo', 'townhouse', 'other'];
const TYPE_LABEL = ['House', 'Duplex', 'Triplex', 'Condo', 'Townhouse', 'Other'];
const CHARGE_KIND: Record<string, IncomeKind> = { utilities: 'bill', hydro: 'bill', water: 'bill', gas: 'bill', internet: 'bill', parking: 'parking', laundry: 'laundry', storage: 'storage' };

export const SHEETS: SheetDef[] = [
  { id: 'properties', name: 'Properties', about: 'One row per property.', columns: [
    { key: 'nickname', header: 'Nickname', required: true, hint: 'A short name you will use on every sheet, e.g. Maple triplex' },
    { key: 'address', header: 'Street address', required: true, hint: 'e.g. 48 Maple Ave' },
    { key: 'city', header: 'City', required: true, hint: 'e.g. Hamilton' },
    { key: 'province', header: 'Province', required: true, hint: 'Two letters: ON, BC, AB…', options: PROVINCES.map((p) => p.code) },
    { key: 'postal', header: 'Postal code', hint: 'e.g. L8L 4R2' },
    { key: 'type', header: 'Type', hint: 'House, Duplex, Triplex, Condo, Townhouse or Other', options: TYPE_LABEL },
    { key: 'share', header: 'Share rented out (%)', hint: '100 unless you live there too (e.g. 40 for a basement suite in your home)' },
    { key: 'price', header: 'Purchase price', hint: 'What you paid, e.g. 650000' },
    { key: 'bought', header: 'Purchase date', hint: 'YYYY-MM-DD' },
  ], example: { nickname: 'Maple triplex', address: '48 Maple Ave', city: 'Hamilton', province: 'ON', postal: 'L8L 4R2', type: 'Triplex', share: '100', price: '650000', bought: '2019-06-01' } },
  { id: 'units', name: 'Units', about: 'One row per unit. A unit rented by the room is one row with the number of rooms.', columns: [
    { key: 'property', header: 'Property nickname', required: true, hint: 'The same nickname as on the Properties sheet' },
    { key: 'unit', header: 'Unit', required: true, hint: 'e.g. A, B, Upper, Basement' },
    { key: 'rentedBy', header: 'Rented by', hint: 'Whole unit, or By the room', options: ['Whole unit', 'By the room'] },
    { key: 'rooms', header: 'Rooms for rent', hint: 'Only when rented by the room' },
    { key: 'bedrooms', header: 'Bedrooms', hint: 'e.g. 2' },
    { key: 'rent', header: 'Rent (current or asking)', hint: 'Per month, e.g. 1650' },
  ], example: { property: 'Maple triplex', unit: 'A', rentedBy: 'Whole unit', rooms: '', bedrooms: '2', rent: '1650' } },
  { id: 'tenants', name: 'Tenants and leases', about: 'One row per lease (everyone on a shared lease in one row). For a room, fill in Room.', columns: [
    { key: 'property', header: 'Property nickname', required: true, hint: 'As on the Properties sheet' },
    { key: 'unit', header: 'Unit', required: true, hint: 'As on the Units sheet' },
    { key: 'room', header: 'Room', hint: 'Only for a unit rented by the room, e.g. Room 2' },
    { key: 'names', header: 'Tenant name(s)', required: true, hint: 'Full names; several people: separate with ;' },
    { key: 'emails', header: 'Email(s)', hint: 'In the same order as the names, separated with ;' },
    { key: 'phones', header: 'Phone(s)', hint: 'In the same order as the names, separated with ;' },
    { key: 'rent', header: 'Rent', required: true, hint: 'Per month, without fixed charges below' },
    { key: 'dueDay', header: 'Rent due day', required: true, hint: '1 to 28, e.g. 1' },
    { key: 'start', header: 'Lease start', required: true, hint: 'YYYY-MM-DD' },
    { key: 'end', header: 'Lease end', hint: 'Only if it has ended or has a set end, YYYY-MM-DD' },
    { key: 'method', header: 'Pays by', hint: 'e-Transfer, Cheque, Cash, Direct deposit or Other', options: PAY },
    { key: 'lmr', header: "Last month's rent deposit", hint: 'e.g. 1650' },
    { key: 'utilities', header: 'Utilities', hint: 'What is included, e.g. Tenant pays hydro' },
    { key: 'parking', header: 'Parking', hint: 'Yes or No', options: YES_NO },
    { key: 'pets', header: 'Pets', hint: 'Yes or No', options: YES_NO },
    { key: 'chargeName', header: 'Fixed monthly charge', hint: 'Paid with the rent, e.g. Utilities or Parking' },
    { key: 'chargeAmount', header: 'Fixed charge amount', hint: 'Per month, e.g. 150' },
    { key: 'paidThrough', header: 'Rent paid up to', hint: 'The last month fully paid before Keyholder, YYYY-MM (nothing older will show as owed)' },
    { key: 'emailOk', header: 'Agreed to notices by email', hint: 'Yes or No', options: YES_NO },
  ], example: { property: 'Maple triplex', unit: 'A', room: '', names: 'Maya Chen', emails: 'maya@example.com', phones: '905-555-0100', rent: '1650', dueDay: '1', start: '2024-08-01', end: '', method: 'e-Transfer', lmr: '1650', utilities: 'Tenant pays hydro', parking: 'Yes', pets: 'No', chargeName: '', chargeAmount: '', paidThrough: '2026-10', emailOk: 'Yes' } },
  { id: 'payments', name: 'Rent received', about: 'Optional: rent already received this year, one row per payment (for your taxes and the ledger).', columns: [
    { key: 'property', header: 'Property nickname', required: true, hint: 'As on the Properties sheet' },
    { key: 'unit', header: 'Unit', required: true, hint: 'As on the Units sheet' },
    { key: 'room', header: 'Room', hint: 'Only for a room' },
    { key: 'tenant', header: 'Tenant name', required: true, hint: 'As on the Tenants sheet (one name is enough)' },
    { key: 'period', header: 'Rent for (month)', required: true, hint: 'YYYY-MM' },
    { key: 'date', header: 'Date received', required: true, hint: 'YYYY-MM-DD' },
    { key: 'amount', header: 'Amount', required: true, hint: 'e.g. 1650' },
    { key: 'method', header: 'Paid by', hint: 'e-Transfer, Cheque, Cash, Direct deposit or Other', options: PAY },
  ], example: { property: 'Maple triplex', unit: 'A', room: '', tenant: 'Maya Chen', period: '2026-01', date: '2026-01-01', amount: '1650', method: 'e-Transfer' } },
];

// ---------------------------------------------------------------- Rows from what is in Keyholder (download)

const money = (c?: number) => (c ? (c / 100).toFixed(2).replace(/\.00$/, '') : '');
export function portfolioRows(state: AppState): Record<SheetId, Record<string, string>[]> {
  const props = state.properties.filter((p) => !p.archived);
  const pOf = (unitId: string) => { const u = state.units.find((x) => x.id === unitId); return { u, p: state.properties.find((x) => x.id === u?.propertyId) }; };
  return {
    properties: props.map((p) => ({ nickname: p.nickname, address: p.address, city: p.city, province: p.province, postal: p.postalCode ?? '', type: TYPE_LABEL[TYPES.indexOf(p.type)] ?? 'Other', share: String(p.rentalSharePct), price: money(p.purchasePrice), bought: p.purchaseDate ?? '' })),
    units: state.units.filter((u) => props.some((p) => p.id === u.propertyId)).map((u) => ({ property: props.find((p) => p.id === u.propertyId)!.nickname, unit: u.label, rentedBy: u.rentedBy === 'room' ? 'By the room' : 'Whole unit', rooms: u.rentedBy === 'room' ? String(u.rooms ?? '') : '', bedrooms: u.bedrooms ? String(u.bedrooms) : '', rent: money(u.rent) })),
    tenants: state.leases.flatMap((l) => {
      const { u, p } = pOf(l.unitId); const t = state.tenants.find((x) => x.id === l.tenantId);
      if (!u || !p || p.archived || !t) return [];
      const people = t.people?.length ? t.people : t.names.map((n, i) => ({ name: n, email: i ? '' : t.email, phone: i ? '' : t.phone }));
      const c = l.charges?.[0];
      return [{ property: p.nickname, unit: u.label, room: l.room ?? '', names: people.map((x) => x.name).join('; '), emails: people.map((x) => x.email).join('; ').replace(/^(; )+$/, ''), phones: people.map((x) => x.phone).join('; ').replace(/^(; )+$/, ''),
        rent: money(l.rent), dueDay: String(l.dueDay), start: l.start, end: l.end ?? '', method: PAY_LABEL[l.paymentMethod], lmr: money(l.lmrDeposit), utilities: l.utilities ?? '',
        parking: l.parking ? 'Yes' : 'No', pets: l.pets ? 'Yes' : 'No', chargeName: c?.label ?? '', chargeAmount: money(c?.amount), paidThrough: l.paidThrough ?? '', emailOk: t.emailConsent ? 'Yes' : 'No' }];
    }),
    payments: state.payments.filter((x) => !x.voided).sort((a, b) => a.date.localeCompare(b.date)).flatMap((x) => {
      const l = state.leases.find((y) => y.id === x.leaseId); if (!l) return [];
      const { u, p } = pOf(l.unitId); const t = state.tenants.find((y) => y.id === l.tenantId);
      if (!u || !p || p.archived) return [];
      return [{ property: p.nickname, unit: u.label, room: l.room ?? '', tenant: t?.names[0] ?? '', period: x.period, date: x.date, amount: money(x.amount), method: PAY_LABEL[x.method] }];
    }),
  };
}

// ---------------------------------------------------------------- Excel file (written by hand: a few XML files in a zip)

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number) => { let s = ''; i += 1; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

/** The workbook: a "Read me" sheet, then each sheet with its headers (bold), an example row (blank template) and rows. */
export async function workbook(rows: Partial<Record<SheetId, Record<string, string>[]>>, withExamples: boolean): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import('fflate');
  const cell = (ref: string, v: string, style = 0) => (v === '' ? '' : /^-?\d+(\.\d+)?$/.test(v) && !/^0\d/.test(v) ? `<c r="${ref}"${style ? ` s="${style}"` : ''}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
  const sheetXml = (lines: string[][], styles: number[], widths: number[], lists: { col: number; options: string[] }[]) => {
    const body = lines.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cell(`${colName(j)}${i + 1}`, v, styles[i] ?? 0)).join('')}</row>`).join('');
    const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
    const dv = lists.length ? `<dataValidations count="${lists.length}">${lists.map((l) => `<dataValidation type="list" allowBlank="1" sqref="${colName(l.col)}2:${colName(l.col)}2000"><formula1>"${esc(l.options.join(','))}"</formula1></dataValidation>`).join('')}</dataValidations>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData>${dv}</worksheet>`;
  };
  const readMe = [['Keyholder: import your rentals'], [''],
    ['How it works'], ['1. Fill in the sheets: Properties, Units, Tenants and leases, and (optional) Rent received.'],
    ['2. Columns marked * are required; the others are optional. Use the same property nickname and unit on every sheet.'],
    ['3. Upload the file in Keyholder (Rentals → Spreadsheet → Upload). You will see everything before it is saved.'],
    ['Rows only add or update: nothing you already have is deleted, and nothing is sent to your tenants.'],
    ['Rows starting with "Example" are skipped: replace them with your own.'], [''], ['Columns']];
  for (const s of SHEETS) { readMe.push([s.name, s.about]); for (const c of s.columns) readMe.push([`  ${c.header}${c.required ? ' *' : ''}`, c.hint]); readMe.push(['']); }
  const files: Record<string, Uint8Array> = {};
  files['xl/worksheets/sheet1.xml'] = strToU8(sheetXml(readMe, readMe.map((r, i) => (i === 0 || r[0] === 'How it works' || r[0] === 'Columns' || SHEETS.some((s) => s.name === r[0]) ? 1 : 0)), [34, 110], []));
  SHEETS.forEach((s, k) => {
    const head = s.columns.map((c) => `${c.header}${c.required ? ' *' : ''}`);
    const data = (rows[s.id] ?? []).map((r) => s.columns.map((c) => r[c.key] ?? ''));
    const ex = withExamples || !(rows[s.id] ?? []).length ? [s.columns.map((c, i) => (i === 0 ? `Example: ${s.example[c.key] ?? ''}` : s.example[c.key] ?? ''))] : [];
    files[`xl/worksheets/sheet${k + 2}.xml`] = strToU8(sheetXml([head, ...ex, ...data], [1, ...ex.map(() => 2)], s.columns.map((c) => Math.max(12, Math.min(34, c.header.length + 6))), s.columns.flatMap((c, i) => (c.options ? [{ col: i, options: c.options }] : []))));
  });
  const names = ['Read me', ...SHEETS.map((s) => s.name)];
  files['xl/workbook.xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  files['xl/_rels/workbook.xml.rels'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  files['xl/styles.xml'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF6B7280"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="2" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  files['_rels/.rels'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  files['[Content_Types].xml'] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  return zipSync(files);
}

// ---------------------------------------------------------------- Reading an upload (Excel, or one CSV sheet)

/** The sheets of an uploaded workbook by name, as rows of text. A CSV is one sheet, recognised by its headers. */
export async function readUpload(file: File): Promise<Record<string, string[][]>> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
    const rows = parseCsv(await file.text());
    const head = (rows[0] ?? []).map(normHead);
    const s = SHEETS.find((x) => x.columns.filter((c) => c.required).every((c) => head.includes(normHead(c.header))) && x.columns.some((c) => head.includes(normHead(c.header)) && !['property', 'unit'].includes(c.key)))
      ?? SHEETS.find((x) => x.columns.filter((c) => c.required).every((c) => head.includes(normHead(c.header))));
    return s ? { [s.name]: rows } : { CSV: rows };
  }
  const { unzipSync, strFromU8 } = await import('fflate');
  const z = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const shared = z['xl/sharedStrings.xml'] ? [...strFromU8(z['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')) : [];
  const wb = z['xl/workbook.xml'] ? strFromU8(z['xl/workbook.xml']) : '';
  const rels = z['xl/_rels/workbook.xml.rels'] ? strFromU8(z['xl/_rels/workbook.xml.rels']) : '';
  const target = (rid: string) => rels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*Target="([^"]+)"`))?.[1] ?? rels.match(new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${rid}"`))?.[1];
  const out: Record<string, string[][]> = {};
  for (const m of wb.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    const t = target(m[2]); if (!t) continue;
    const path = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
    if (z[path]) out[unesc(m[1])] = sheetRows(strFromU8(z[path]), shared);
  }
  return out;
}
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function sheetRows(xml: string, shared: string[]): string[][] {
  const colIdx = (ref: string) => { const l = ref.replace(/\d+/g, ''); let n = 0; for (const c of l) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };
  const rows: string[][] = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1]; const inner = c[2] ?? '';
      const ref = attrs.match(/r="([A-Z]+\d+)"/)?.[1]; const t = attrs.match(/t="(\w+)"/)?.[1];
      const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('') ?? '';
      let text = t === 's' ? shared[Number(v)] ?? '' : v;
      if (!t && /^\d{5}(\.\d+)?$/.test(text) && Number(text) > 30000 && Number(text) < 60000) text = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86400000).toISOString().slice(0, 10);
      row[ref ? colIdx(ref) : row.length] = unesc(text);
    }
    rows.push(Array.from(row, (x) => x ?? ''));
  }
  return rows;
}
function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
const normHead = (s: string) => s.toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// ---------------------------------------------------------------- Checking an upload against what is in Keyholder

export interface RowIssue { sheet: string; row: number; text: string }
export interface ImportPlan {
  properties: { row: number; prop: Property; isNew: boolean; changes: string[] }[];
  units: { row: number; unit: Unit; isNew: boolean; changes: string[] }[];
  tenancies: { row: number; tenant: Tenant; lease: Lease; isNew: boolean; changes: string[] }[];
  payments: { row: number; payment: Payment; who: string }[];
  skipped: RowIssue[];
  /** Duplicates of payments already recorded: left out quietly (counted). */
  duplicates: number;
  /** More properties than the plan allows: the import is stopped. */
  /** The import would go past the plan: properties or units, how many now, after, and allowed. */
  overLimit?: { what: 'properties' | 'units'; have: number; after: number; allowed: number };
  emptyFile: boolean;
}

const lc = (s: string) => s.trim().toLowerCase();
const cents = (s: string) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return Number.isFinite(n) && String(s).trim() !== '' ? Math.round(n * 100) : NaN; };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const normDate = (s: string) => { const t = s.trim(); if (isDate(t)) return t; const m = t.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/); return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : t; };
const normPeriod = (s: string) => { const t = s.trim(); const m = t.match(/^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/); return m ? `${m[1]}-${m[2].padStart(2, '0')}` : t; };
const yes = (s: string) => /^(y|yes|true|1|oui)$/i.test(s.trim());
const list = (s: string) => s.split(/[;\n]/).map((x) => x.trim());

/** The rows of a sheet as objects keyed by column, with their row numbers in the file. Example rows are skipped. */
function records(sheets: Record<string, string[][]>, def: SheetDef): { row: number; v: Record<string, string> }[] {
  const name = Object.keys(sheets).find((k) => lc(k) === lc(def.name));
  const rows = name ? sheets[name] : [];
  if (!rows.length) return [];
  const head = rows[0].map(normHead);
  const idx = Object.fromEntries(def.columns.map((c) => [c.key, head.indexOf(normHead(c.header))]));
  return rows.slice(1).map((r, i) => ({ row: i + 2, v: Object.fromEntries(def.columns.map((c) => [c.key, idx[c.key] >= 0 ? String(r[idx[c.key]] ?? '').trim() : ''])) }))
    .filter((x) => Object.values(x.v).some(Boolean) && !/^example/i.test(Object.values(x.v)[0]));
}

export function planImport(state: AppState, sheets: Record<string, string[][]>, opts: { today: string; limits: { properties: number; units: number }; uid: (p: string) => string }): ImportPlan {
  const plan: ImportPlan = { properties: [], units: [], tenancies: [], payments: [], skipped: [], duplicates: 0, emptyFile: false };
  const [P, U, T, R] = SHEETS;
  const skip = (sheet: SheetDef, row: number, text: string) => plan.skipped.push({ sheet: sheet.name, row, text });
  const missing = (sheet: SheetDef, v: Record<string, string>) => sheet.columns.filter((c) => c.required && !v[c.key]).map((c) => c.header);

  // Properties: matched by nickname, else by street address.
  const props = [...state.properties.filter((p) => !p.archived)];
  const findProp = (name: string) => props.find((p) => lc(p.nickname) === lc(name)) ?? props.find((p) => lc(p.address) === lc(name));
  for (const { row, v } of records(sheets, P)) {
    const miss = missing(P, v); if (miss.length) { skip(P, row, `Missing ${miss.join(', ')}`); continue; }
    const prov = v.province.toUpperCase() as Province;
    if (!PROVINCES.some((x) => x.code === prov)) { skip(P, row, `Province "${v.province}" is not a Canadian province code (ON, BC, AB…)`); continue; }
    const type = (TYPES[TYPE_LABEL.findIndex((x) => lc(x) === lc(v.type))] ?? undefined) as PropertyType | undefined;
    const share = v.share ? Number(v.share.replace('%', '')) : NaN;
    if (v.share && !(share > 0 && share <= 100)) { skip(P, row, 'Share rented out must be between 1 and 100'); continue; }
    if (v.bought && !isDate(normDate(v.bought))) { skip(P, row, 'Purchase date must be YYYY-MM-DD'); continue; }
    const price = v.price ? cents(v.price) : undefined;
    if (v.price && Number.isNaN(price)) { skip(P, row, 'Purchase price is not a number'); continue; }
    const old = props.find((p) => lc(p.nickname) === lc(v.nickname)) ?? props.find((p) => lc(p.address) === lc(v.address) && lc(p.city) === lc(v.city));
    const base: Property = old ? { ...old } : { id: opts.uid('p'), nickname: v.nickname, address: v.address, city: v.city, province: prov, type: type ?? 'other', rentalSharePct: 100, ownerOccupied: false, ownershipPct: 100, claimCCA: false };
    const next: Property = { ...base, nickname: v.nickname, address: v.address, city: v.city, province: prov, ...(v.postal ? { postalCode: v.postal.toUpperCase() } : {}), ...(type ? { type } : {}),
      ...(v.share ? { rentalSharePct: share, ownerOccupied: share < 100 } : {}), ...(price !== undefined ? { purchasePrice: price } : {}), ...(v.bought ? { purchaseDate: normDate(v.bought) } : {}) };
    const changes = old ? diff(old, next, { nickname: 'nickname', address: 'address', city: 'city', province: 'province', postalCode: 'postal code', type: 'type', rentalSharePct: 'share rented out', purchasePrice: 'purchase price', purchaseDate: 'purchase date' }) : [];
    if (old && !changes.length) continue;
    plan.properties.push({ row, prop: next, isNew: !old, changes });
    if (!old) props.push(next); else props[props.indexOf(old)] = next;
  }
  const newProps = plan.properties.filter((x) => x.isNew).length;
  const have = state.properties.filter((p) => !p.archived).length;
  if (have + newProps > opts.limits.properties) plan.overLimit = { what: 'properties', have, after: have + newProps, allowed: opts.limits.properties };

  // Units: matched by property and label.
  const units = [...state.units];
  const findUnit = (propName: string, label: string) => { const p = findProp(propName); return p ? units.find((u) => u.propertyId === p.id && lc(u.label) === lc(label)) : undefined; };
  for (const { row, v } of records(sheets, U)) {
    const miss = missing(U, v); if (miss.length) { skip(U, row, `Missing ${miss.join(', ')}`); continue; }
    const p = findProp(v.property); if (!p) { skip(U, row, `Property "${v.property}" is not on the Properties sheet or in Keyholder`); continue; }
    const byRoom = /room/i.test(v.rentedBy);
    const rooms = v.rooms ? Number(v.rooms) : undefined;
    if (byRoom && !(rooms && rooms >= 1 && rooms <= 12)) { skip(U, row, 'A unit rented by the room needs the number of rooms (1 to 12)'); continue; }
    const rent = v.rent ? cents(v.rent) : undefined;
    if (v.rent && Number.isNaN(rent)) { skip(U, row, 'Rent is not a number'); continue; }
    const old = units.find((u) => u.propertyId === p.id && lc(u.label) === lc(v.unit));
    const base: Unit = old ? { ...old } : { id: opts.uid('u'), propertyId: p.id, label: v.unit, rent: 0, bedrooms: 0, utilitiesIncluded: [], status: 'vacant' };
    const next: Unit = { ...base, label: v.unit, ...(byRoom ? { rentedBy: 'room' as const, rooms } : v.rentedBy && base.rentedBy === 'room' ? { rentedBy: 'whole' as const, rooms: undefined } : {}), ...(v.bedrooms ? { bedrooms: Number(v.bedrooms) || 0 } : {}), ...(rent !== undefined ? { rent } : {}) };
    const changes = old ? diff(old, next, { label: 'unit', rentedBy: 'rented by', rooms: 'rooms', bedrooms: 'bedrooms', rent: 'rent' }) : [];
    if (old && !changes.length) continue;
    plan.units.push({ row, unit: next, isNew: !old, changes });
    if (!old) units.push(next); else units[units.indexOf(old)] = next;
  }
  const active = new Set(state.properties.filter((p) => !p.archived).map((p) => p.id));
  const haveUnits = state.units.filter((u) => active.has(u.propertyId)).length;
  const newUnits = plan.units.filter((x) => x.isNew).length;
  if (!plan.overLimit && haveUnits + newUnits > opts.limits.units) plan.overLimit = { what: 'units', have: haveUnits, after: haveUnits + newUnits, allowed: opts.limits.units };

  // Tenants and leases: matched by unit (and room) and the first tenant's name.
  const leases = [...state.leases]; const tenants = [...state.tenants];
  const live = (l: Lease) => !l.end || l.end >= opts.today;
  for (const { row, v } of records(sheets, T)) {
    const miss = missing(T, v); if (miss.length) { skip(T, row, `Missing ${miss.join(', ')}`); continue; }
    const u = findUnit(v.property, v.unit); if (!u) { skip(T, row, `Unit "${v.unit}" at "${v.property}" is not on the Units sheet or in Keyholder`); continue; }
    const names = list(v.names).filter(Boolean); const emails = list(v.emails); const phones = list(v.phones);
    const rent = cents(v.rent); if (Number.isNaN(rent) || rent <= 0) { skip(T, row, 'Rent must be a number above 0'); continue; }
    const dueDay = Number(v.dueDay); if (!(dueDay >= 1 && dueDay <= 28)) { skip(T, row, 'Rent due day must be 1 to 28'); continue; }
    const start = normDate(v.start); if (!isDate(start)) { skip(T, row, 'Lease start must be YYYY-MM-DD'); continue; }
    const end = v.end ? normDate(v.end) : undefined; if (end && !isDate(end)) { skip(T, row, 'Lease end must be YYYY-MM-DD'); continue; }
    const badEmail = emails.find((e) => e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)); if (badEmail) { skip(T, row, `Email "${badEmail}" does not look right`); continue; }
    const method = v.method ? PAY_ID[lc(v.method)] : 'etransfer'; if (!method) { skip(T, row, `Pays by "${v.method}": use e-Transfer, Cheque, Cash, Direct deposit or Other`); continue; }
    const lmr = v.lmr ? cents(v.lmr) : 0; if (Number.isNaN(lmr)) { skip(T, row, "Last month's rent deposit is not a number"); continue; }
    const chargeAmt = v.chargeAmount ? cents(v.chargeAmount) : 0; if (Number.isNaN(chargeAmt) || (v.chargeName && !chargeAmt) || (!v.chargeName && chargeAmt)) { skip(T, row, 'A fixed monthly charge needs both a name and an amount'); continue; }
    const paidThrough = v.paidThrough ? normPeriod(v.paidThrough) : undefined; if (paidThrough && !/^\d{4}-\d{2}$/.test(paidThrough)) { skip(T, row, 'Rent paid up to must be YYYY-MM'); continue; }
    const room = u.rentedBy === 'room' ? (v.room || '') : undefined;
    if (u.rentedBy === 'room' && !room) { skip(T, row, `Unit ${u.label} is rented by the room: add the Room (e.g. Room 1)`); continue; }
    const here = leases.filter((l) => l.unitId === u.id && (room === undefined || lc(l.room ?? '') === lc(room)));
    const old = here.find((l) => { const t = tenants.find((x) => x.id === l.tenantId); return t && lc(t.names[0]) === lc(names[0]); });
    const clash = !old && here.find((l) => live(l) && (!end || end >= opts.today));
    if (clash) { const t = tenants.find((x) => x.id === clash.tenantId); skip(T, row, `${u.label}${room ? ` ${room}` : ''} already has a tenant (${t?.names.join(' & ') ?? 'someone'}): end that lease first, or use the same name to update it`); continue; }
    const people: Person[] = names.map((n, i) => ({ name: n, email: emails[i] ?? '', phone: phones[i] ?? '' }));
    const oldT = old ? tenants.find((x) => x.id === old.tenantId) : undefined;
    const tenant: Tenant = { ...(oldT ?? { id: opts.uid('t'), unitId: u.id, noticeMethod: 'email', aliases: [] } as unknown as Tenant), unitId: u.id, names, email: people[0].email, phone: people[0].phone, people,
      emailConsent: v.emailOk ? yes(v.emailOk) : oldT?.emailConsent ?? false, ...(v.emailOk && yes(v.emailOk) && !oldT?.emailConsentDate ? { emailConsentDate: opts.today } : {}) };
    const charge = v.chargeName ? [{ id: old?.charges?.[0]?.id ?? opts.uid('chg'), label: v.chargeName, kind: CHARGE_KIND[lc(v.chargeName)] ?? 'other', amount: chargeAmt }] : undefined;
    const lease: Lease = { ...(old ?? { id: opts.uid('l'), tenantId: tenant.id, emailNoticeConsent: false } as Lease), unitId: u.id, tenantId: tenant.id, start, ...(end ? { end } : {}), rent, dueDay, paymentMethod: method, lmrDeposit: lmr,
      utilities: v.utilities || old?.utilities || '', parking: v.parking ? yes(v.parking) : old?.parking ?? false, pets: v.pets ? yes(v.pets) : old?.pets ?? false, emailNoticeConsent: tenant.emailConsent,
      ...(room !== undefined ? { room } : {}), ...(charge ? { charges: charge } : old?.charges ? { charges: old.charges } : {}), ...(paidThrough ? { paidThrough, standingChecked: true } : {}) };
    const changes = old ? [...diff(oldT!, tenant, { names: 'names', email: 'email', phone: 'phone', emailConsent: 'email notices' }), ...diff(old, lease, { rent: 'rent', dueDay: 'due day', start: 'start', end: 'end', paymentMethod: 'pays by', lmrDeposit: "last month's deposit", utilities: 'utilities', parking: 'parking', pets: 'pets', charges: 'fixed charge', paidThrough: 'paid up to' })] : [];
    if (old && !changes.length) continue;
    plan.tenancies.push({ row, tenant, lease, isNew: !old, changes });
    if (old) { leases[leases.indexOf(old)] = lease; tenants[tenants.indexOf(oldT!)] = tenant; } else { leases.push(lease); tenants.push(tenant); }
  }

  // Rent received: matched to a lease by unit, room and tenant name; payments already recorded are left out.
  for (const { row, v } of records(sheets, R)) {
    const miss = missing(R, v); if (miss.length) { skip(R, row, `Missing ${miss.join(', ')}`); continue; }
    const u = findUnit(v.property, v.unit); if (!u) { skip(R, row, `Unit "${v.unit}" at "${v.property}" is not on the Units sheet or in Keyholder`); continue; }
    const first = lc(v.tenant.split(/[;&]/)[0]);
    const l = leases.filter((x) => x.unitId === u.id && (!v.room || lc(x.room ?? '') === lc(v.room))).find((x) => { const t = tenants.find((y) => y.id === x.tenantId); return t && t.names.some((n) => lc(n) === first || lc(n).split(' ')[0] === first.split(' ')[0]); });
    if (!l) { skip(R, row, `No lease for "${v.tenant}" in ${u.label}${v.room ? ` ${v.room}` : ''}: add them on the Tenants sheet`); continue; }
    const period = normPeriod(v.period); if (!/^\d{4}-\d{2}$/.test(period)) { skip(R, row, 'Rent for (month) must be YYYY-MM'); continue; }
    const date = normDate(v.date); if (!isDate(date)) { skip(R, row, 'Date received must be YYYY-MM-DD'); continue; }
    if (date > opts.today) { skip(R, row, 'Date received is in the future'); continue; }
    const amount = cents(v.amount); if (Number.isNaN(amount) || amount <= 0) { skip(R, row, 'Amount must be a number above 0'); continue; }
    const method = v.method ? PAY_ID[lc(v.method)] : l.paymentMethod; if (!method) { skip(R, row, `Paid by "${v.method}" is not one of the choices`); continue; }
    if (state.payments.some((x) => !x.voided && x.leaseId === l.id && x.period === period && x.date === date && x.amount === amount) || plan.payments.some((x) => x.payment.leaseId === l.id && x.payment.period === period && x.payment.date === date && x.payment.amount === amount)) { plan.duplicates++; continue; }
    const t = tenants.find((y) => y.id === l.tenantId);
    plan.payments.push({ row, payment: { id: opts.uid('pay'), leaseId: l.id, period, date, amount, method, source: 'manual', note: 'From a spreadsheet', createdAt: new Date().toISOString() }, who: `${t?.names.join(' & ') ?? ''} · ${u.label}${l.room ? ` ${l.room}` : ''}` });
  }
  plan.emptyFile = !plan.properties.length && !plan.units.length && !plan.tenancies.length && !plan.payments.length && !plan.skipped.length && !plan.duplicates;
  return plan;
}

function diff<T extends object>(a: T, b: T, labels: Partial<Record<keyof T, string>>): string[] {
  return (Object.keys(labels) as (keyof T)[]).filter((k) => JSON.stringify(a[k] ?? '') !== JSON.stringify(b[k] ?? '')).map((k) => labels[k]!);
}

export const PAY_LABELS = PAY_LABEL;
