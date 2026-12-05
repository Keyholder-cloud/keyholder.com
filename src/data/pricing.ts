import { useEffect, useState } from 'react';
import { api, serverMode } from './api';
import { DEFAULT_PRICES, type Prices } from './plans';
import { localPlatform } from '../support/store';

// The Plus and Pro prices a month, set by the super user (Support → Price & promotions).
// The live site asks the server; the browser-only preview uses the sample dashboard's setting.

let cached: Prices | null = null;
export function usePrices(): Prices {
  const local = () => { const p = localPlatform(); return { plusCents: p?.plusCents ?? DEFAULT_PRICES.plusCents, proCents: p?.proCents ?? DEFAULT_PRICES.proCents }; };
  const [prices, setPrices] = useState<Prices>(() => cached ?? (serverMode() ? DEFAULT_PRICES : local()));
  useEffect(() => {
    if (!serverMode()) return;
    api<Prices>('GET', '/api/pricing').then((r) => { cached = r; setPrices(r); }).catch(() => { /* keep the default */ });
  }, []);
  return prices;
}
export { fmtPrice } from './plans';
