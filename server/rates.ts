import { FALLBACK_RATES, RATES_SOURCE, type MarketRates } from '../src/lib/tools';

// Today's rates for the website's calculators, from the Bank of Canada's Valet API (free, no key): the
// prime rate, the big banks' posted 1, 3 and 5-year mortgage rates and the policy rate. Read at most
// every 6 hours; if the Bank cannot be reached, the last good answer (or the built-in figures) is used.

export const RATE_SERIES = { prime: 'V80691311', fixed5: 'V80691335', fixed3: 'V80691334', fixed1: 'V80691333', policy: 'V39079' } as const;
const SIX_HOURS = 6 * 3600_000;

type Obs = { d: string; [series: string]: { v?: string } | string };

/** Parses a Valet answer: the latest value of each series (they are published on different days). */
export function parseRates(body: { observations?: Obs[] }): MarketRates | null {
  const obs = [...(body.observations ?? [])].sort((a, b) => (a.d < b.d ? 1 : -1));
  const latest = (id: string) => {
    for (const o of obs) { const v = Number((o[id] as { v?: string } | undefined)?.v); if (Number.isFinite(v) && v >= 0 && v < 25) return { v, d: o.d }; }
    return null;
  };
  const out: Record<string, number> = {};
  let asOf = '';
  for (const [key, id] of Object.entries(RATE_SERIES)) {
    const x = latest(id);
    if (!x) return null;
    out[key] = x.v;
    if (key === 'prime') asOf = x.d;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return null;
  return { ...(out as Omit<MarketRates, 'asOf' | 'source'>), asOf, source: RATES_SOURCE };
}

export function ratesReader(base = 'https://www.bankofcanada.ca', fetcher: typeof fetch = fetch, log: (m: string) => void = () => {}) {
  let last: MarketRates = FALLBACK_RATES;
  let at = 0;
  let pending: Promise<MarketRates> | null = null;
  return async (): Promise<MarketRates> => {
    if (Date.now() - at < SIX_HOURS) return last;
    pending ??= (async () => {
      try {
        const r = await fetcher(`${base}/valet/observations/${Object.values(RATE_SERIES).join(',')}/json?recent=15`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
        if (!r.ok) throw new Error(`Bank of Canada answered ${r.status}`);
        const parsed = parseRates((await r.json()) as { observations?: Obs[] });
        if (!parsed) throw new Error('Bank of Canada sent no usable rates');
        last = parsed;
        at = Date.now();
      } catch (e) {
        log(`mortgage rates: ${(e as Error).message}`);
        at = Date.now() - SIX_HOURS + 10 * 60_000; // try again in 10 minutes
      } finally { pending = null; }
      return last;
    })();
    return pending;
  };
}
