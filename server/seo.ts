import { createHash } from 'node:crypto';
import { FOUNDER } from './founder';

// What search engines see: robots.txt, the sitemap, and for each public website page its own title,
// description, canonical link and plain text in the HTML (React replaces that text when the page loads).
// Everything else (the app, sign-in, private links, unknown paths, the onrender.com address) is noindex.

export type SeoPage = { path: string; title: string; desc: string; h1: string; text: string[]; tool?: string };

const links: [string, string][] = [
  ['/', 'Overview'], ['/welcome/features', 'Features'], ['/welcome/about', 'About'],
  ['/welcome/pricing', 'Pricing'], ['/welcome/contact', 'Contact'], ['/tools', 'Free calculators'],
  ['/tools/rental-property-calculator', 'Rental property calculator'], ['/tools/fixed-vs-variable-mortgage', 'Fixed vs variable mortgage'], ['/tools/closing-costs-calculator', 'Closing costs calculator'], ['/welcome/security', 'Security & privacy'], ['/watch', 'Video'],
];

export const SEO_PAGES: SeoPage[] = [
  {
    path: '/',
    title: 'Keyholder · Property management software for Canadian landlords',
    desc: 'Simple property management software, free for your first 2 units. Canadian landlords and self-managing owners track rent and expenses, send PDF rent receipts, screen tenants, write notices and get their taxes ready.',
    h1: 'Manage your rental property with ease',
    text: [
      'Property management for landlords who manage their own rentals: track every expense and income, send rent receipts, screen tenants, write notices and get your taxes ready.',
      'Free for your first 2 units. No credit card required.',
      'Made for Canadian landlords: leases, inspections, official forms such as the Ontario N4 and N12, a free tenant portal for rent receipts and repair requests, and a tax summary for your T776.',
    ],
  },
  {
    path: '/welcome/features',
    title: 'Property management features · Keyholder',
    desc: 'Property management tools for landlords: rent tracking, PDF rent receipts, tenant screening, leases with e-signing, inspections, official notices, repairs, a free tenant portal and tax reports for Canadian landlords.',
    h1: 'Everything a landlord does, in one place',
    text: [
      'Track expenses, send receipts, screen tenants, write notices and get your taxes ready.',
      'Rent and receipts: mark rent paid or match it from your bank, and send a PDF receipt in one tap.',
      'Tenants: a public application form, co-applicants, leases signed online and move-in inspections with photos.',
      'Tenant portal: tenants see their rent, receipts and documents and ask for repairs, free and without a password.',
      'Taxes: expenses by category, capital improvements kept apart, and a year-end summary for your accountant.',
    ],
  },
  {
    path: '/welcome/about',
    title: 'About · Keyholder',
    desc: 'Keyholder is made for Canadian landlords, province by province: rent, receipts and taxes kept in order, with the right forms for where your rental is.',
    h1: 'Made for Canadian landlords, province by province',
    text: ['Rent, receipts and taxes kept in order, with the right forms for where your rental is.'],
  },
  {
    path: '/welcome/pricing',
    title: 'Pricing · Keyholder',
    desc: 'Free for 1 property and 2 units. Plus is $10 a month for up to 10 units. Pro is $15 a month for unlimited units and bank connection.',
    h1: 'Simple pricing. Free to start.',
    text: [
      'Free for your first 2 units. Pay only when you grow, and never without agreeing first.',
      'Free: 1 property, 2 units. Plus: $10 a month, up to 10 units. Pro: $15 a month, unlimited units and bank connection.',
    ],
  },
  {
    path: '/welcome/contact',
    title: 'Contact · Keyholder',
    desc: 'Questions about Keyholder, your plan, or something not working: send us a note and a person replies by email.',
    h1: 'Talk to a person. We reply by email.',
    text: ['Questions about Keyholder, your plan, or something not working: send us a note.'],
  },
  {
    path: '/welcome/security',
    title: 'Security & privacy · Keyholder',
    desc: 'How Keyholder keeps landlord and tenant information safe, and what we do and do not do with it.',
    h1: 'Security & privacy',
    text: ['How Keyholder keeps your information and your tenants’ information safe.'],
  },
  // ---- Free calculators (keyholder.cloud/tools) ----
  {
    path: '/tools',
    title: 'Free real estate calculators for Canadian buyers and investors · Keyholder',
    desc: 'Free Canadian calculators: should you buy that rental property, fixed or variable mortgage with today’s Bank of Canada rates, and closing costs with land transfer tax and CMHC insurance.',
    h1: 'Free calculators for buying a home or a rental in Canada',
    text: [
      'Rental property calculator: cash flow, cap rate, cash-on-cash return, break-even rent and a 10-year projection.',
      'Fixed vs variable mortgage: total interest over the term if rates fall, stay the same or rise, with today’s prime and posted rates from the Bank of Canada.',
      'Closing costs calculator: land transfer tax for Ontario, Toronto, British Columbia, Quebec and Montréal, first-time buyer refunds, CMHC insurance and the cash you need on closing day.',
      'Free, no account needed. Estimates only, not financial advice.',
    ],
  },
  {
    path: '/tools/rental-property-calculator',
    tool: 'Rental property calculator',
    title: 'Rental property calculator (Canada): cash flow, cap rate & ROI · Keyholder',
    desc: 'Should you buy this rental? Free Canadian rental property calculator: monthly cash flow, cap rate, cash-on-cash return, break-even rent and a 10-year projection with equity and yearly return.',
    h1: 'Rental property calculator: should you buy this rental?',
    text: [
      'Enter the price, down payment, mortgage rate, rent and costs to see the monthly cash flow, cap rate, cash-on-cash return and the rent you need to break even.',
      'The 10-year projection shows the home’s value, what is still owed, your equity, the cash flow each year and the yearly return if you sell.',
      'Mortgage payments use Canadian half-yearly compounding. Closing costs include land transfer tax for your province.',
      'Free, no account needed. Estimates only, not financial advice.',
    ],
  },
  {
    path: '/tools/fixed-vs-variable-mortgage',
    tool: 'Fixed vs variable mortgage calculator',
    title: 'Fixed vs variable mortgage calculator (Canada, today’s rates) · Keyholder',
    desc: 'Fixed or variable? Compare total interest over your term if rates fall, stay the same or rise, see the break-even rate change and the trigger rate, with today’s Bank of Canada prime and posted rates.',
    h1: 'Fixed or variable mortgage?',
    text: [
      'Compare a fixed and a variable mortgage over the same term: payments and total interest if rates fall 1 point, stay the same, rise 1 point, or follow your own guess.',
      'See how much the variable rate would have to rise for the fixed rate to cost less, and the trigger rate for a variable mortgage with a fixed payment.',
      'Today’s prime rate and the big banks’ posted mortgage rates come from the Bank of Canada.',
      'Free, no account needed. Estimates only, not financial advice.',
    ],
  },
  {
    path: '/tools/closing-costs-calculator',
    tool: 'Closing costs calculator',
    title: 'Closing costs & land transfer tax calculator (Ontario, Toronto, BC, Quebec) · Keyholder',
    desc: 'How much cash do you need to close? Land transfer tax for Ontario, Toronto, BC, Quebec and Montréal with first-time buyer refunds, CMHC insurance and its sales tax, minimum down payment and other closing costs.',
    h1: 'Closing costs and land transfer tax calculator',
    text: [
      'Land transfer tax for Ontario and Toronto (with the April 2026 Toronto rates), British Columbia, Quebec and Montréal (2026 brackets), less first-time buyer refunds and exemptions.',
      'CMHC mortgage insurance when you put down less than 20%, the sales tax on it in Ontario, Quebec and Saskatchewan, and the minimum down payment for your price.',
      'Add the lawyer, inspection, title insurance and adjustments to see the cash you need on closing day.',
      'Free, no account needed. Estimates only, not financial advice.',
    ],
  },
];

const PRIVATE = ['/api/', '/t/', '/co/', '/job/', '/portal', '/support', '/signin', '/reset', '/verify', '/auth'];

const norm = (url: string) => {
  const p = url.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return p === '/welcome' || p === '/index.html' ? '/' : p;
};

export const seoPage = (url: string) => SEO_PAGES.find((x) => x.path === norm(url));
/** Paths that may be indexed: the website pages, the video and shared application links. */
export const indexable = (url: string) => !!seoPage(url) || norm(url) === FOUNDER.path || /^\/watch\/?$/.test(norm(url)) || /^\/apply\/[^/]+$/.test(norm(url));

export const robotsTxt = (base: string) =>
  ['User-agent: *', 'Allow: /', ...PRIVATE.map((p) => `Disallow: ${p}`), '', `Sitemap: ${base}/sitemap.xml`, ''].join('\n');

export const sitemapXml = (base: string, lastmod: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...SEO_PAGES.map((p) => p.path), '/watch', FOUNDER.path]
    .map((p) => `  <url><loc>${base}${p === '/' ? '/' : p}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`;

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Adds the canonical link to any page, and for a website page its title, description and readable text. */
/** Structured data (schema.org JSON-LD): who Keyholder is, the site, and the app with its free plan. */
export const structuredData = (base: string, p: SeoPage) => {
  const org = { '@type': 'Organization', '@id': `${base}/#org`, name: 'Keyholder', url: `${base}/`, logo: `${base}/icon-512.png`, email: 'admin@keyholder.cloud', areaServed: 'CA', description: 'Property management software for Canadian landlords and self-managing owners.',
    founder: { '@type': 'Person', '@id': `${base}${FOUNDER.path}#person`, name: FOUNDER.name, url: `${base}${FOUNDER.path}` } };
  const site = { '@type': 'WebSite', '@id': `${base}/#website`, name: 'Keyholder', alternateName: 'keyholder.cloud', url: `${base}/`, publisher: { '@id': `${base}/#org` }, inLanguage: 'en-CA' };
  const page = { '@type': 'WebPage', '@id': `${base}${p.path}#page`, url: `${base}${p.path}`, name: p.title, description: p.desc, isPartOf: { '@id': `${base}/#website` }, about: { '@id': `${base}/#app` }, inLanguage: 'en-CA' };
  const app = {
    '@type': 'SoftwareApplication', '@id': `${base}/#app`, name: 'Keyholder', url: `${base}/`, applicationCategory: 'BusinessApplication', applicationSubCategory: 'Property management', operatingSystem: 'Web browser',
    alternateName: 'Keyholder property management software', description: 'Property management software for landlords. Track rent and expenses, send PDF rent receipts, screen tenants, sign leases online, generate notices for your province, give tenants a free portal and get your taxes ready.',
    publisher: { '@id': `${base}/#org` }, image: `${base}/og.jpg`, areaServed: 'CA',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'CAD', description: 'Free for 1 property and 2 units', url: `${base}/welcome/pricing` },
  };
  const tool = p.tool ? { '@type': 'WebApplication', '@id': `${base}${p.path}#tool`, name: p.tool, url: `${base}${p.path}`, applicationCategory: 'FinanceApplication', operatingSystem: 'Web browser', isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'CAD' }, publisher: { '@id': `${base}/#org` }, areaServed: 'CA', inLanguage: 'en-CA' } : null;
  const graph = p.path === '/' ? [org, site, app, page] : tool ? [org, site, { ...page, about: { '@id': tool['@id'] } }, tool] : [org, site, page];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
};

export const withSeo = (html: string, base: string, url: string, canonicalPath?: string) => {
  const p = seoPage(url);
  const canon = `${base}${canonicalPath ?? p?.path ?? norm(url)}`;
  let out = html.replace(/<link rel="canonical"[^>]*>\s*/g, '').replace(/<\/head>/i, `    <link rel="canonical" href="${esc(canon)}" />\n  </head>`);
  if (!p) return out;
  const body = `<main><h1>${esc(p.h1)}</h1>${p.text.map((t) => `<p>${esc(t)}</p>`).join('')}<nav>${links.map(([h, l]) => `<a href="${h}">${esc(l)}</a>`).join(' · ')}</nav></main>`;
  out = out
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(p.desc)}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${esc(canon)}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(p.title)}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(p.desc)}`)
    .replace(/<div id="root"><\/div>/, `<div id="root">${body}</div>`)
    .replace(/<\/head>/i, () => `    <script type="application/ld+json">${structuredData(base, p)}</script>\n  </head>`);
  return out;
};

// ---------------- IndexNow (Bing, Yandex and others; Google does not use it) ----------------
// The key is public by design (served at /<key>.txt); it is derived from KEYS_SECRET so it stays the same
// across deploys and nobody can guess it before it is published.
export const indexNowKey = (appUrl: string, secret = '') =>
  createHash('sha256').update(`keyholder-indexnow:${appUrl}:${secret}`).digest('hex').slice(0, 32);

/** Tells IndexNow about every website page. Run once after each start of the production web server. */
export async function pingIndexNow(base: string, key: string, fetchFn: typeof fetch = fetch) {
  const host = new URL(base).host;
  const urlList = [...SEO_PAGES.map((p) => `${base}${p.path}`), `${base}/watch`, `${base}${FOUNDER.path}`];
  const r = await fetchFn('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key, keyLocation: `${base}/${key}.txt`, urlList }),
    signal: AbortSignal.timeout(15_000),
  });
  return { status: r.status, count: urlList.length };
}
