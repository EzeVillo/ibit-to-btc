import Decimal from 'decimal.js';
import { isGlobalRates } from './rates';
import type { AnyRates, GlobalRates } from './rates';

export interface MarketPrice {
  usd: Decimal;
  /** Time of the Bitcoin price; for the CEDEAR, when it was checked, because Data912 does not report trade times. */
  at: string;
  /** Only for the CEDEAR: Bitcoin price when it last moved. With the stock market closed, Bitcoin goes on without it. */
  bitcoin?: Decimal;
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
    return quote && { usd: new Decimal(quote.price), at: quote.fetchedAt, ...quote.bitcoinUsd && { bitcoin: new Decimal(quote.bitcoinUsd) } };
  };
  return { bitcoin: globalRates && bitcoinPrice(globalRates), cedear: cedearPrice('cedearUsd'), cedearCcl: cedearPrice('cedearUsdCcl') };
}

/** Prices with Bitcoin at another one. The CEDEAR moves in the same proportion since its last movement, so its difference with Bitcoin stays. */
export function pricesAt(bitcoin: Decimal, prices: MarketPrices): MarketPrices {
  const today = prices.bitcoin;
  if (!today) return NO_PRICES;
  const move = (price: MarketPrice | null) => price && { ...price, usd: price.usd.mul(bitcoin).div(price.bitcoin ?? today.usd), bitcoin };
  return { bitcoin: { ...today, usd: bitcoin }, cedear: move(prices.cedear), cedearCcl: move(prices.cedearCcl) };
}

/** How much Bitcoin moved since the last price of the CEDEAR, as a fraction. */
export function bitcoinMove(cedear: MarketPrice | null, { bitcoin }: MarketPrices): Decimal | null {
  return cedear?.bitcoin && bitcoin ? bitcoin.usd.div(cedear.bitcoin).minus(1) : null;
}
