// The founder page (keyholder.cloud/michael-olukoya). Not linked from the menus: it is for people who search the
// founder's name. Search engines find it through the sitemap, IndexNow and the "founder" in Keyholder's
// structured data. The whole page is plain HTML so search engines read exactly what people see.

export const FOUNDER = {
  name: 'Michael Olukoya',
  path: '/michael-olukoya',
  title: 'Michael Olukoya · Founder of Keyholder',
  image: '/michael-olukoya.jpg',
  banner: '/michael-olukoya-banner.jpg',
  desc: 'Michael Olukoya is the founder of Keyholder, property management software for Canadian landlords. An innovator with a passion for startups and practical technology.',
};

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** schema.org data: the person, the company, and this profile page. */
export const founderData = (base: string) => {
  const url = `${base}${FOUNDER.path}`;
  const person = {
    '@type': 'Person', '@id': `${url}#person`, name: FOUNDER.name, givenName: 'Michael', familyName: 'Olukoya', url,
    jobTitle: 'Founder', description: FOUNDER.desc, image: `${base}${FOUNDER.image}`,
    worksFor: { '@id': `${base}/#org` }, founderOf: { '@id': `${base}/#org` },
    knowsAbout: ['Startups', 'Innovation', 'Property management', 'Real estate technology', 'Software products'],
  };
  const org = { '@type': 'Organization', '@id': `${base}/#org`, name: 'Keyholder', url: `${base}/`, logo: `${base}/icon-512.png`, founder: { '@id': `${url}#person` } };
  const page = { '@type': 'ProfilePage', '@id': `${url}#page`, url, name: FOUNDER.title, description: FOUNDER.desc, mainEntity: { '@id': `${url}#person` }, about: { '@id': `${url}#person` }, isPartOf: { '@id': `${base}/#website` }, inLanguage: 'en-CA' };
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': [person, org, page] }).replace(/</g, '\\u003c');
};

export const founderPage = (base: string) => {
  const url = `${base}${FOUNDER.path}`;
  return `<!doctype html>
<html lang="en-CA">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(FOUNDER.title)}</title>
  <meta name="description" content="${esc(FOUNDER.desc)}" />
  <meta name="author" content="${esc(FOUNDER.name)}" />
  <link rel="canonical" href="${esc(url)}" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="profile" />
  <meta property="og:site_name" content="Keyholder" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:title" content="${esc(FOUNDER.title)}" />
  <meta property="og:description" content="${esc(FOUNDER.desc)}" />
  <meta property="og:image" content="${esc(base + FOUNDER.image)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="${esc(FOUNDER.name)}, founder of Keyholder" />
  <meta name="twitter:image" content="${esc(base + FOUNDER.image)}" />
  <meta property="profile:first_name" content="Michael" />
  <meta property="profile:last_name" content="Olukoya" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(FOUNDER.title)}" />
  <meta name="twitter:description" content="${esc(FOUNDER.desc)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,500;6..72,700&family=Hanken+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <script type="application/ld+json">${founderData(base)}</script>
  <style>
    :root { --ink:#0F172A; --soft:#475569; --line:#E2E8F0; --bg:#F6F7FB; --card:#fff; --indigo:#4F46E5; --violet:#7C3AED; }
    @media (prefers-color-scheme: dark) { :root { --ink:#E5E7EB; --soft:#A1A8B8; --line:#273043; --bg:#0B1020; --card:#121A2E; --indigo:#8B87FF; } }
    * { box-sizing: border-box; }
    body { margin:0; background:var(--bg); color:var(--ink); font:400 18px/1.65 'Hanken Grotesk', system-ui, sans-serif; }
    .wrap { max-width:760px; margin:0 auto; padding:28px 20px 64px; }
    header { display:flex; align-items:center; gap:10px; margin-bottom:48px; }
    header a { display:flex; align-items:center; gap:10px; color:var(--ink); text-decoration:none; font-weight:700; font-size:22px; letter-spacing:-0.02em; }
    header img { width:34px; height:34px; border-radius:9px; }
    .hero { display:block; position:relative; left:50%; transform:translateX(-50%); width:min(1100px, calc(100vw - 32px)); height:auto; aspect-ratio:3.6/1; object-fit:cover; object-position:50% 12%; border-radius:22px; margin:0 0 32px; box-shadow:0 18px 40px rgba(15,23,42,.16); background:var(--line); }
    @media (max-width:600px) { .hero { border-radius:16px; aspect-ratio:3/1; } }
    .kick { color:var(--indigo); font-weight:600; font-size:16px; margin:0 0 8px; }
    h1 { font:700 clamp(40px, 8vw, 64px)/1.04 'Newsreader', Georgia, serif; letter-spacing:-0.02em; margin:0 0 16px; }
    .lead { font-size:21px; color:var(--soft); margin:0 0 36px; }
    h2 { font:700 28px/1.2 'Newsreader', Georgia, serif; margin:44px 0 12px; }
    p { margin:0 0 16px; }
    ul { padding-left:22px; margin:0 0 16px; }
    li { margin:6px 0; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px 24px; margin-top:36px; }
    .card p:last-child { margin-bottom:0; }
    a { color:var(--indigo); }
    .btn { display:inline-block; margin-top:8px; padding:12px 22px; border-radius:999px; color:#fff; text-decoration:none; font-weight:600; background:linear-gradient(135deg,var(--indigo),var(--violet)); }
    footer { margin-top:56px; padding-top:20px; border-top:1px solid var(--line); color:var(--soft); font-size:15px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header><a href="/"><img src="/favicon.svg" alt="" width="34" height="34" />keyholder</a></header>
    <main>
      <article>
        <img class="hero" src="${FOUNDER.banner}" width="2400" height="1061" alt="${esc(FOUNDER.name)}, founder of Keyholder" fetchpriority="high" />
        <p class="kick">Founder of Keyholder</p>
        <h1>Michael Olukoya</h1>
        <p class="lead">Founder of <a href="/">Keyholder</a>, property management made simple for Canadian landlords. Innovator, builder and startup enthusiast.</p>

        <h2>About Michael</h2>
        <p>Michael Olukoya is the founder of Keyholder, a property management platform built for Canadian landlords. An innovator at heart, Michael looks for everyday problems that technology can make simpler, and builds products people actually use.</p>
        <p>Michael is especially interested in startups, real estate technology, and tools that help independent landlords and small business owners do more with less.</p>

        <h2>Why Michael started Keyholder</h2>
        <p>Running a few rentals shouldn't mean spreadsheets, shoeboxes of receipts and late-night math. Michael saw how much time independent landlords lose to scattered records, paper receipts and confusing forms, and set out to build one simple place to manage it all.</p>

        <h2>What Keyholder does</h2>
        <ul>
          <li>See who has paid rent at a glance, and send a PDF rent receipt in one tap.</li>
          <li>Connect a bank account so rent payments and expenses sort themselves for tax time.</li>
          <li>Screen tenants, sign leases online and prepare official notices like the Ontario N4.</li>
          <li>Give tenants a free portal for receipts and repair requests with photos.</li>
          <li>Get a T776 summary ready for your accountant.</li>
          <li>Use <a href="/tools">free calculators</a> for rental cash flow, closing costs, and fixed vs variable mortgages.</li>
        </ul>
        <p>Keyholder is free for a landlord's first two units.</p>

        <div class="card">
          <p><strong>Get in touch with Michael</strong></p>
          <p>Founders, landlords, investors and builders are welcome to reach out.</p>
          <a class="btn" href="/welcome/contact">Contact Keyholder</a>
        </div>
      </article>
    </main>
    <footer><a href="/">Keyholder</a> · Property management software for Canadian landlords · <a href="/welcome/about">About Keyholder</a></footer>
  </div>
</body>
</html>
`;
};
