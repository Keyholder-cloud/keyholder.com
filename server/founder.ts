// The founder page (keyholder.cloud/founder; the old /michael-olukoya address redirects here). Not linked from the menus: it is for people who search the
// founder's name. Search engines find it through the sitemap, IndexNow and the "founder" in Keyholder's
// structured data. The whole page is plain HTML so search engines read exactly what people see.

export const FOUNDER = {
  name: 'Michael Olukoya',
  path: '/founder',
  oldPath: '/michael-olukoya',
  title: 'Michael Olukoya · Founder of Keyholder',
  image: '/michael-olukoya.jpg',
  banner: '/michael-olukoya-banner.jpg',
  desc: 'Michael Olukoya, BEng, MSc, PMP, is an engineer, project leader and the founder of Keyholder, property management software for Canadian landlords.',
  linkedin: 'https://www.linkedin.com/in/michael-olukoya-a738a091/',
  github: 'https://github.com/molukoya',
};

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Small inline icons (no extra requests). Brand marks are filled; the rest are line icons in the page's accent colour.
const line = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  linkedin: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg>',
  github: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57l-.02-2.04c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.43.37.81 1.1.81 2.22l-.01 3.29c0 .31.21.69.82.57A12 12 0 0 0 12 .3"/></svg>',
  mail: line('M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 7l9 6 9-6'),
  receipt: line('M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21zM9 8h6M9 12h6M9 16h4'),
  bank: line('M3 10h18M12 3l9 5H3zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18'),
  screen: line('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 11l2 2 4-4'),
  home: line('M3 11l9-8 9 8M5 10v11h14V10M10 21v-6h4v6'),
  file: line('M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6'),
  calc: line('M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01'),
};

/** schema.org data: the person, the company, and this profile page. */
export const founderData = (base: string) => {
  const url = `${base}${FOUNDER.path}`;
  const person = {
    '@type': 'Person', '@id': `${url}#person`, name: FOUNDER.name, givenName: 'Michael', familyName: 'Olukoya', url,
    jobTitle: 'Founder', description: FOUNDER.desc, image: `${base}${FOUNDER.image}`,
    worksFor: { '@id': `${base}/#org` }, founderOf: { '@id': `${base}/#org` },
    honorificSuffix: 'BEng, MSc, PMP', birthPlace: { '@type': 'Country', name: 'Nigeria' },
    alumniOf: [
      { '@type': 'CollegeOrUniversity', name: 'University of Benin' },
      { '@type': 'CollegeOrUniversity', name: 'University of Bremen' },
    ],
    hasCredential: { '@type': 'EducationalOccupationalCredential', name: 'Project Management Professional (PMP)' },
    sameAs: [FOUNDER.linkedin, FOUNDER.github],
    knowsAbout: ['Production engineering', 'Manufacturing and process engineering', 'Automation', 'Robotics', 'Control and microsystems engineering', 'Project management', 'Digital transformation', 'Property management', 'Real estate technology', 'Startups'],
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
    :root { --ink:#0F172A; --soft:#475569; --line:#E2E8F0; --bg:#F6F7FB; --card:#fff; --indigo:#4F46E5; --violet:#7C3AED; --tint:#EEF0FF; }
    @media (prefers-color-scheme: dark) { :root { --ink:#E5E7EB; --soft:#A1A8B8; --line:#273043; --bg:#0B1020; --card:#121A2E; --indigo:#8B87FF; --violet:#A78BFA; --tint:#1B2240; } }
    * { box-sizing: border-box; }
    body { margin:0; background:var(--bg); background-image:radial-gradient(900px 420px at 15% -5%, rgba(79,70,229,.12), transparent 70%), radial-gradient(800px 380px at 95% 0%, rgba(124,58,237,.10), transparent 70%); background-repeat:no-repeat; color:var(--ink); font:400 18px/1.65 'Hanken Grotesk', system-ui, sans-serif; }
    .wrap { max-width:820px; margin:0 auto; padding:28px 20px 64px; }
    header { display:flex; align-items:center; gap:10px; margin-bottom:40px; }
    header a { display:flex; align-items:center; gap:10px; color:var(--ink); text-decoration:none; font-weight:700; font-size:22px; letter-spacing:-0.02em; }
    header img { width:34px; height:34px; border-radius:9px; }
    .hero { display:block; position:relative; left:50%; transform:translateX(-50%); width:min(1100px, calc(100vw - 32px)); height:auto; aspect-ratio:3.6/1; object-fit:cover; object-position:50% 12%; border-radius:22px; margin:0 0 32px; box-shadow:0 18px 40px rgba(15,23,42,.16); background:var(--line); }
    @media (max-width:600px) { .hero { border-radius:16px; aspect-ratio:3/1; } }
    .kick { display:inline-block; color:var(--indigo); background:var(--tint); font-weight:600; font-size:14px; letter-spacing:.02em; padding:4px 12px; border-radius:999px; margin:0 0 12px; }
    h1 { font:700 clamp(40px, 8vw, 64px)/1.04 'Newsreader', Georgia, serif; letter-spacing:-0.02em; margin:0 0 14px; }
    .lead { font-size:21px; color:var(--soft); margin:0 0 22px; }
    .links { display:flex; flex-wrap:wrap; gap:10px; margin:0 0 32px; }
    .pill { display:inline-flex; align-items:center; gap:8px; padding:10px 18px; border-radius:999px; font-weight:600; font-size:16px; text-decoration:none; color:var(--ink); background:var(--card); border:1px solid var(--line); transition:transform .15s, box-shadow .15s, border-color .15s; }
    .pill:hover { transform:translateY(-1px); border-color:var(--indigo); box-shadow:0 6px 18px rgba(79,70,229,.15); }
    .pill svg { width:18px; height:18px; flex:none; }
    .pill.li svg { color:#0A66C2; }
    @media (prefers-color-scheme: dark) { .pill.li svg { color:#70B5F9; } }
    .pill.primary { color:#fff; border-color:transparent; background:linear-gradient(135deg,var(--indigo),var(--violet)); }
    .facts { display:grid; grid-template-columns:repeat(4, 1fr); gap:12px; margin:0 0 8px; }
    @media (max-width:720px) { .facts { grid-template-columns:repeat(2, 1fr); } }
    .fact { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:16px; }
    .fact b { display:block; font:700 19px/1.2 'Newsreader', Georgia, serif; color:var(--indigo); margin-bottom:4px; }
    .fact span { display:block; font-size:14px; line-height:1.45; color:var(--soft); }
    h2 { font:700 30px/1.2 'Newsreader', Georgia, serif; margin:52px 0 18px; }
    h2::before { content:''; display:block; width:40px; height:4px; border-radius:4px; background:linear-gradient(90deg,var(--indigo),var(--violet)); margin-bottom:14px; }
    p { margin:0 0 16px; }
    .timeline { list-style:none; margin:0; padding:0; position:relative; }
    .timeline::before { content:''; position:absolute; left:9px; top:8px; bottom:8px; width:2px; background:linear-gradient(var(--indigo),var(--violet)); opacity:.35; }
    .timeline li { position:relative; padding:0 0 26px 40px; }
    .timeline li:last-child { padding-bottom:0; }
    .timeline li::before { content:''; position:absolute; left:2px; top:6px; width:12px; height:12px; border-radius:50%; background:var(--card); border:3px solid var(--indigo); }
    .timeline .where { display:block; font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:var(--indigo); }
    .timeline h3 { font:700 21px/1.3 'Newsreader', Georgia, serif; margin:2px 0 6px; }
    .timeline p { margin:0; color:var(--soft); }
    .story { background:var(--card); border:1px solid var(--line); border-left:4px solid var(--indigo); border-radius:16px; padding:22px 24px; }
    .story p:last-child { margin-bottom:0; }
    .features { display:grid; grid-template-columns:repeat(2, 1fr); gap:12px; margin:0 0 16px; }
    @media (max-width:600px) { .features { grid-template-columns:1fr; } }
    .feature { display:flex; gap:14px; align-items:flex-start; background:var(--card); border:1px solid var(--line); border-radius:16px; padding:16px; font-size:16px; line-height:1.5; }
    .feature i { flex:none; display:grid; place-items:center; width:38px; height:38px; border-radius:11px; background:var(--tint); color:var(--indigo); }
    .feature i svg { width:20px; height:20px; }
    .note { color:var(--soft); }
    .card { background:linear-gradient(135deg, var(--tint), var(--card)); border:1px solid var(--line); border-radius:20px; padding:26px 28px; margin-top:44px; }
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
        <p class="lead">Engineer, project leader and founder of <a href="/">Keyholder</a>, property management made simple for Canadian landlords.</p>
        <nav class="links" aria-label="Michael online">
          <a class="pill li" href="${esc(FOUNDER.linkedin)}" rel="me noopener" target="_blank">${ICON.linkedin}LinkedIn</a>
          <a class="pill" href="${esc(FOUNDER.github)}" rel="me noopener" target="_blank">${ICON.github}GitHub</a>
          <a class="pill primary" href="/welcome/contact">${ICON.mail}Contact</a>
        </nav>

        <div class="facts">
          <div class="fact"><b>BEng, MSc<br />and PMP</b><span>Engineering degrees and project management certification</span></div>
          <div class="fact"><b>4 countries</b><span>Nigeria, Germany, Canada and the United States</span></div>
          <div class="fact"><b>Robotics &amp; automation</b><span>Plus manufacturing and process engineering</span></div>
          <div class="fact"><b>Founder</b><span>Keyholder, for Canadian landlords</span></div>
        </div>

        <h2>About Michael</h2>
        <ol class="timeline">
          <li><span class="where">Nigeria</span><h3>University of Benin</h3><p>Michael Olukoya, BEng, MSc, PMP, is an engineer, entrepreneur and technology enthusiast whose journey spans Africa, Europe and North America. Born in Nigeria, he studied Production Engineering at the University of Benin.</p></li>
          <li><span class="where">Germany</span><h3>University of Bremen and robotics</h3><p>He pursued advanced studies in Control, Microsystems and Microelectronics Engineering at the University of Bremen, and worked on autonomous robotics and product development.</p></li>
          <li><span class="where">Canada and the United States</span><h3>Engineering leadership</h3><p>In North America he has led complex engineering projects. His work spans manufacturing and process engineering, automation, robotics, digital transformation, finance and business development.</p></li>
          <li><span class="where">Today</span><h3>Keyholder</h3><p>Working across cultures, education systems and industries taught him persistence and adaptability. It also taught him to question how things are usually done. Today he brings that engineering background and international experience together to build businesses and technology that solve real problems.</p></li>
        </ol>

        <h2>Why Michael started Keyholder</h2>
        <div class="story">
          <p>Michael has spent his career making messy processes run smoothly, on factory floors, in automated systems and on large engineering projects. When he looked at how independent landlords run their rentals, he saw the same kind of problem. Rent was tracked in spreadsheets, receipts sat in shoeboxes, and notices and tax forms were pieced together by hand. Keyholder is his answer: one simple system that records every payment and expense, sends receipts, and gets everything ready for tax time.</p>
        </div>

        <h2>What Keyholder does</h2>
        <div class="features">
          <div class="feature"><i>${ICON.receipt}</i><div>See who has paid rent at a glance, and send a PDF rent receipt in one tap.</div></div>
          <div class="feature"><i>${ICON.bank}</i><div>Connect a bank account so rent payments and expenses sort themselves for tax time.</div></div>
          <div class="feature"><i>${ICON.screen}</i><div>Screen tenants, sign leases online and prepare official notices like the Ontario N4.</div></div>
          <div class="feature"><i>${ICON.home}</i><div>Give tenants a free portal for receipts and repair requests with photos.</div></div>
          <div class="feature"><i>${ICON.file}</i><div>Get a T776 summary ready for your accountant.</div></div>
          <div class="feature"><i>${ICON.calc}</i><div>Use <a href="/tools">free calculators</a> for rental cash flow, closing costs, and fixed vs variable mortgages.</div></div>
        </div>
        <p class="note">Keyholder is free for a landlord's first two units.</p>

        <h2>Beyond Keyholder</h2>
        <p>Michael is also writing a non-fiction book for teenagers about balancing survival and passion, drawn from his own journey.</p>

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
