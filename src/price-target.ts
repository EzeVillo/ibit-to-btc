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

/** Bitcoin price at which something is worth what was paid, from how much it changed with Bitcoin at a given price. */
export function breakEvenPrice(change: Decimal, bitcoin: Decimal): Decimal {
  return bitcoin.div(change.plus(1));
}

/** What an IBIT share, or a CEDEAR in Argentina, is worth for each dollar of the Bitcoin price. */
export interface TargetRatios {
  unit: Decimal | null;
  ibit: Decimal;
  /** Price of that share today, or last price of the CEDEAR. */
  today: Decimal | null;
  /** Only for the CEDEAR: Bitcoin price when it had that last price, or the current one if it is not known. */
  bitcoin: Decimal | null;
  /** Only for the CEDEAR: value of the Bitcoin it represents at that same moment, which differs from its price. */
  represented: Decimal | null;
}

export function targetRatios(rates: AnyRates, { bitcoin, cedear }: MarketPrices): TargetRatios {
  const ibit = new Decimal(rates.btcPerShare);
  if (isGlobalRates(rates)) return { unit: ibit, ibit, today: bitcoin?.usd.mul(ibit) ?? null, bitcoin: null, represented: null };
  // The CEDEAR in MEP dollars does not match the Bitcoin it represents; their last difference is assumed to stay.
  const reference = cedear?.bitcoin ?? bitcoin?.usd;
  return { unit: reference && cedear ? cedear.usd.div(reference) : null, ibit, today: cedear?.usd ?? null, bitcoin: reference ?? null, represented: reference?.mul(ibit).div(rates.cedearsPerShare) ?? null };
}
