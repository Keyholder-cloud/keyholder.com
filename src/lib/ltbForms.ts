import type { AppState, ISODate, Lease } from '../data/types';
import { addDays, addMonths, dueDate } from './dates';
import { firstMonthProrated, leaseLedger } from './finance';
import { tenantPeople } from './people';
import { province } from './jurisdiction';

// Ontario's official Landlord and Tenant Board (LTB) forms, filled in with Keyholder's records.
// The forms are Tribunals Ontario's own PDFs (tribunalsontario.ca/ltb/forms), kept unchanged in server/forms/ltb;
// the server fills their fields (the only change the forms allow) and keeps them locked against other edits.
// This file says what goes in each field. Field names are the PDFs' own.

export type PdfValue = string | true | { radio: string };
export interface OfficialForm {
  /** File in server/forms/ltb. */
  file: string;
  /** As printed at the foot of the form. */
  version: string;
  /** What the tenant gets (the first pages of some forms are the landlord's checklist). */
  tenantPages: string;
  /** Text size in the boxes (a form with small boxes). */
  fontSize?: number;
}

export const OFFICIAL: Record<string, OfficialForm> = {
  'on-n4': { file: 'N4.pdf', version: 'N4 (2026/09)', tenantPages: 'Give the tenant pages 2 to 4. Page 1 is your checklist.' },
  'on-n1': { file: 'N1.pdf', version: 'N1 (v. 01/04/2022)', tenantPages: 'Give the tenant both pages.' },
  'on-n2': { file: 'N2.pdf', version: 'N2 (v. 01/04/2022)', tenantPages: 'Give the tenant the page.' },
  'on-n5': { file: 'N5.pdf', version: 'N5 (2026/09)', tenantPages: 'Give the tenant pages 3 to 6. Pages 1 and 2 are your checklist.' },
  'on-n12': { file: 'N12.pdf', version: 'N12 (2026/10)', tenantPages: 'Give the tenant pages 3 to 5. Pages 1 and 2 are your checklist.' },
  'on-n11': { file: 'N11.pdf', version: 'N11 (v. 01/04/2022)', tenantPages: 'You and the tenant both sign page 2. Each keeps a copy.' },
  // Ontario's Residential Tenancy Agreement (Standard Form of Lease), from the Central Forms Repository.
  'on-lease': { file: '2229E.pdf', version: '2229E (2020/12)', tenantPages: 'All 14 pages. You and each tenant sign page 7; each keeps a signed copy.', fontSize: 9 },
  // British Columbia's Residential Tenancy Agreement, from the Residential Tenancy Branch (gov.bc.ca/landlordtenant).
  'bc-1': { file: 'RTB-1.pdf', version: 'RTB-1 (2023/06)', tenantPages: 'All 6 pages. You and each tenant sign page 6; each keeps a signed copy.', fontSize: 9 },
};
export const hasOfficialForm = (formId: string) => formId in OFFICIAL;

/** The lease Keyholder prepares for a province: its own standard form where Keyholder has it, else Keyholder's lease.
 *  Quebec's lease is the TAL's mandatory form, which Keyholder cannot fill (its details are recorded instead). */
export const leaseFormFor = (prov: string) => (prov === 'ON' ? 'on-lease' : prov === 'BC' ? 'bc-1' : prov === 'QC' ? 'qc-lease' : 'gen-lease');
/** A lease Keyholder makes as a PDF (to preview, sign and send). */
export const hasLeasePdf = (formId: string) => formId === 'on-lease' || formId === 'bc-1' || formId === 'gen-lease';
export const KEYHOLDER_LEASE_VERSION = 'Keyholder lease (2026)';

/** Where each person signs on a province's lease (the form's own field names), and how its dates are written. */
export interface SignBoxes { page: number; landlord: { sig: string; date: string; name?: string }[]; tenants: { sig: string; date: string; name?: string }[]; date: (iso: ISODate) => string }
const ON17 = 'form1[0].page1[0].body[0].section17[0].';
export const SIGN_BOXES: Record<string, SignBoxes> = {
  'on-lease': {
    page: 6, date: (d) => d.replace(/-/g, '/'),
    landlord: [1, 2, 3, 4].map((k) => ({ sig: `${ON17}landlords[0].signature${k}[0].signature[0]`, date: `${ON17}landlords[0].signature${k}[0].date[0]` })),
    tenants: [1, 2, 3, 4, 5, 6, 7, 8].map((k) => ({ sig: `${ON17}tenants[0].signature${k}[0].signature[0]`, date: `${ON17}tenants[0].signature${k}[0].date[0]` })),
  },
  'bc-1': {
    page: 5, date: (d) => ltbDate(d),
    landlord: [{ sig: 'Signature landlord', date: 'Date' }, { sig: 'first and middle names_6', date: 'Date_2' }],
    tenants: [{ sig: 'first and middle names_7', date: 'Date_3' }, { sig: 'first and middle names_8', date: 'undefined_9' }],
  },
};

// ---------- Formats the forms ask for ----------
/** dd/mm/yyyy */
export const ltbDate = (d: ISODate | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
/** 1,845.00 */
export const ltbMoney = (cents: number) => (cents / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** For the forms' boxed amounts (one character a box, with the decimal point printed): "  1845.00". */
export const boxedMoney = (cents: number, boxes = 9) => (cents / 100).toFixed(2).padStart(boxes, ' ').slice(-boxes);
/** For the boxed phone number: "(613)555-0101". */
export function boxedPhone(p: string | undefined) {
  const d = (p ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)})${d.slice(3, 6)}-${d.slice(6)}` : '';
}
/** "Alex Morgan" → first and last names (the last word is the last name). */
export function splitName(full: string) {
  const w = full.trim().split(/\s+/).filter(Boolean);
  return w.length < 2 ? { first: w[0] ?? '', last: '' } : { first: w.slice(0, -1).join(' '), last: w[w.length - 1] };
}
/** "12-160 Wellington Street" → unit 12, number 160, street "Wellington Street". */
export function splitAddress(street: string) {
  const m = /^\s*(?:([A-Za-z0-9]+)\s*-\s*)?(\d+[A-Za-z]?)\s+(.+?)\s*$/.exec(street);
  return m ? { unit: m[1] ?? '', number: m[2], name: m[3] } : { unit: '', number: '', name: street.trim() };
}

/** The last day of the rental period that ends on or after a date (N12: the tenancy must end on such a day). */
export function endOfRentalPeriod(onOrAfter: ISODate, dueDay: number): ISODate {
  // A period runs from the due day to the day before the next one.
  let start = dueDate(onOrAfter.slice(0, 7), dueDay);
  if (start > onOrAfter) start = dueDate(addMonths(onOrAfter, -1).slice(0, 7), dueDay);
  return addDays(dueDate(addMonths(start, 1).slice(0, 7), dueDay), -1);
}

/** The N4's rent table: up to three rows; earlier unpaid periods are combined into the first row. */
export function rentRows(state: AppState, lease: Lease, today: ISODate) {
  const lines = leaseLedger(lease, state.payments, today).filter((l) => l.due < today && l.paid < l.charge);
  const rows = lines.map((l) => ({ from: l.due, to: addDays(dueDate(addMonths(l.due, 1).slice(0, 7), lease.dueDay), -1), charged: l.charge, paid: l.paid }));
  if (rows.length <= 3) return rows;
  const early = rows.slice(0, rows.length - 2);
  return [{ from: early[0].from, to: early[early.length - 1].to, charged: early.reduce((a, r) => a + r.charged, 0), paid: early.reduce((a, r) => a + r.paid, 0) }, ...rows.slice(-2)];
}

export interface LtbInput {
  formId: string;
  state: AppState;
  lease: Lease;
  /** The wizard's answers (new rent, reasons, events…). */
  details: Record<string, string>;
  servedOn: ISODate;
  /** Termination date (N4: pay by; N5, N12: move out by). */
  end?: ISODate;
  today: ISODate;
}

/** Every field Keyholder fills on the official form, by the PDF's own field names. */
export function ltbValues(i: LtbInput): Record<string, PdfValue> {
  const { state, lease, details: d } = i;
  const tenant = state.tenants.find((t) => t.id === lease.tenantId);
  const unit = state.units.find((u) => u.id === lease.unitId);
  const prop = state.properties.find((p) => p.id === unit?.propertyId);
  const names = tenant?.names.filter(Boolean) ?? [];
  const landlord = state.profile.name.trim();
  const { first, last } = splitName(landlord);
  const phone = state.profile.phone ?? '';
  const addr = splitAddress(prop?.address ?? '');
  const unitLabel = addr.unit || (lease.room ? `${unit?.label ?? ''} ${lease.room}`.trim() : unit?.label ?? '');
  const unitLine = `${unitLabel ? `Unit ${unitLabel}, ` : ''}${addr.number} ${addr.name}, ${prop?.city ?? ''}, ${prop?.province ?? 'ON'} ${prop?.postalCode ?? ''}`.replace(/\s+/g, ' ').trim();
  const mailing = (d.mailing ?? state.profile.mailingAddress ?? '').trim();
  const served = ltbDate(i.servedOn);
  const out: Record<string, PdfValue> = {};

  // The notice forms (N4, N5, N12) share the parties, the address and the signature block.
  const S = 'form1[0].sfrmForm[0].';
  const parties = () => {
    out[`${S}PartyAddressInfo[0].txtTenant[0]`] = names.join('\n');
    out[`${S}PartyAddressInfo[0].txtLandlord[0]`] = landlord;
    out[`${S}PartyAddressInfo[0].txtNumber[0]`] = addr.number;
    out[`${S}PartyAddressInfo[0].txtName[0]`] = addr.name;
    out[`${S}PartyAddressInfo[0].txtUnit[0]`] = unitLabel;
    out[`${S}PartyAddressInfo[0].txtCity[0]`] = prop?.city ?? '';
    out[`${S}PartyAddressInfo[0].txtProvince[0]`] = 'ON';
    out[`${S}PartyAddressInfo[0].txtPostalCode[0]`] = prop?.postalCode ?? '';
    out[`${S}Signature[0].PartyType[0]`] = { radio: '1' }; // Landlord
    out[`${S}Signature[0].txtFirstName[0]`] = first;
    out[`${S}Signature[0].txtLastName[0]`] = last;
    out[`${S}Signature[0].txtPhone1[0]`] = phone;
    out[`${S}Signature[0].Signature[0]`] = landlord;
    out[`${S}Signature[0].dptSignDate[0]`] = served;
  };

  if (i.formId === 'on-n4') {
    parties();
    const rows = rentRows(state, lease, i.today);
    const total = rows.reduce((a, r) => a + r.charged - r.paid, 0);
    out[`${S}InfofromLandlord1[0].txtOweMeAmount[0]`] = ltbMoney(total);
    out[`${S}InfofromLandlord1[0].dptPayDate[0]`] = ltbDate(i.end);
    rows.forEach((r, k) => {
      const R = `${S}InfofromLandlord2[0].RentOwing[0].Row${k + 1}[0].`;
      out[`${R}DateFrom${k + 1}[0]`] = ltbDate(r.from);
      out[`${R}DateTo${k + 1}[0]`] = ltbDate(r.to);
      out[`${R}Charged${k + 1}[0]`] = ltbMoney(r.charged);
      out[`${R}Paid${k + 1}[0]`] = ltbMoney(r.paid);
      out[`${R}Owing${k + 1}[0]`] = ltbMoney(r.charged - r.paid);
    });
    out[`${S}InfofromLandlord2[0].TotalRentOwing[0]`] = ltbMoney(total);
  }

  if (i.formId === 'on-n5') {
    parties();
    out[`${S}InfofromLandlord1[0].TerminationDate[0]`] = ltbDate(i.end);
    const second = d.n5Second === 'yes';
    const R = `${S}Reasons[0].`;
    if (d.n5Reason === 'interfere') { out[`${R}Reason1[0].Reason1[0]`] = true; out[`${R}Reason1[0].Reason1_1[0]`] = { radio: second ? '2' : '1' }; }
    if (d.n5Reason === 'damage') {
      out[`${R}Reason2[0].Reason2[0]`] = true;
      if (second) out[`${R}Reason2[0].Reason2_2[0]`] = { radio: '1' };
      else {
        out[`${R}Reason2[0].Reason2_1[0]`] = { radio: '1' };
        if (Number(d.repairCost) > 0) out[`${R}Reason2[0].PayMe1[0]`] = ltbMoney(Math.round(Number(d.repairCost) * 100));
        if (Number(d.replaceCost) > 0) out[`${R}Reason2[0].PayMe2[0]`] = ltbMoney(Math.round(Number(d.replaceCost) * 100));
      }
    }
    if (d.n5Reason === 'overcrowd') {
      out[`${R}Reason3[0].Reason3[0]`] = true;
      if (second) out[`${R}Reason3[0].Reason3_2[0]`] = { radio: '1' };
      else { out[`${R}Reason3[0].Reason3_1[0]`] = { radio: '1' }; out[`${R}Reason3[0].Reason3Explain[0]`] = d.people ?? ''; }
    }
    for (const k of [1, 2, 3]) {
      const when = d[`ev${k}When`]?.trim(), what = d[`ev${k}What`]?.trim();
      if (!when && !what) continue;
      out[`${S}Details[0].Table1[0].Row${k}[0].EventDateTime${k}[0]`] = when ?? '';
      out[`${S}Details[0].Table1[0].Row${k}[0].Event${k}[0]`] = what ?? '';
    }
  }

  if (i.formId === 'on-n12') {
    parties();
    out[`${S}InfofromLandlord1[0].TerminationDate[0]`] = ltbDate(i.end);
    const n = d.n12Reason === 'purchaser' ? 2 : 1;
    const box = (REL as readonly string[]).indexOf(d.relation ?? 'self') + 1;
    const R = `${S}Reasons[0].Reason${n}[0].`;
    out[`${R}Reason${n}[0]`] = { radio: '1' };
    out[`${R}Reason${n}A[0].NameReason${n}[0]`] = d.who ?? '';
    if (d.caregiver === 'yes') { out[`${R}Reason${n}B[0].Reason${n}_B[0]`] = true; if (box) out[`${R}Reason${n}B[0].Reason${n}_B${box}[0]`] = true; }
    else if (box) out[`${R}Reason${n}A[0].Reason${n}_A${box}[0]`] = true;
  }

  if (i.formId === 'on-n1' || i.formId === 'on-n2') {
    const F = 'form1[0].#subform[0].';
    const newRent = Math.round(Number(d.newRent || 0) * 100);
    out[`${F}Notice_Name_And_Address_1[0].To_TenantName[0]`] = `${names.join(' & ')}\n${unitLine}`;
    out[`${F}Notice_Name_And_Address_1[0].From_LandlordName[0]`] = mailing ? `${landlord}\n${mailing}` : landlord;
    out[`${F}Notice_Name_And_Address_1[0].RentUnitAddress[0]`] = unitLine;
    out[`${F}${i.formId === 'on-n2' ? 'StratDate' : 'StartDate'}[0]`] = ltbDate(d.effective);
    out[`${F}RentIncAmount1[0]`] = boxedMoney(newRent);
    out[`${F}period[0].PaymentPeriodM[0]`] = { radio: '1' }; // per month
    const G = i.formId === 'on-n2' ? F : 'form1[0].#subform[5].';
    out[`${G}SelectSign[0]`] = { radio: '1' }; // Landlord
    out[`${G}SignatureN1ToN3[0].SignName[0]`] = landlord;
    out[`${G}SignatureN1ToN3[0].SignPhoneNum[0]`] = phone;
    out[`${G}SignatureN1ToN3[0].Signature[0]`] = landlord;
    out[`${G}SignatureN1ToN3[0].SignDate[0]`] = served;
    if (i.formId === 'on-n1') {
      const up = newRent - lease.rent;
      const pct = lease.rent ? (up / lease.rent) * 100 : 0;
      out[`${F}RentIncAmount2[0]`] = boxedMoney(up);
      out[`${F}period[1].PaymentPeriodM[0]`] = { radio: '1' };
      out[`${F}RentIncPercent[0]`] = (Math.round(pct * 100) / 100).toString();
      const guide = province('ON').rentIncreaseGuidelinePct ?? 0;
      if (pct <= guide + 1e-9) out[`${F}Check1[0]`] = { radio: '1' };
      else {
        out[`${F}Check2[0]`] = { radio: '1' };
        out[d.aboveGuideline === 'applied' ? `${F}Check_2_2[0]` : `${F}Check_2_1[0]`] = true;
      }
    }
  }

  if (i.formId === 'on-lease') {
    const P = 'form1[0].page1[0].body[0].';
    const ymd = (x?: ISODate) => (x ? x.replace(/-/g, '/') : '');
    const yes = (k: string) => { out[`${P}${k}`] = true; };
    const people = tenant ? tenantPeople(tenant) : [];
    // 1. Parties
    out[`${P}section1[0].landlord[0].instructorInfo[0].instructorName[0].instrName[0]`] = landlord;
    people.slice(0, 4).forEach((p, k) => {
      const n = splitName(p.name);
      out[`${P}section1[0].tenantsnames[0].tenant[${k}].instructorInfo[0].instructorName[0].instrName[0]`] = n.last || n.first;
      out[`${P}section1[0].tenantsnames[0].tenant[${k}].instructorInfo[0].instructorName[0].evalName[0]`] = n.last ? n.first : '';
    });
    // 2. Rental unit
    out[`${P}section2[0].busUnitNo[0]`] = unitLabel;
    out[`${P}section2[0].busStreetNo[0]`] = addr.number;
    out[`${P}section2[0].busStreetName[0]`] = addr.name;
    out[`${P}section2[0].busCity[0]`] = prop?.city ?? '';
    out[`${P}section2[0].province[0]`] = 'ON';
    out[`${P}section2[0].busPostalCode[0]`] = (prop?.postalCode ?? '').replace(/\s/g, '');
    if (d.parkingDesc?.trim()) out[`${P}section2[0].vehicle[0]`] = d.parkingDesc.trim();
    yes(d.condo === 'yes' ? 'section2[0].#subform[0].yes[0]' : 'section2[0].#subform[0].no[0]');
    // 3. Contact: the landlord's address for notices; notices by email; contact details
    const m = mailing.split(',').map((x) => x.trim()).filter(Boolean);
    const ma = splitAddress(m[0] ?? '');
    const post = /([A-Z]\d[A-Z])\s?(\d[A-Z]\d)/i.exec(mailing);
    out[`${P}section3[0].unitNo[0]`] = ma.unit;
    out[`${P}section3[0].streetNo[0]`] = ma.number;
    out[`${P}section3[0].streetName[0]`] = ma.name;
    out[`${P}section3[0].city[0]`] = m[1] ?? '';
    out[`${P}section3[0].province[0]`] = m[2] ? m[2].replace(post?.[0] ?? '', '').trim() || 'ON' : m.length ? 'ON' : '';
    out[`${P}section3[0].postalCode[0]`] = post ? `${post[1]}${post[2]}`.toUpperCase() : '';
    const tenantEmails = people.map((p) => p.email).filter(Boolean);
    const ownerEmail = state.profile.email || state.profile.account?.email || '';
    if (d.emailNotices === 'yes' && tenantEmails.length) {
      yes('section3[0].question1[0].yes[0]');
      out[`${P}section3[0].question1[0].email[0]`] = [ownerEmail, ...tenantEmails].filter(Boolean).join(', ');
    } else yes('section3[0].question1[0].no[0]');
    const contact = [phone, ownerEmail].filter(Boolean).join(' · ');
    if (contact) { yes('section3[0].question2[0].yes[0]'); out[`${P}section3[0].question2[0].comment[0]`] = `${landlord}: ${contact}`; } else yes('section3[0].question2[0].no[0]');
    // 4. Term
    out[`${P}section4[0].question1[0].date[0]`] = ymd(lease.start);
    if (d.termType === 'fixed') { yes('section4[0].question2[0].choice1[0]'); out[`${P}section4[0].question2[0].date[0]`] = ymd(d.termEnd); }
    else yes('section4[0].question2[0].choice2[0]');
    // 5. Rent
    const dd = lease.dueDay;
    out[`${P}section5[0].text[0]`] = `${dd}${dd % 10 === 1 && dd !== 11 ? 'st' : dd % 10 === 2 && dd !== 12 ? 'nd' : dd % 10 === 3 && dd !== 13 ? 'rd' : 'th'}`;
    yes('section5[0].month[0]');
    const parkingRent = Math.round(Number(d.parkingRent || 0) * 100);
    out[`${P}section5[0].Table1[0].Row1[0].cost[0]`] = ltbMoney(lease.rent);
    if (parkingRent) out[`${P}section5[0].Table1[0].Row2[0].cost[0]`] = ltbMoney(parkingRent);
    out[`${P}section5[0].Table1[0].Row6[0].totalcost[0]`] = ltbMoney(lease.rent + parkingRent);
    out[`${P}section5[0].#subform[2].questionc[0]`] = landlord;
    out[`${P}section5[0].#subform[3].questiond[0]`] = ({ etransfer: `Interac e-Transfer${ownerEmail ? ` to ${ownerEmail}` : ''}`, cheque: 'Cheque', cash: 'Cash', pad: 'Pre-authorized debit', other: 'As agreed' } as Record<string, string>)[lease.paymentMethod] ?? 'As agreed';
    const pro = firstMonthProrated(lease);
    if (pro) {
      out[`${P}section5[0].questione[0].day[0]`] = ltbMoney(pro.charge);
      out[`${P}section5[0].questione[0].date[0]`] = ymd(lease.start);
      out[`${P}section5[0].questione[0].RWFrom[0]`] = ymd(lease.start);
      out[`${P}section5[0].questione[0].RWTO[0]`] = ymd(`${pro.period}-${String(pro.inMonth).padStart(2, '0')}`);
    }
    if (d.nsf?.trim()) out[`${P}section5[0].questionf[0].day[0]`] = d.nsf.trim();
    // 6. Services (included in the rent) and utilities
    const svc = ['gas', 'ac', 'storage', 'laundry', 'guestParking'];
    svc.forEach((k, n) => {
      const v = d[k] ?? 'no';
      yes(`section6[0].suggestions[0].service[0].${v === 'no' ? 'no' : 'yes'}[${n}]`);
      if (k === 'laundry' && v !== 'no') yes(v === 'pay' ? 'section6[0].suggestions[0].service[0].payperuse1[0]' : 'section6[0].suggestions[0].service[0].charge1[0]');
      if (k === 'guestParking' && v !== 'no') yes(v === 'pay' ? 'section6[0].suggestions[0].service[0].payperuse2[0]' : 'section6[0].suggestions[0].service[0].charge2[0]');
    });
    ['electricity', 'heat', 'water'].forEach((k, n) => yes(`section6[0].utilities[0].${(d[k] ?? 'landlord') === 'tenant' ? 'tenant' : 'Landlord'}[${n}]`));
    if (d.utilNote?.trim()) out[`${P}section6[0].comment2[0]`] = d.utilNote.trim();
    // 7. No rent discount. 8. Rent deposit. 9. Key deposit. 10. Smoking. 11. Insurance. 15. Additional terms
    yes('section7[0].question2[0].yes[0]');
    if (lease.lmrDeposit > 0) { yes('section8[0].question2[0].c[0]'); out[`${P}section8[0].question2[0].deposit[0]`] = ltbMoney(lease.lmrDeposit); } else yes('section8[0].question2[0].yes[0]');
    const key = Math.round(Number(d.keyDeposit || 0) * 100);
    if (key > 0) { yes('section9[0].question2[0].c[0]'); out[`${P}section9[0].question2[0].deposit[0]`] = ltbMoney(key); if (d.keyNote?.trim()) out[`${P}section9[0].comment[0]`] = d.keyNote.trim(); }
    else yes('section9[0].question2[0].yes[0]');
    if (d.smoking === 'rules' && d.smokingRules?.trim()) { yes('section10[0].question2[0].Smokingrules[0]'); out[`${P}section10[0].comment[0]`] = d.smokingRules.trim(); } else yes('section10[0].question2[0].None[0]');
    yes(d.insurance === 'none' ? 'section11[0].question2[0].choice1[0]' : 'section11[0].question2[0].choice2[0]');
    yes('section15[0].choice1[0]');
    // 17. Signatures: the landlord's name and date; each tenant's name (they sign and date it)
    out[`${P}section17[0].landlords[0].signature1[0].name[0]`] = landlord;
    out[`${P}section17[0].landlords[0].signature1[0].date[0]`] = ymd(i.servedOn);
    people.slice(0, 8).forEach((p, k) => { out[`${P}section17[0].tenants[0].signature${k + 1}[0].name[0]`] = p.name; });
  }

  if (i.formId === 'bc-1') {
    const people = tenant ? tenantPeople(tenant) : [];
    const yes = (k: string) => { out[k] = true; };
    const dmy = (x?: ISODate) => (x ? { d: String(Number(x.slice(8, 10))), m: new Date(`${x}T12:00:00`).toLocaleDateString('en-CA', { month: 'short' }), y: x.slice(0, 4) } : { d: '', m: '', y: '' });
    const ln = splitName(landlord);
    out['last name'] = ln.last || ln.first; out['first and middle names'] = ln.last ? ln.first : '';
    people.slice(0, 2).forEach((p, k) => { const n = splitName(p.name); out[k ? 'last name_4' : 'last name_3'] = n.last || n.first; out[k ? 'first and middle names_4' : 'first and middle names_3'] = n.last ? n.first : ''; });
    people.slice(0, 2).forEach((p, k) => { if (p.email) out[k ? 'TT email 2' : 'TT email 1'] = p.email; });
    out['unit #'] = unitLabel; out['street number and street name1'] = `${addr.number} ${addr.name}`.trim(); out['City1'] = prop?.city ?? ''; out['Province1'] = 'BC'; out['Postalcode1'] = prop?.postalCode ?? '';
    // The landlord's address for service: from the address for notices ("123 Main St, Victoria, BC V8W 1A1").
    const m = mailing.split(',').map((x) => x.trim()).filter(Boolean); const ma = splitAddress(m[0] ?? ''); const post = /([A-Z]\d[A-Z])\s?(\d[A-Z]\d)/i.exec(mailing);
    yes('landlord');
    out['unitsite'] = ma.unit; out['street number and street name_2'] = `${ma.number} ${ma.name}`.trim(); out['city2'] = m[1] ?? ''; out['province2'] = m.length ? 'BC' : ''; out['postal code2'] = post ? `${post[1]} ${post[2]}`.toUpperCase() : '';
    const ownerEmail = state.profile.email || state.profile.account?.email || '';
    if (ownerEmail) out['LL email 1'] = ownerEmail;
    const st = dmy(lease.start); out['This tenancy created by this agreement starts on'] = st.d; out['month1'] = st.m; out['year1'] = st.y;
    if (d.termType === 'fixed') {
      yes('C and is for a fixed term ending on'); const e = dmy(d.termEnd); out['This tenancy created by this agreement ends on'] = e.d; out['month2'] = e.m; out['year2'] = e.y;
      yes('D At the end of this time the tenancy will continue on a monthtomonth basis or another fixed length of');
    } else yes('A and continues on a monthtomonth basis until ended in accordance with the Act');
    out['The tenant will pay the rent of'] = ltbMoney(lease.rent); yes('month to the landlord on');
    const dd = lease.dueDay;
    out['the first day of the rental period which falls on the due date eg 1st 2nd 3rd  31st'] = `${dd}${dd % 10 === 1 && dd !== 11 ? 'st' : dd % 10 === 2 && dd !== 12 ? 'nd' : dd % 10 === 3 && dd !== 13 ? 'rd' : 'th'}`;
    yes('month subject to rent increases given in accordance with the RTA');
    // What the rent includes: utilities the landlord pays, and services that are included.
    for (const [k, f] of [['water', 'water'], ['electricity', 'Electricity'], ['heat', 'Heat']] as const) if ((d[k] ?? 'landlord') === 'landlord') yes(f);
    for (const [k, f] of [['gas', 'natural gas'], ['laundry', 'Laundry'], ['storage', 'Storage']] as const) if ((d[k] ?? 'no') !== 'no') yes(f);
    if (d.parkingDesc?.trim()) { yes('Parking'); out['Parking for'] = '1'; }
    if (d.utilNote?.trim()) { yes('Additional information 1'); out['Additional information'] = d.utilNote.trim(); }
    if (lease.lmrDeposit > 0) { out['4 SECURITY DEPOSIT AND PET DAMAGE DEPOSIT'] = ltbMoney(lease.lmrDeposit); const dep = dmy(lease.start); out['The tenant is required to pay a security deposit of'] = dep.d; out['month3'] = dep.m; out['year3'] = dep.y; }
    const pet = Math.round(Number(d.petDeposit || 0) * 100);
    if (pet > 0) { out['undefined_8'] = ltbMoney(pet); const dep = dmy(lease.start); out['The tenant is required to pay a pet damage deposit of'] = dep.d; out['month4'] = dep.m; out['year4'] = dep.y; } else yes('not applicable');
    yes('is not');
    out['last name_5'] = ln.last || ln.first; out['Landlords first and middle name'] = ln.last ? ln.first : '';
    people.slice(0, 2).forEach((p, k) => { const n = splitName(p.name); out[k ? 'last name_8' : 'last name_7'] = n.last || n.first; out[k ? 'last name first and middle names Signature DateRow1_2' : 'last name first and middle names Signature Date TENANTSRow1'] = n.last ? n.first : ''; });
  }

  if (i.formId === 'gen-lease') {
    const people = tenant ? tenantPeople(tenant) : [];
    const ownerEmail = state.profile.email || state.profile.account?.email || '';
    const money = (c: number) => `$${ltbMoney(c)}`;
    const who = (k: string) => (d[k] ?? (['electricity', 'heat', 'water'].includes(k) ? 'landlord' : 'no'));
    const label: Record<string, string> = { electricity: 'Electricity', heat: 'Heat', water: 'Water', gas: 'Gas', ac: 'Air conditioning', storage: 'Storage', laundry: 'Laundry', guestParking: 'Guest parking' };
    const included = Object.keys(label).filter((k) => (['electricity', 'heat', 'water'].includes(k) ? who(k) === 'landlord' : who(k) !== 'no')).map((k) => label[k]);
    const tenantPays = ['electricity', 'heat', 'water'].filter((k) => who(k) === 'tenant').map((k) => label[k]);
    const pro = firstMonthProrated(lease);
    const prov = province(prop?.province ?? 'ON');
    const where = `${unitLabel ? `Unit ${unitLabel}, ` : ''}${addr.number} ${addr.name}, ${prop?.city ?? ''}, ${prop?.province ?? ''} ${prop?.postalCode ?? ''}`.replace(/\s+/g, ' ').trim();
    const paid: Record<string, string> = { etransfer: `Interac e-Transfer${ownerEmail ? ` to ${ownerEmail}` : ''}`, cheque: 'Cheque', cash: 'Cash', pad: 'Pre-authorized debit', other: 'As agreed' };
    Object.assign(out, {
      landlord, landlordAddress: mailing, landlordContact: [phone, ownerEmail].filter(Boolean).join(' · '),
      tenants: people.map((p) => p.name).join('\n'), rental: where, province: prov.name, law: `${prov.name}'s residential tenancy law`,
      start: lease.start, termType: d.termType === 'fixed' ? 'fixed' : 'monthly', termEnd: d.termType === 'fixed' ? d.termEnd ?? '' : '',
      rent: money(lease.rent), dueDay: String(lease.dueDay), paymentMethod: paid[lease.paymentMethod] ?? 'As agreed',
      firstMonth: pro ? `${money(pro.charge)} for ${pro.days} days (the rest of the first month)` : '',
      depositLabel: 'Security deposit', deposit: lease.lmrDeposit > 0 ? money(lease.lmrDeposit) : '',
      keyDeposit: Number(d.keyDeposit || 0) > 0 ? money(Math.round(Number(d.keyDeposit) * 100)) : '',
      parking: d.parkingDesc?.trim() ? `${d.parkingDesc.trim()}${Number(d.parkingRent || 0) > 0 ? `, ${money(Math.round(Number(d.parkingRent) * 100))} a month` : ''}` : '',
      included: [...included, d.utilNote?.trim()].filter(Boolean).join(', '), tenantPays: tenantPays.join(', '),
      smoking: d.smoking === 'rules' && d.smokingRules?.trim() ? d.smokingRules.trim() : 'No special rules (the law applies)',
      insurance: d.insurance === 'none' ? 'Not required' : 'The tenant must have tenant insurance',
      emailNotices: d.emailNotices === 'yes' ? 'Agreed: notices may be given by email' : 'Not agreed', extra: d.extra?.trim() ?? '',
    });
  }

  if (i.formId === 'on-n11') {
    const F = 'form1[0].#subform[0].', G = 'form1[0].#subform[2].';
    out[`${F}TO_TenameName[0]`] = names.join(' & ');
    out[`${F}From_LandlordName[0]`] = landlord;
    out[`${F}RentalUnitAddress[0]`] = unitLine;
    out[`${F}EndDate[0]`] = ltbDate(d.endDate);
    // The landlord's signature block (the second one); the tenant signs the first.
    out[`${G}RFirstName[1]`] = first;
    out[`${G}RLastName[1]`] = last;
    out[`${G}RDayPhone[1]`] = boxedPhone(phone);
    out[`${G}Signature[1]`] = landlord;
    out[`${G}SignDate[1]`] = served;
  }
  return out;
}

/** Who will move in (N12), in the form's order of boxes. */
export const REL = ['self', 'spouse', 'child', 'parent', 'spouseChild', 'spouseParent'] as const;
export const REL_LABEL: Record<(typeof REL)[number], { own: string; buyer: string }> = {
  self: { own: 'Me', buyer: 'The buyer' }, spouse: { own: 'My spouse', buyer: "The buyer's spouse" }, child: { own: 'My child', buyer: "The buyer's child" },
  parent: { own: 'My parent', buyer: "The buyer's parent" }, spouseChild: { own: "My spouse's child", buyer: "The buyer's spouse's child" }, spouseParent: { own: "My spouse's parent", buyer: "The buyer's spouse's parent" },
};
