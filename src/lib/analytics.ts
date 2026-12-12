// Google Analytics for the public website only (Overview, Features, About, Pricing, Contact, Security, the video):
// where visitors come from and which pages they read. Never loaded in the app, the tenant portal or private links.
// It is on only when the server sets GA_MEASUREMENT_ID, and off for browsers that send Global Privacy Control.

type Gtag = (...args: unknown[]) => void;
declare global { interface Window { dataLayer?: unknown[]; gtag?: Gtag } }

const gaId = () => document.querySelector<HTMLMetaElement>('meta[name="keyholder-ga"]')?.content ?? '';
const optedOut = () => (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
let started = '';
let last = '';

function start(): Gtag | null {
  const id = gaId();
  if (!/^G-[A-Z0-9]{4,15}$/.test(id) || optedOut()) return null;
  if (started !== id) {
    started = id;
    window.dataLayer = window.dataLayer || [];
    // gtag must push the arguments object itself, as Google's snippet does.
    window.gtag = function gtag() { window.dataLayer!.push(arguments); } as Gtag; // eslint-disable-line prefer-rest-params
    window.gtag('js', new Date());
    window.gtag('config', id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(s);
  }
  return window.gtag ?? null;
}

/** A website page was shown (called on each page change of the public website). */
export function sitePageView(path: string, title = document.title) {
  if (path === last) return;
  const g = start();
  if (!g) return;
  last = path;
  g('event', 'page_view', { page_path: path, page_location: location.origin + path, page_title: title });
}

/** A landlord created an account (no name or email is sent). Only counted if analytics already started on the website. */
export function siteSignUp(method: 'email') {
  if (started && window.gtag) window.gtag('event', 'sign_up', { method });
}
