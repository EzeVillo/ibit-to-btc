import { GLOBAL_SOURCES, SOURCES } from '../src/rates.ts';
import type { RatesSnapshot } from './snapshot.ts';

/** Answer of the iShares API, with the net assets that match the basket. */
export function fundFacts({ btc = 22.4, asOfDate = 20261008, sharesPerBasket = 40_000 } = {}) {
  const points = { basketAmt: btc, BasketBitcoinAmount: 27.5 * sharesPerBasket, sharesOutstanding: 1_000_000, totalNetAssetsFundLevel: 27_500_000 };
  return { componentsByNameMap: { keyFundFacts: { containersByNameMap: { default: { dataPointsByNameMap:
    Object.fromEntries(Object.entries(points).map(([name, value]) => [name, { value, asOfDate }])) } } } } };
}

export function fixture(): RatesSnapshot {
  const fund = { asOf: '2026-10-08', fetchedAt: '2026-10-08T17:00:00Z', btcPerShare: '0.00056' };
  const quote = { price: '50', fetchedAt: fund.fetchedAt };
  return { version: 1,
    ar: { ...fund, cedearRatio: '10:1', cedearsPerShare: '10', cedearArs: quote, cedearUsd: quote, cedearUsdCcl: quote, sources: SOURCES },
    global: { ...fund, market: 'global', ibitUsd: { ...quote, quotedAt: fund.fetchedAt }, quoteStatus: 'available', sources: GLOBAL_SOURCES },
  };
}
