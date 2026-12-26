import Decimal from 'decimal.js';
import type { MarketPrices } from './market-prices';
import { isGlobalRates } from './rates';
import type { AnyRates } from './rates';

/** Bitcoin prices of the reference table, in USD. */
export const REFERENCE_PRICES = [50_000, 75_000, 100_000, 150_000, 200_000, 500_000, 1_000_000];

/** What an IBIT share, or a CEDEAR in Argentina, is worth for each dollar of the Bitcoin price. */
export interface TargetRatios {
  unit: Decimal;
  ibit: Decimal;
  /** Bitcoin price today. */
  bitcoin: Decimal | null;
  /** Market price of the CEDEAR, which can differ from the Bitcoin it represents. */
  cedear: Decimal | null;
}

export function targetRatios(rates: AnyRates, { bitcoin, cedear }: MarketPrices): TargetRatios {
  const ibit = new Decimal(rates.holdingsBtc).div(rates.sharesOutstanding);
  // The average cost converts CEDEARs the same way, so a price means the same Bitcoin on both pages.
  const unit = isGlobalRates(rates) ? ibit : ibit.div(rates.cedearsPerShare);
  return { unit, ibit, bitcoin: bitcoin?.usd ?? null, cedear: cedear?.usd ?? null };
}
