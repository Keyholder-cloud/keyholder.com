// Google Analytics: where visitors come from, what they read on the website, how they sign up, and which
// features landlords use in the app (event names only, such as "receipt_sent").
// Never sent: names, emails, addresses, amounts, tenant or property details, or the app's page addresses.
// On only when the server sets GA_MEASUREMENT_ID; off for browsers that send Global Privacy Control, for the
// demo and for the Keyholder team's own accounts.

type Gtag = (...args: unknown[]) => void;
declare global { interface Window { dataLayer?: unknown[]; gtag?: Gtag } }
type Params = Record<string, string | number | boolean | undefined>;

const gaId = () => document.querySelector<HTMLMetaElement>('meta[name="keyholder-ga"]')?.content ?? '';
const optedOut = () => (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
let started = '';
let last = '';
let excluded = false;
let userProps: Params = {};

function start(): Gtag | null {
  const id = gaId();
  if (!/^G-[A-Z0-9]{4,15}$/.test(id) || optedOut() || excluded) return null;
  if (started !== id) {
    started = id;
    window.dataLayer = window.dataLayer || [];
    // gtag must push the arguments object itself, as Google's snippet does.
    window.gtag = function gtag() { window.dataLayer!.push(arguments); } as Gtag; // eslint-disable-line prefer-rest-params
    window.gtag('js', new Date());
    window.gtag('config', id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
    if (Object.keys(userProps).length) window.gtag('set', 'user_properties', userProps);
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(s);
  }
  return window.gtag ?? null;
}

/** The real address with its query (?utm_source=…, gclid) kept, so ad campaigns are credited; the page is the hash route. */
const location_ = (path: string) => location.origin + path + location.search;

/** A website page was shown (called on each page change of the public website). */
export function sitePageView(path: string, title = document.title) {
  if (path === last) return;
  const g = start();
  if (!g) return;
  last = path;
  g('event', 'page_view', { page_path: path, page_location: location_(path), page_title: title });
}

/** Any other event. Parameter values must never hold personal details. */
export function track(name: string, params: Params = {}) {
  const g = start();
  if (g) g('event', name, params);
}

/** A landlord created an account (no name or email is sent). */
export function siteSignUp(method: 'email' | 'google') { track('sign_up', { method }); }

/** Who is using the app, in broad groups only; the demo and the Keyholder team are never counted. */
export function setAnalyticsContext(ctx: { excluded: boolean; plan?: string; unitsBand?: string; province?: string }) {
  excluded = ctx.excluded;
  const next: Params = { plan_by_size: ctx.plan, units_band: ctx.unitsBand, province: ctx.province };
  if (JSON.stringify(next) === JSON.stringify(userProps)) return;
  userProps = next;
  if (started && window.gtag && !excluded) window.gtag('set', 'user_properties', userProps);
}

export const unitsBand = (n: number) => (n <= 0 ? '0' : n <= 2 ? '1-2' : n <= 5 ? '3-5' : n <= 10 ? '6-10' : n <= 25 ? '11-25' : '26+');

/** Where on the page a click happened: the nearest section's id, else the page. */
export const spot = (el: Element | null, fallback = 'page') => el?.closest('section[id], [data-spot]')?.getAttribute('data-spot') || el?.closest('section[id]')?.id || fallback;

/** Video starts, quarter marks and completion for a <video> element. */
export function watchVideo(v: HTMLVideoElement | null, name: string) {
  if (!v || v.dataset.tracked) return;
  v.dataset.tracked = '1';
  const hit = new Set<number>();
  v.addEventListener('play', () => { if (!hit.has(0)) { hit.add(0); track('video_start', { video_title: name }); } });
  v.addEventListener('timeupdate', () => {
    if (!v.duration) return;
    const pct = (v.currentTime / v.duration) * 100;
    for (const m of [25, 50, 75]) if (pct >= m && !hit.has(m)) { hit.add(m); track('video_progress', { video_title: name, video_percent: m }); }
  });
  v.addEventListener('ended', () => { if (!hit.has(100)) { hit.add(100); track('video_complete', { video_title: name }); } });
}

// ---- Features used in the app: store action → event name (only the first argument's shape is read, never its contents)
export const ACTION_EVENTS: Record<string, string> = {
  completeSignup: 'onboarding_complete',
  saveProperty: 'property_saved', saveUnit: 'unit_saved', importPortfolio: 'spreadsheet_imported',
  addTenancy: 'tenant_added', saveListing: 'listing_saved', sendApplicationLink: 'application_link_shared', acceptApplicant: 'applicant_accepted',
  logPayment: 'rent_marked_paid', logIncome: 'other_income_added', resendReceipt: 'receipt_resent', sendPaidUpReceipt: 'paid_up_receipt_sent',
  sendReminder: 'reminder_sent', sendVisitNotice: 'visit_notice_sent', sendTenantMessage: 'tenant_message_sent', markBillPaid: 'bill_marked_paid',
  connectBank: 'bank_connected', confirmMatch: 'bank_match_confirmed', importStatement: 'statement_imported',
  saveExpense: 'expense_saved', fileBankExpense: 'bank_expense_filed',
  markLeaseSent: 'lease_sent', markLeaseSigned: 'lease_signed', signLeaseInPerson: 'lease_signed',
  saveInspection: 'inspection_saved', markInspectionSent: 'inspection_sent',
  serveNotice: 'notice_served', markNoticeEmailed: 'notice_emailed',
  addRepair: 'repair_added', scheduleRepair: 'repair_scheduled', finishRepair: 'repair_finished', saveContractor: 'contractor_saved',
  setInsurance: 'insurance_saved', saveMortgage: 'mortgage_saved', addValuation: 'valuation_added',
};

/** Wraps the store's actions so each one listed above also sends its event. */
export function withTracking<T extends Record<string, unknown>>(actions: T, extra: (name: string, args: unknown[]) => Params = () => ({})): T {
  const out: Record<string, unknown> = { ...actions };
  for (const [name, ev] of Object.entries(ACTION_EVENTS)) {
    const fn = actions[name];
    if (typeof fn !== 'function') continue;
    out[name] = (...args: unknown[]) => {
      const r = (fn as (...a: unknown[]) => unknown)(...args);
      try { track(ev, extra(name, args)); } catch { /* analytics never breaks the app */ }
      return r;
    };
  }
  return out as T;
}
