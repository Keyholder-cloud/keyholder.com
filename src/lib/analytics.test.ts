import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ACTION_EVENTS, unitsBand, withTracking } from './analytics';

describe('analytics', () => {
  it('every tracked action exists in the store', () => {
    const src = readFileSync(new URL('../data/store.tsx', import.meta.url), 'utf8');
    const missing = Object.keys(ACTION_EVENTS).filter((n) => !new RegExp(`\\b${n}\\s*[:(]|\\b${n}\\s*=`).test(src));
    expect(missing).toEqual([]);
  });
  it('event names fit Google Analytics rules', () => {
    for (const ev of Object.values(ACTION_EVENTS)) expect(ev).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });
  it('wrapped actions still return their result and keep other actions', () => {
    const acts = { logPayment: (x: number) => x * 2, other: () => 'same' };
    const w = withTracking(acts);
    expect(w.logPayment(4)).toBe(8);
    expect(w.other).toBe(acts.other);
  });
  it('groups unit counts', () => {
    expect([0, 1, 3, 8, 20, 99].map(unitsBand)).toEqual(['0', '1-2', '3-5', '6-10', '11-25', '26+']);
  });
});
