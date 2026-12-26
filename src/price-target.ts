import Decimal from 'decimal.js';
import type { MarketPrices } from './market-prices';
import { isGlobalRates } from './rates';
import type { AnyRates } from './rates';

/** Bitcoin prices of the reference table, in USD. */
export const REFERENCE_PRICES = [50_000, 75_000, 100_000, 150_000, 200_000, 500_000, 1_000_000];
const DEFAULT_EXAMPLE_PRICE = 100_000;
/** A closer price would barely differ from today's. */
const MINIMUM_EXAMPLE_RISE = '1.1';

/** Bitcoin price the page starts with: the first reference price at least 10% above today's. */
export function examplePrice(today: Decimal | null): number {
  if (!today) return DEFAULT_EXAMPLE_PRICE;
  return REFERENCE_PRICES.find(price => today.mul(MINIMUM_EXAMPLE_RISE).lte(price)) ?? REFERENCE_PRICES.at(-1)!;
}

/** What an IBIT share, or a CEDEAR in Argentina, is worth for each dollar of the Bitcoin price. */
export interface TargetRatios {
  unit: Decimal | null;
  ibit: Decimal;
  /** Price of that share or CEDEAR today. */
  today: Decimal | null;
  /** Only for the CEDEAR: value today of the Bitcoin it represents, which differs from its price. */
  represented: Decimal | null;
}

export function targetRatios(rates: AnyRates, { bitcoin, cedear }: MarketPrices): TargetRatios {
  const ibit = new Decimal(rates.holdingsBtc).div(rates.sharesOutstanding);
  if (isGlobalRates(rates)) return { unit: ibit, ibit, today: bitcoin?.usd.mul(ibit) ?? null, represented: null };
  // The CEDEAR in MEP dollars does not match the Bitcoin it represents; today's difference is assumed to stay.
  return { unit: bitcoin && cedear ? cedear.usd.div(bitcoin.usd) : null, ibit, today: cedear?.usd ?? null, represented: bitcoin?.usd.mul(ibit).div(rates.cedearsPerShare) ?? null };
}
