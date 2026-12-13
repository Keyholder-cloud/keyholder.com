import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { MarketRates } from '../src/lib/tools';
import { toolReport } from '../src/lib/toolReport';
import type { Config } from './config';
import type { Db } from './db';
import { queueMail } from './email';
import { toolReportMail } from './mails';
import { audit, type User } from './services';

/** The words next to the tips box on the calculators, stored with each yes (src/screens/Tools.tsx shows the same). */
export const NEWS_WORDING = 'Also send me occasional tips for landlords and buyers from Keyholder. Unsubscribe any time.';
/** At most this many calculator emails to one address a day. */
const PER_DAY = 5;

interface Deps { db: Db; cfg: Config; fail: (code: number, msg: string) => never; ip: (req: FastifyRequest) => string; readRates: () => Promise<MarketRates>; needStaff: (req: FastifyRequest) => User }

/**
 * "Email me this analysis" on the website calculators. The email is written here from the calculator inputs in the
 * page address (checked and limited), never from text the visitor sends, so the form cannot carry anyone's message.
 */
export function registerToolLeads(app: FastifyInstance, { db, cfg, fail, ip, readRates, needStaff }: Deps) {
  const site = cfg.appUrl.replace(/\/$/, '');
  const secret = cfg.keysSecret || randomBytes(32).toString('hex');
  const unsubToken = (email: string) => createHmac('sha256', secret).update(`tool-unsub:${email}`).digest('base64url');
  const unsubUrl = (email: string) => `${site}/api/tools/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}`;

  app.post('/api/tools/email', { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const b = z.object({ email: z.string().trim().toLowerCase().email().max(254), tool: z.enum(['rental', 'fixed_variable', 'closing']),
      query: z.string().max(1000).default(''), news: z.boolean().default(false), website: z.string().max(0).optional() }).parse(req.body);
    const sent = await db.query<{ n: number }>(`select count(*)::int as n from tool_leads where email = $1 and created_at > now() - interval '1 day'`, [b.email]);
    if ((sent[0]?.n ?? 0) >= PER_DAY) fail(429, 'That address has had a few of these today. Please try again tomorrow.');
    const report = toolReport(b.tool, b.query, await readRates());
    const open = `${site}${report.path}${report.query ? `?${report.query}` : ''}`;
    const start = `${site}/#/start?utm_source=tool_email&utm_medium=email&utm_campaign=${b.tool}`;
    await db.tx(async (q) => {
      await q.query('insert into tool_leads (id, email, tool, news, news_wording) values ($1, $2, $3, $4, $5)', [randomUUID(), b.email, b.tool, b.news, b.news ? NEWS_WORDING : null]);
      if (b.news) await q.query('update tool_leads set unsubscribed_at = null where email = $1', [b.email]);
      await queueMail(q, toolReportMail(b.email, report, open, start, unsubUrl(b.email)));
      await audit(q, { actor: 'website', actorId: null, accountId: null, scope: 'app', action: 'Calculator emailed', detail: `${b.tool}${b.news ? ', tips: yes' : ''}`, ip: ip(req) });
    });
    return reply.code(201).send({ ok: true });
  });

  // The link at the bottom of each calculator email: no sign-in, signed so only that address can be turned off.
  app.get('/api/tools/unsubscribe', async (req, reply) => {
    const { e = '', t = '' } = req.query as { e?: string; t?: string };
    const email = String(e).trim().toLowerCase();
    const want = Buffer.from(unsubToken(email)), got = Buffer.from(String(t));
    const ok = !!email && want.length === got.length && timingSafeEqual(want, got);
    if (ok) await db.query('update tool_leads set news = false, unsubscribed_at = now() where email = $1 and unsubscribed_at is null', [email]);
    const msg = ok ? 'You will not get tips from Keyholder by email. Nothing else to do.' : 'This link did not work. Please use the link from the email again, or write to us from keyholder.com.';
    return reply.code(ok ? 200 : 400).header('Cache-Control', 'no-store').header('X-Robots-Tag', 'noindex').type('text/html; charset=utf-8').send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${ok ? 'Unsubscribed' : 'Link did not work'} · Keyholder</title></head>` +
      `<body style="margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;background:#F8FAFC;color:#0F172A"><main style="max-width:480px;margin:12vh auto;padding:32px 24px;background:#fff;border:1px solid #E2E8F0;border-radius:16px">` +
      `<h1 style="margin:0 0 8px;font-size:22px">${ok ? 'You are unsubscribed' : 'This link did not work'}</h1><p style="margin:0 0 20px;color:#475569">${msg}</p>` +
      `<a href="${site}/tools" style="color:#4F46E5;font-weight:600">Back to the calculators</a></main></body></html>`);
  });

  // Support dashboard: who asked for a calculator email (admin and super user only).
  app.get('/api/admin/tool-leads', async (req) => {
    const me = needStaff(req);
    if (me.role === 'support') fail(403, 'Only an admin can see calculator leads.');
    const [tot] = await db.query<{ all: number; days30: number; news: number; people: number }>(
      `select count(*)::int as all, count(*) filter (where created_at > now() - interval '30 days')::int as days30,
        count(distinct email) filter (where news and unsubscribed_at is null)::int as news, count(distinct email)::int as people from tool_leads`);
    const byTool = await db.query<{ tool: string; n: number }>(`select tool, count(*)::int as n from tool_leads group by tool order by n desc`);
    const rows = await db.query<{ email: string; tool: string; news: boolean; unsubscribed_at: Date | null; created_at: Date }>(
      'select email, tool, news, unsubscribed_at, created_at from tool_leads order by created_at desc limit 500');
    return { totals: tot, byTool, rows: rows.map((r) => ({ email: r.email, tool: r.tool, news: r.news && !r.unsubscribed_at, at: new Date(r.created_at).toISOString() })) };
  });
}
