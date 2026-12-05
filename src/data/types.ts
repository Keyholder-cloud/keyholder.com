import type { ReceiptPdfData } from '../lib/receiptPdf';
// Core entities (PRD section 8.1). Money is always integer cents; dates are ISO strings (YYYY-MM-DD).
// Fields marked P2 / P3 are only shown in the UI once that phase is enabled, but live on the same
// entities so data entered in an earlier phase carries forward untouched.

export type ID = string;
export type Cents = number;
export type ISODate = string; // YYYY-MM-DD
export type Period = string; // YYYY-MM

export type Phase = 1 | 2 | 3;

export type Province =
  | 'ON' | 'BC' | 'AB' | 'QC' | 'MB' | 'SK' | 'NS' | 'NB' | 'NL' | 'PE' | 'YT' | 'NT' | 'NU';

export type SetupKind = 'single' | 'part-home' | 'few' | 'many';
export type RentMethod = 'etransfer' | 'cheque' | 'cash' | 'mix';
export type Tone = 'gentle' | 'standard' | 'firm';
export type Goal = 'no-chasing' | 'makes-money' | 'fill-unit' | 'tax-ready';
/** How Keyholder learns rent has arrived: the owner marks it, or a connected bank is checked every few hours. */
export type RentArrival = 'manual' | 'bank';

export interface Profile {
  onboarded: boolean;
  name: string;
  email: string;
  /** Optional: shown on receipts and letters. */
  phone?: string;
  /** Where tenants can write to the landlord (asked for on the official rent increase notices, N1 and N2). */
  mailingAddress?: string;
  province: Province;
  city: string;
  setup: SetupKind;
  rentMethod: RentMethod;
  dreads: string[];
  taxWorries: string[];
  goal: Goal;
  rentArrival: RentArrival;
  reminderTone: Tone;
  graceDays: number;
  /** Trust ramp (PRD 3.2): co-pilot until the owner opts in to automatic receipts and reminders. */
  autoSend: boolean;
  approvedUnchanged: number;
  autoSendOffered: boolean;
  forwardingAddress: string;
  phase: Phase;
  theme: 'system' | 'light' | 'dark';
  paperGrain: boolean;
  /** Withdrawals the owner has filed before: payer → property and type, so future ones file themselves. */
  vendorRules?: Record<string, { propertyId: string; category: ExpenseCategory }>;
  /** Senders whose deposits are not rent (the owner said so once): never asked about again. */
  notRentPayers?: string[];
  /** Senders whose deposits were filed as other income (a bill share…), and as what: suggested next time. */
  incomePayers?: Record<string, { kind: IncomeKind; leaseId?: ID }>;
  /** Vendors whose payments are personal, not a rental cost: never asked about again. */
  personalVendors?: string[];
  /** Showing the sample properties (demo). */
  sample?: boolean;
  tourDone?: boolean;
  /** Account (Stage 1: simulated). 'demo' (test / test) opens the sample properties; 'admin' (admin / admin) the support dashboard. */
  account?: { provider: 'google' | 'email' | 'demo' | 'admin'; email: string; name: string; signedIn: boolean; created: ISODate };
  /** Email me on rent day and once a month (preview only: nothing is sent). */
  emailUpdates?: boolean;
  /** Today's visit and the one before, for "Since your last visit". */
  lastVisit?: ISODate;
  prevVisit?: ISODate;
}

export type PropertyType = 'house' | 'duplex' | 'triplex' | 'condo' | 'townhouse' | 'other';

export interface Property {
  id: ID;
  nickname: string;
  address: string;
  city: string;
  province: Province;
  postalCode?: string;
  /** Map position (from the address lookup). Only cities, never exact positions, leave the landlord's account. */
  geo?: { lat: number; lng: number };
  type: PropertyType;
  /**
   * The day this property's money is kept in Keyholder for taxes: from then on, rent, expenses and mortgage
   * payments should all be recorded (missing ones are flagged). Not set: January 1 of the tax year.
   */
  recordsFrom?: ISODate;
  /** Share of the property that is rented out, 0–100 (PS-5). 100 when the owner lives elsewhere. */
  rentalSharePct: number;
  ownerOccupied: boolean;
  ownershipPct: number;
  // P2 — valuation inputs
  purchaseDate?: ISODate;
  purchasePrice?: Cents;
  /** P2 simple mortgage inputs; replaced by the full mortgage record once phase 3 is on. */
  approxMortgageBalance?: Cents;
  approxMortgagePayment?: Cents; // monthly
  // P3 — purchase details and carrying costs
  closingCosts?: Cents;
  landTransferTax?: Cents;
  improvementsAtPurchase?: Cents;
  landValuePct?: number; // share of price that is land (not depreciable)
  annualPropertyTax?: Cents;
  /** Past yearly property tax amounts, each from a date (the latest one is annualPropertyTax). */
  propertyTaxHistory?: { from: ISODate; annual: Cents }[];
  annualInsurance?: Cents;
  claimCCA: boolean;
  /** Owner said there is no mortgage (counts as mortgage details for Gold). */
  mortgageFree?: boolean;
  archived?: boolean;
  /** Archived: the day it was sold or stopped being rented, and why. Its records stay (taxes count it until then). */
  archivedOn?: ISODate;
  archivedReason?: 'sold' | 'not-rented';
}

export type UnitStatus = 'occupied' | 'vacant' | 'notice';

export interface Unit {
  id: ID;
  propertyId: ID;
  label: string; // "A", "Basement", "Upper"
  rent: Cents;
  bedrooms: number;
  utilitiesIncluded: string[];
  status: UnitStatus;
  /** 'whole' (default): one lease, shared by everyone on it. 'room': each room has its own tenant, lease and rent. */
  rentedBy?: 'whole' | 'room';
  /** Rooms for rent, when rented by the room. For those units `rent` is the usual rent for one room. */
  rooms?: number;
}

/** One person on a lease or an application, with their own contact details. */
export interface Person {
  name: string;
  email: string;
  phone: string;
}

export type NoticeMethod = 'email' | 'hand' | 'mail';

export interface Tenant {
  id: ID;
  unitId: ID;
  /** Everyone on the lease. Kept in step with `people`; email and phone are the first person's. */
  names: string[];
  email: string;
  phone: string;
  /** Everyone on the lease with their own email and phone. Receipts and reminders go to all of them. */
  people?: Person[];
  noticeMethod: NoticeMethod;
  emailConsent: boolean;
  emailConsentDate?: ISODate;
  /** Payer names learned from confirmed matches (BK-4). */
  aliases: string[];
  remindersPaused?: string; // reason
  movedOut?: ISODate;
  /** Tenant insurance on file (uploaded by the tenant in their portal, or by the landlord). */
  insurance?: TenantInsurance;
}

/** A copy of the tenant's insurance (photo or PDF in doc_files) and when it ends. */
export interface TenantInsurance { fileId: string; fileName: string; expires: ISODate; insurer?: string; uploadedAt: string; by: string }

// ---- Repair requests (sent by tenants from their portal) ----
export type RepairUrgency = 'urgent' | 'soon' | 'whenever';
export type RepairStatus = 'new' | 'scheduled' | 'done' | 'declined';
/** One dated line in a repair's record: reported, responded, notice given, fixed, invoice… */
export interface RepairEvent { at: string; what: 'reported' | 'responded' | 'scheduled' | 'job-sent' | 'notice' | 'fixed' | 'invoice' | 'declined' | 'tenant-told' | 'note'; text: string }
export interface Repair {
  id: ID;
  tenantId: ID;
  leaseId: ID;
  unitId: ID;
  /** What is wrong, in a few words, and the tenant's description. */
  title: string;
  details: string;
  /** Room or area: "Kitchen", "Bathroom"… */
  area: string;
  /** Photos (doc_files ids). */
  photos: string[];
  urgency: RepairUrgency;
  /** The tenant agrees someone can come in when they are not home. */
  enterOk: boolean;
  /** When the tenant is usually home, in their words. */
  availability: string;
  /** Who sent it (the person on the lease) and their email. */
  by: string;
  byEmail?: string;
  createdAt: string;
  status: RepairStatus;
  contractorId?: ID;
  scheduledOn?: ISODate;
  scheduledTime?: string;
  /** The notice of entry sent for this repair (visits). */
  visitId?: ID;
  doneOn?: ISODate;
  cost?: Cents;
  invoiceFileId?: string;
  /** Repair (a current expense) or upgrade (a capital improvement, with its CCA class). */
  work?: 'repair' | 'upgrade';
  expenseId?: ID;
  declinedReason?: string;
  history: RepairEvent[];
}

/** Someone the landlord trusts to do the work. Contacted by email only. */
export interface Contractor { id: ID; name: string; company?: string; trade: string; email: string; phone?: string; notes?: string }

export type PayMethod = 'etransfer' | 'cheque' | 'cash' | 'direct-deposit' | 'other';

/** A fixed monthly charge on a lease: what it is for ("Utilities"), its kind (for Bills and taxes), and how much. */
export interface LeaseCharge { id: ID; label: string; kind: IncomeKind; amount: Cents; /** First month it applies (YYYY-MM); none: every month of the lease. */ from?: Period }

export interface Lease {
  /** The landlord chose to skip these steps for this tenancy (Home's ⋯ menu). */
  skipLease?: boolean;
  skipInspection?: boolean;
  skipPortal?: boolean;
  /** The day the tenants were invited to their tenant portal (the move-in step is then done). */
  portalInvited?: ISODate;
  id: ID;
  unitId: ID;
  tenantId: ID;
  start: ISODate;
  end?: ISODate;
  rent: Cents;
  dueDay: number;
  paymentMethod: PayMethod;
  lmrDeposit: Cents;
  depositReturned?: boolean;
  utilities: string;
  /**
   * Fixed monthly charges paid with the rent (utilities, parking…). The amount due each month is rent plus these
   * (in Ontario a fixed charge in the lease is part of the rent); payments go to rent first, then to these, in order.
   */
  charges?: LeaseCharge[];
  parking: boolean;
  pets: boolean;
  emailNoticeConsent: boolean;
  /** Units rented by the room: which room this lease is for, e.g. "Room 2". */
  room?: string;
  /**
   * A tenancy older than Keyholder: rent counts as paid up to and including this month (YYYY-MM), from the
   * landlord's answer to "Is this tenant in good standing? When was the last rent they paid?".
   */
  paidThrough?: Period;
  /** The landlord answered that question (also when they said the rent really is owed). */
  standingChecked?: boolean;
}

export type PaymentSource = 'manual' | 'bank' | 'email' | 'statement';

export interface Payment {
  id: ID;
  leaseId: ID;
  date: ISODate;
  amount: Cents;
  method: PayMethod;
  period: Period;
  source: PaymentSource;
  note?: string;
  voided?: boolean;
  createdAt: string;
}

/**
 * Money in that is not rent: a tenant's share of a bill, parking, laundry, storage, a late fee, or anything else.
 * Kept apart from rent payments so the rent ledger (and late-rent steps) never count it; it does count as income.
 */
/** 'deposit': last month's rent paid in advance (held, not this year's income until it is used for the last month). */
export type IncomeKind = 'bill' | 'parking' | 'laundry' | 'storage' | 'late-fee' | 'other' | 'deposit';
export interface Income {
  id: ID;
  kind: IncomeKind;
  /** What it was for, in a few words: "Enbridge Gas, November", "Parking spot". */
  label: string;
  amount: Cents;
  date: ISODate;
  method: PayMethod;
  propertyId?: ID;
  /** Who paid (a tenant's lease), when it was a tenant: then a receipt can be sent. */
  leaseId?: ID;
  /** For a bill share: the bill (an expense) it covers. */
  expenseId?: ID;
  /** A bill sent to the tenant (an outstanding balance notice) that this payment pays. */
  billMessageId?: ID;
  /** A copy of the bill (photo or PDF), kept with the income and sent with the tenant's receipt. */
  fileId?: string;
  /** Moved from a rent payment that was more than the rent (the overpayment was for this bill). */
  fromPaymentId?: ID;
  /** Several payments toward one bill (separate transfers): all share the id of the one that holds the receipt. */
  groupId?: ID;
  source: 'manual' | 'bank' | 'statement';
  txnId?: ID;
  note?: string;
  voided?: boolean;
  createdAt: string;
}

export type ReceiptStatus = 'draft' | 'sent' | 'superseded';

export interface Receipt {
  id: ID;
  number: number;
  /** The rent payment this receipt is for ('' for other income). */
  paymentId: ID;
  /** Other income (a bill share, parking…) this receipt is for, instead of rent. */
  incomeId?: ID;
  status: ReceiptStatus;
  createdAt: string;
  sentAt?: string;
  supersedes?: ID;
  note?: string;
  /** What the receipt said when it was sent (a few lines of text, no PDF): it can be shown and sent again even if its payment is later removed. */
  snapshot?: ReceiptPdfData;
}

/** Any Canadian bank or credit union the bank-data provider supports. */
export type BankName = string;

export interface BankConnection {
  id: ID;
  bank: BankName;
  accountMask: string;
  status: 'connected' | 'needs-reauth';
  lastSync: string;
  /** Set for a real connection through Plaid (live site). Without it, a connection on the live site is a practice one. */
  via?: 'plaid';
}

export type TxnStatus = 'new' | 'matched' | 'suggested' | 'ignored' | 'expense' | 'mortgage';

export interface BankTxn {
  id: ID;
  source: 'bank' | 'email' | 'statement';
  /** From an uploaded statement: which one. */
  statementId?: ID;
  date: ISODate;
  amount: Cents; // positive = deposit, negative = withdrawal
  payer: string;
  memo: string;
  status: TxnStatus;
  bankId?: ID;
  paymentId?: ID;
  /** Filed as other income (a bill share, parking…). */
  incomeId?: ID;
  expenseId?: ID;
  mortgageId?: ID;
  /** Looked at once by the app when it arrived from the bank (matched to rent, or filed by a vendor rule). */
  checked?: boolean;
  suggestion?: { leaseId: ID; period: Period; confidence: 'high' | 'medium' | 'low'; reasons: string[] };
}

export type ExpenseCategory =
  | 'repairs' | 'utilities' | 'insurance' | 'property-tax' | 'interest' | 'advertising'
  | 'professional' | 'management' | 'office' | 'travel' | 'vehicle' | 'supplies' | 'other';

export type CCAClass = '1' | '8' | '10' | '13' | '50';

export interface Expense {
  id: ID;
  propertyId: ID;
  unitId?: ID;
  date: ISODate;
  amount: Cents;
  vendor: string;
  category: ExpenseCategory;
  kind: 'current' | 'capital';
  /** Shared costs are split by the rental share; direct costs count 100% (PS-6). */
  scope: 'shared' | 'direct' | 'personal';
  receiptImage?: string; // data URL (stage 1 only)
  /** A receipt kept as a file (PDF or Excel) instead of a photo. */
  receiptFile?: { id: string; name: string };
  /** Paid in cash with no store receipt: the expense itself is the record (date, who, what, how much). */
  cashNoReceipt?: boolean;
  note?: string;
  ccaClass?: CCAClass; // P3, capital items
  recurring?: boolean;
  createdAt: string;
}

/** 'balance': what is still owing after a partial payment; 'note': any other message the landlord writes. */
export type MessageKind = 'receipt' | 'reminder' | 'visit' | 'balance' | 'note';

/** A bill sent with an outstanding balance notice: what is owed (rent shortfalls and other charges), by when, and how to pay. */
export interface Bill {
  number: string;
  lines: { label: string; amount: Cents }[];
  payBy: ISODate;
  howToPay: string;
  /** What the bill covers, e.g. Oct 1 – Nov 30 (a utility's billing period). */
  period?: { from: ISODate; to: ISODate };
  /** A copy of the original bill (photo, PDF or Excel), sent with it. */
  file?: { id: string; name: string };
  /** What has been paid toward it (income records), and when it was last paid. */
  paid?: { amount: Cents; incomeIds: ID[]; at: string };
}

export interface Message {
  id: ID;
  kind: MessageKind;
  /** Payment requests: the bill (sent as a PDF the tenant can pay from). */
  bill?: Bill;
  tenantId: ID;
  leaseId: ID;
  period?: Period;
  receiptId?: ID;
  tone?: Tone;
  subject: string;
  body: string;
  status: 'draft' | 'sent' | 'cancelled';
  edited: boolean;
  /** false: no copy to the landlord on this one (a visit notice to several leases copies the landlord once). */
  ccLandlord?: boolean;
  createdAt: string;
  sentAt?: string;
}

// ---- Phase 2 ----
/** Keyholder uses only what the landlord enters (purchase, owner, assessment); the others are from earlier versions and ignored. */
export type ValuationSource = 'purchase' | 'owner' | 'index' | 'comparables' | 'assessment' | 'avm';

export interface Valuation {
  id: ID;
  propertyId: ID;
  date: ISODate;
  source: ValuationSource;
  low: Cents;
  likely: Cents;
  high: Cents;
  confidence: 'low' | 'medium' | 'high';
  note?: string;
}

export interface Comparable {
  id: ID;
  propertyId: ID;
  address: string;
  saleDate: ISODate;
  price: Cents;
  bedrooms: number;
  similarity: 'less' | 'similar' | 'more'; // compared with the subject property
}

// ---- Phase 3 ----
export type MortgageFrequency = 'monthly' | 'semi-monthly' | 'biweekly' | 'weekly';

export interface Mortgage {
  id: ID;
  propertyId: ID;
  lender: string;
  principal: Cents; // amount borrowed at startDate
  startDate: ISODate;
  ratePct: number; // nominal annual, compounded semi-annually (Canadian fixed-rate convention)
  amortYears: number;
  termEnd: ISODate;
  frequency: MortgageFrequency;
  /** Optional override when the lender's payment differs from the computed one. */
  paymentOverride?: Cents;
  rateType?: 'fixed' | 'variable';
  /** Accelerated bi-weekly/weekly: half or a quarter of the monthly payment. */
  accelerated?: boolean;
  termYears?: number;
  /** The mortgage when first taken out (history only). */
  originalAmount?: Cents;
  originalDate?: ISODate;
  insurer?: string; // CMHC, Sagen, Canada Guaranty, none
  /** Extra payments that go straight to principal. */
  prepayments?: { date: ISODate; amount: Cents }[];
  /** Property tax the lender collects with each payment (on top of the mortgage payment). None: paid to the city. */
  taxWithPayment?: Cents;
  /**
   * Changes from a date (a renewal, a new variable rate, a new tax amount): payments from that date use them;
   * earlier payments keep what they were.
   */
  changes?: MortgageChange[];
}
export interface MortgageChange {
  from: ISODate;
  /** The new mortgage payment (interest and principal). None: worked out from the new rate. */
  payment?: Cents;
  ratePct?: number;
  termEnd?: ISODate;
  /** The new property tax amount in each payment (0: no longer paid through the mortgage). */
  taxWithPayment?: Cents;
  note?: string;
}

// ---- Finding a tenant (RA-1 – RA-9) ----
export interface Listing {
  unitId: ID;
  askingRent: Cents;
  available: ISODate;
  notes: string;
  vacantSince: ISODate;
  /** Public link slug for the application form. */
  slug: string;
}

export type ApplicantStatus = 'new' | 'shortlisted' | 'declined' | 'offered' | 'accepted';

/** One person on an application, with their own contact details, job and income. */
/** A co-applicant's own documents, sent from their private link (files kept on the server, for the landlord only). */
export interface PersonDocs {
  ids: { type: string; fileId: string }[];
  creditScore: number;
  creditSource: string;
  creditReportFileId?: string;
  payStubs: { fileId: string; name: string }[];
  at: string;
}

export interface ApplicantPerson extends Person {
  employer: string;
  jobTitle?: string;
  monthlyIncome: Cents;
  /** Co-applicants (everyone after the first): their documents once sent, and when they were last asked. */
  docs?: PersonDocs;
  asked?: string;
}

export interface Applicant {
  id: ID;
  /** Two pieces of government photo ID (the files are kept on the server, shown only to the landlord). */
  ids?: { type: string; fileId: string }[];
  /** The credit score the applicant gave (from a soft check) and where it is from; a credit report file, if added. */
  creditScore?: number;
  creditSource?: string;
  creditReportFileId?: string;
  /** The first applicant's pay stubs (at least the last 3 months). */
  payStubs?: { fileId: string; name: string }[];
  unitId: ID;
  names: string[];
  email: string;
  phone: string;
  submitted: ISODate;
  moveIn: ISODate;
  currentAddress: string;
  yearsAtAddress: number;
  employer: string;
  monthlyIncome: Cents;
  references: string;
  pets: boolean;
  notes: string;
  status: ApplicantStatus;
  // Fuller application (all optional so older records still load)
  occupants?: number;
  emergencyContact?: string;
  currentRent?: Cents;
  landlordName?: string;
  landlordPhone?: string;
  reasonLeaving?: string;
  previousAddress?: string;
  previousYears?: number;
  jobTitle?: string;
  employedYears?: number;
  employerContact?: string;
  otherIncome?: Cents;
  otherIncomeSource?: string;
  leaseTerm?: string;
  vehicles?: number;
  smoking?: boolean;
  creditConsent?: boolean;
  documents?: string[];
  /**
   * Everyone applying together (a couple or roommates sharing one lease), each with their own job and income.
   * `names`, `email`, `phone`, `employer` and `monthlyIncome` hold the totals and the first person's contact.
   */
  people?: ApplicantPerson[];
  /** The owner's own assessment. */
  assessment?: { landlordRef?: boolean; employerRef?: boolean; idSeen?: boolean; creditChecked?: boolean; creditScore?: number; docsReceived?: boolean; rating?: number; notes?: string };
}

/** Hide or ignore a to-do. Key = card id + step id, so the next step still appears. */
export interface TodoPref { hiddenUntil?: ISODate; ignored?: boolean }

// ---- Forms and notices (any province) ----
export type NoticeStatus = 'served' | 'voided-by-payment' | 'filed' | 'signed' | 'sent';

export interface Notice {
  id: ID;
  /** Form in the registry (src/lib/forms.ts). */
  formId: string;
  /** Short code shown to people, e.g. "N4", "RTB-30". */
  kind: string;
  leaseId: ID;
  tenantId: ID;
  createdAt: string;
  arrears: Cents;
  periods: Period[];
  serveMethod: 'email' | 'hand' | 'mail' | 'mail-slot' | 'signed';
  servedOn?: ISODate;
  servedBy?: string;
  terminationDate?: ISODate;
  status: NoticeStatus;
  /** Form-specific answers (new rent, reason, who moves in, inspection notes…). */
  details?: Record<string, string>;
  /** Ontario's official LTB form: exactly what was filled in (by the PDF's own field names), so the served form can be
   *  downloaded again at any time, word for word. */
  official?: { version: string; values: Record<string, string | true | { radio: string }> };
  /** When the official form was emailed to the tenant(s). */
  emailedAt?: string;
  /** A lease: the day the tenant signed it and gave it back (status 'signed'); until then it is 'sent'. */
  tenantSignedOn?: ISODate;
  /** A move-in or move-out inspection report. */
  inspection?: Inspection;
  /** A lease signed in Keyholder: the landlord, then each tenant through their own secure link. */
  signing?: Signing;
}

export type Condition = 'Good' | 'Fair' | 'Damaged';
export interface InspectionRoom {
  name: string;
  condition: Condition;
  /** What is wrong (asked for Fair or Damaged). */
  note?: string;
  /** Photos: file ids on the live site (a small picture, data:…, in the browser-only sample). */
  photos?: string[];
}
export interface InspectionDispute { id: ID; room: string; text: string; by: string; at: string }
export interface Inspection {
  moveType: 'Move-in' | 'Move-out';
  date: ISODate;
  /** Who was there: the landlord, tenants, anyone else. */
  present: string[];
  rooms: InspectionRoom[];
  /** The last day the tenant can disagree with the report. */
  disputeBy: ISODate;
  /** When the report was emailed to the tenants (with a copy to the landlord), and to whom. */
  sentAt?: string;
  sentTo?: string[];
  /** What the tenants disagreed with (added by the server when they send it). */
  disputes?: InspectionDispute[];
}
export interface Signature {
  name: string;
  /** Typed (shown in a handwriting font), drawn, or a picture of it uploaded. */
  how: 'type' | 'draw' | 'upload';
  at: string;
  /** The signature picture (drawn or uploaded). */
  fileId?: string;
  /** Where a tenant signed from (their own link): kept for the signing record. */
  ip?: string;
}
export interface Signing {
  landlord?: Signature;
  tenants: { name: string; email?: string; signed?: Signature }[];
  /** When the signing links went to the tenants. */
  sentAt?: string;
  /** Everyone has signed: the signed lease went to all. */
  completedAt?: string;
}

export interface AuditEntry {
  id: ID;
  at: string;
  action: string;
  detail: string;
}

export interface AppState {
  version: number;
  /**
   * Changes when the server resets this data (Start fresh). A device holding an older copy cannot save it back:
   * the server answers with its own copy, which the device then uses.
   */
  epoch?: string;
  profile: Profile;
  properties: Property[];
  units: Unit[];
  tenants: Tenant[];
  leases: Lease[];
  payments: Payment[];
  receipts: Receipt[];
  messages: Message[];
  /** Every connected bank or credit union (view-only). */
  banks: BankConnection[];
  txns: BankTxn[];
  expenses: Expense[];
  valuations: Valuation[];
  comparables: Comparable[];
  mortgages: Mortgage[];
  listings: Listing[];
  applicants: Applicant[];
  notices: Notice[];
  /** Notices of a visit (inspection, maintenance…) sent to everyone in a unit. */
  visits?: VisitNotice[];
  todoPrefs: Record<string, TodoPref>;
  /** Bank and card statements the owner uploaded (their lines are in txns, with statementId). */
  statements?: StatementFile[];
  /** Money in that is not rent (bill shares, parking, laundry…). */
  income?: Income[];
  /** Repair requests from tenants, and the contractors the landlord trusts. */
  repairs?: Repair[];
  contractors?: Contractor[];
  audit: AuditEntry[];
}

/** An uploaded bank or credit card statement: what it covers (for the months-covered check) and how it was read. */
export interface StatementFile {
  id: ID;
  name: string;
  bank: string;
  account?: string;
  kind: 'bank' | 'card';
  format: string;
  from: ISODate;
  to: ISODate;
  lines: number;
  /** 'balanced': the lines add up to the statement's own balances. */
  check: 'balanced' | 'mismatch' | 'unchecked';
  importedAt: string;
}

/** A notice of entry sent to every tenant in a unit (the landlord copied). */
export interface VisitNotice {
  id: ID;
  unitId: ID;
  date: ISODate;
  time: string; // "14:30"
  kind: string; // Inspection, Maintenance or repair…
  /** Less than 24 hours' notice: why (Emergency, Urgent repair, The tenant agreed). */
  urgency?: string;
  notes?: string;
  sentAt: string;
  /** Who it went to (names), and the messages sent. */
  to: string[];
  messageIds: ID[];
}
