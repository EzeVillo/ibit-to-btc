import Decimal from 'decimal.js';
import { isGlobalRates } from './rates';
import type { AnyRates, GlobalRates } from './rates';

export interface MarketPrice {
  usd: Decimal;
  /** Time of the Bitcoin price; for the CEDEAR, when it was checked, because Data912 does not report trade times. */
  at: string;
}
/** Current prices in dollars. The CEDEAR ones, only in Argentina, are its last prices in MEP and in CCL dollars. */
export interface MarketPrices { bitcoin: MarketPrice | null; cedear: MarketPrice | null; cedearCcl: MarketPrice | null }

export const NO_PRICES: MarketPrices = { bitcoin: null, cedear: null, cedearCcl: null };

/** The international data stores the value of an IBIT share, estimated from this same Bitcoin price. */
function bitcoinPrice({ ibitUsd, btcPerShare }: GlobalRates): MarketPrice | null {
  return ibitUsd && { usd: new Decimal(ibitUsd.price).div(btcPerShare), at: ibitUsd.quotedAt };
}

export function marketPrices(rates: AnyRates | null, globalRates: GlobalRates | null): MarketPrices {
  const cedearPrice = (key: 'cedearUsd' | 'cedearUsdCcl'): MarketPrice | null => {
    const quote = rates && !isGlobalRates(rates) ? rates[key] : null;
    return quote && { usd: new Decimal(quote.price), at: quote.fetchedAt };
  };
  return { bitcoin: globalRates && bitcoinPrice(globalRates), cedear: cedearPrice('cedearUsd'), cedearCcl: cedearPrice('cedearUsdCcl') };
}
