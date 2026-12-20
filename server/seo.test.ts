import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from './config';
import { migrate, openDb, type Db } from './db';
import { buildApp } from './app';
import { indexNowKey, pingIndexNow } from './seo';

const HTML = `<!doctype html><html><head><title>Keyholder</title><meta name="description" content="x" /><meta property="og:url" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /></head><body><div id="root"></div></body></html>`;
let app: FastifyInstance; let db: Db; let cfg: ReturnType<typeof loadConfig>;
const site = { host: 'keyholder.cloud' };
const get = (url: string, host = site.host) => app.inject({ method: 'GET', url, headers: { host } });

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kh-seo-'));
  writeFileSync(join(dir, 'index.html'), HTML);
  cfg = loadConfig({ NODE_ENV: 'test', PGLITE_DIR: 'memory://', LOG_LEVEL: 'silent', APP_URL: 'https://keyholder.cloud', WORKER: 'off', KEYS_SECRET: 'unit-test-keys-secret-0123456789' });
  db = await openDb({ pgliteDir: 'memory://' });
  await migrate(db);
  app = await buildApp({ cfg, db, staticDir: dir });
}, 60_000);
afterAll(async () => { await app?.close(); await db?.close(); });

describe('search engines', () => {
  it('robots.txt allows the site, blocks private paths and names the sitemap', async () => {
    const r = await get('/robots.txt');
    expect(r.headers['content-type']).toContain('text/plain');
    expect(r.body).toContain('Allow: /');
    expect(r.body).toContain('Disallow: /portal');
    expect(r.body).toContain('Sitemap: https://keyholder.cloud/sitemap.xml');
    expect((await get('/robots.txt', 'keyholder-drg8.onrender.com')).body).toContain('Disallow: /\n');
  });
  it('sitemap lists the website pages', async () => {
    const r = await get('/sitemap.xml');
    expect(r.headers['content-type']).toContain('xml');
    for (const p of ['https://keyholder.cloud/', '/welcome/features', '/welcome/pricing', '/watch']) expect(r.body).toContain(p);
    expect(r.body).not.toContain('/today');
  });
  it('website pages are indexable with their own title, text and canonical link', async () => {
    const r = await get('/welcome/pricing');
    expect(r.headers['x-robots-tag']).toBeUndefined();
    expect(r.body).toContain('<title>Pricing · Keyholder</title>');
    expect(r.body).toContain('<link rel="canonical" href="https://keyholder.cloud/welcome/pricing" />');
    expect(r.body).toContain('<h1>Simple pricing. Free to start.</h1>');
    const home = await get('/');
    expect(home.headers['x-robots-tag']).toBeUndefined();
    expect(home.body).toContain('href="https://keyholder.cloud/"');
    expect((await get('/welcome')).body).toContain('href="https://keyholder.cloud/"');
  });
  it('the founder page is indexable, in the sitemap, not in the menus, and names Michael as Keyholder\'s founder', async () => {
    const r = await get('/founder');
    expect(r.statusCode).toBe(200);
    expect(r.headers['x-robots-tag']).toBeUndefined();
    expect(r.body).toContain('<title>Michael Olukoya · Founder of Keyholder</title>');
    expect(r.body).toContain('<h1>Michael Olukoya</h1>');
    expect(r.body).toContain('<link rel="canonical" href="https://keyholder.cloud/founder" />');
    expect(r.body).toContain('"@type":"Person"');
    expect(r.body).toContain('src="/michael-olukoya-banner.jpg"');
    expect(r.body).toContain('<meta property="og:image" content="https://keyholder.cloud/michael-olukoya.jpg" />');
    expect(r.body).toContain('"founder":{"@id":"https://keyholder.cloud/founder#person"}');
    expect(r.body).toContain('href="https://www.linkedin.com/in/michael-olukoya-a738a091/"');
    expect(r.body).toContain('href="https://github.com/molukoya"');
    expect(r.body).toContain('"sameAs":["https://www.linkedin.com/in/michael-olukoya-a738a091/","https://github.com/molukoya"]');
    expect((await get('/sitemap.xml')).body).toContain('https://keyholder.cloud/founder</loc>');
    const home = await get('/');
    expect(home.body).toContain('"founder":{"@type":"Person"');
    expect(home.body).not.toContain('href="/founder"');
    const old = await get('/michael-olukoya');
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toBe('/founder');
    expect((await get('/founder', 'keyholder-drg8.onrender.com')).headers['x-robots-tag']).toBe('noindex');
  });
  it('the free calculators are indexable pages with their own title, text and structured data', async () => {
    expect((await get('/sitemap.xml')).body).toContain('/tools/rental-property-calculator');
    const r = await get('/tools/fixed-vs-variable-mortgage?amount=400000');
    expect(r.headers['x-robots-tag']).toBeUndefined();
    expect(r.body).toContain('<link rel="canonical" href="https://keyholder.cloud/tools/fixed-vs-variable-mortgage" />');
    expect(r.body).toContain('<h1>Fixed or variable mortgage?</h1>');
    expect(r.body).toContain('"@type":"WebApplication"');
    expect((await get('/tools')).body).toContain('/tools/closing-costs-calculator');
  });
  it('the app, private pages, unknown paths and other host names are noindex', async () => {
    for (const u of ['/today', '/signin', '/portal', '/nothing-here']) expect((await get(u)).headers['x-robots-tag']).toBe('noindex');
    expect((await get('/', 'keyholder-drg8.onrender.com')).headers['x-robots-tag']).toBe('noindex');
    expect((await get('/today')).body).not.toContain('<h1>');
  });
  it('IndexNow: the key file is served and every website page is sent', async () => {
    const key = indexNowKey('https://keyholder.cloud', cfg.keysSecret);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    const r = await get(`/${key}.txt`);
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe(key);
    let sent: { url: string; body: any } | null = null;
    const fake = (async (url: string, init?: RequestInit) => { sent = { url, body: JSON.parse(String(init?.body)) }; return new Response('', { status: 202 }); }) as typeof fetch;
    const out = await pingIndexNow('https://keyholder.cloud', key, fake);
    expect(out.status).toBe(202);
    expect(sent!.url).toBe('https://api.indexnow.org/indexnow');
    expect(sent!.body).toMatchObject({ host: 'keyholder.cloud', key, keyLocation: `https://keyholder.cloud/${key}.txt` });
    expect(sent!.body.urlList).toContain('https://keyholder.cloud/welcome/pricing');
  });
  it('Google Analytics: the ID and its hosts are added only when GA_MEASUREMENT_ID is set', async () => {
    const off = await get('/');
    expect(off.body).not.toContain('keyholder-ga');
    expect(String(off.headers['content-security-policy'])).not.toContain('googletagmanager');
    const dir = mkdtempSync(join(tmpdir(), 'kh-ga-'));
    writeFileSync(join(dir, 'index.html'), HTML);
    const ga = await buildApp({ cfg: { ...cfg, gaId: 'G-TEST1234' }, db, staticDir: dir });
    const on = await ga.inject({ method: 'GET', url: '/', headers: { host: 'keyholder.cloud' } });
    expect(on.body).toContain('<meta name="keyholder-ga" content="G-TEST1234" />');
    expect(String(on.headers['content-security-policy'])).toContain('https://www.googletagmanager.com');
    await ga.close();
  });
  it('structured data: the home page describes the company, site and app; other pages the company and page', async () => {
    const ld = (html: string) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    const home = ld((await get('/')).body);
    const types = home['@graph'].map((x: { '@type': string }) => x['@type']);
    expect(types).toEqual(expect.arrayContaining(['Organization', 'WebSite', 'SoftwareApplication', 'WebPage']));
    const app = home['@graph'].find((x: { '@type': string }) => x['@type'] === 'SoftwareApplication');
    expect(app.offers).toMatchObject({ price: '0', priceCurrency: 'CAD' });
    expect(app.url).toBe('https://keyholder.cloud/');
    const pricing = ld((await get('/welcome/pricing')).body);
    expect(pricing['@graph'].map((x: { '@type': string }) => x['@type'])).not.toContain('SoftwareApplication');
    expect((await get('/today')).body).not.toContain('application/ld+json');
  });
});
