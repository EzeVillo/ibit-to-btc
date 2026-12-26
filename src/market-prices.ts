import Decimal from 'decimal.js';
import { isGlobalRates } from './rates';
import type { AnyRates, GlobalRates } from './rates';

export interface MarketPrice {
  usd: Decimal;
  /** Time of the Bitcoin price; for the CEDEAR, when it was checked, because Data912 does not report trade times. */
  at: string;
}
/** Current prices in dollars. The CEDEAR one is its last price in MEP dollars, only in Argentina. */
export interface MarketPrices { bitcoin: MarketPrice | null; cedear: MarketPrice | null }

export const NO_PRICES: MarketPrices = { bitcoin: null, cedear: null };

/** The international data stores the value of an IBIT share, estimated from this same Bitcoin price. */
function bitcoinPrice({ ibitUsd, holdingsBtc, sharesOutstanding }: GlobalRates): MarketPrice | null {
  return ibitUsd && { usd: new Decimal(ibitUsd.price).mul(sharesOutstanding).div(holdingsBtc), at: ibitUsd.quotedAt };
}

export function marketPrices(rates: AnyRates | null, globalRates: GlobalRates | null): MarketPrices {
  const cedear = rates && !isGlobalRates(rates) ? rates.cedearUsd : null;
  return {
    bitcoin: globalRates && bitcoinPrice(globalRates),
    cedear: cedear && { usd: new Decimal(cedear.price), at: cedear.fetchedAt },
  };
}
