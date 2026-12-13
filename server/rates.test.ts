import { describe, expect, it } from 'vitest';
import { parseRates, ratesReader, RATE_SERIES } from './rates';
import { FALLBACK_RATES } from '../src/lib/tools';

const obs: { d: string; [k: string]: { v: string } | string }[] = [
  { d: '2026-12-10', [RATE_SERIES.policy]: { v: '2.75' } },
  { d: '2026-12-09', [RATE_SERIES.prime]: { v: '4.70' }, [RATE_SERIES.fixed5]: { v: '6.19' }, [RATE_SERIES.fixed3]: { v: '6.05' }, [RATE_SERIES.fixed1]: { v: '5.49' } },
];

describe('mortgage rates from the Bank of Canada', () => {
  it('takes the latest value of each series, dated by the prime rate', () => {
    expect(parseRates({ observations: obs })).toMatchObject({ prime: 4.7, fixed5: 6.19, fixed3: 6.05, fixed1: 5.49, policy: 2.75, asOf: '2026-12-09' });
    expect(parseRates({ observations: [obs[0]] })).toBeNull();
  });
  it('reads once, then serves the saved answer; falls back when the Bank cannot be reached', async () => {
    let calls = 0;
    const ok = (async () => { calls++; return new Response(JSON.stringify({ observations: obs }), { status: 200 }); }) as unknown as typeof fetch;
    const read = ratesReader('https://boc.test', ok);
    expect((await read()).prime).toBe(4.7);
    await read();
    expect(calls).toBe(1);
    const down = ratesReader('https://boc.test', (async () => new Response('no', { status: 503 })) as unknown as typeof fetch);
    expect(await down()).toEqual(FALLBACK_RATES);
  });
});
