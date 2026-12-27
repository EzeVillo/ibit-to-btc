import Decimal from 'decimal.js';
import { isGlobalRates } from './rates.ts';
import type { AnyRates, CedearQuote, Rates } from './rates.ts';
import { FIRST_CEDEAR_RATIO, SPLITS } from './split-events.ts';
import type { SplitEvent } from './split-events.ts';

/** What a split can change. Bitcoin and satoshis never do. */
export type SplitUnit = keyof SplitEvent['priceBefore'];

/** An event as seen by the holders of one unit: each `from` of them became `to`. */
export interface UnitSplit {
  date: string;
  startsAt: number;
  from: number;
  to: number;
  /** Lowest and highest price in USD that anyone could have paid before it, in the units of that moment. */
  lowest: Decimal;
  highest: Decimal;
}

export function isSplitUnit(type: string): type is SplitUnit {
  return type === 'cedear' || type === 'ibit';
}

export function parseRatio(ratio: string): [number, number] {
  const match = /^([1-9]\d*):([1-9]\d*)$/.exec(ratio);
  if (!match) throw new Error(`El ratio ${ratio} no es válido.`);
  return [Number(match[1]), Number(match[2])];
}

/** Midnight in Argentina. Both markets are closed, so nobody trades in the wrong units. */
function startOf({ date }: SplitEvent): number {
  return Date.parse(`${date}T00:00:00-03:00`);
}

function greatestCommonDivisor(a: number, b: number): number {
  return b ? greatestCommonDivisor(b, a % b) : a;
}

export function cedearRatioAt(time = Date.now()): string {
  return SPLITS.filter(event => startOf(event) <= time).at(-1)?.cedearRatio ?? FIRST_CEDEAR_RATIO;
}

/** The splits in force that changed the number of units held, oldest first. */
export function splitsOf(unit: SplitUnit, time = Date.now()): UnitSplit[] {
  const splits: UnitSplit[] = [];
  let ratio = FIRST_CEDEAR_RATIO;
  let earlier: [Decimal, Decimal] | null = null;
  for (const event of SPLITS) {
    const startsAt = startOf(event);
    if (startsAt > time) break;
    let [to, from] = parseRatio(event.ibit);
    if (unit === 'cedear') {
      // A new ratio can add to the split of the share, or cancel it out.
      const [cedears, shares] = parseRatio(event.cedearRatio);
      const [oldCedears, oldShares] = parseRatio(ratio);
      to *= cedears * oldShares; from *= shares * oldCedears;
    }
    ratio = event.cedearRatio;
    const divisor = greatestCommonDivisor(to, from);
    to /= divisor; from /= divisor;
    // What was bought before the previous event counts too, at its price after it.
    const [low, high] = event.priceBefore[unit].map(price => new Decimal(price));
    const lowest: Decimal = earlier ? Decimal.min(earlier[0], low) : low;
    const highest: Decimal = earlier ? Decimal.max(earlier[1], high) : high;
    earlier = [lowest.mul(from).div(to), highest.mul(from).div(to)];
    if (to !== from) splits.push({ date: event.date, startsAt, from, to, lowest, highest });
  }
  return splits;
}

/** How many units of today each one held before these splits is. */
export function splitFactor(splits: UnitSplit[]): Decimal {
  return splits.reduce((factor, { from, to }) => factor.mul(to).div(from), new Decimal(1));
}

/** Whether someone could have paid that price before the split at `index`, so it may not be adjusted yet. */
function couldBeBefore(price: Decimal, splits: UnitSplit[], index: number): boolean {
  const factor = splitFactor(splits.slice(index));
  return factor.gt(1) ? price.gte(splits[index].lowest) : factor.lt(1) && price.lte(splits[index].highest);
}

/** Index of the last split that an average price in USD may come from before, or -1 if it is surely up to date. */
export function possibleSplitBefore(price: Decimal, splits: UnitSplit[]): number {
  return splits.map((_split, index) => couldBeBefore(price, splits, index)).lastIndexOf(true);
}

/** Only an order of magnitude: it falls about 0.25% a year, while a split at least changes it by a third. */
const BTC_PER_FIRST_SHARE = new Decimal('0.00057');

/** The report can change its units before or after the day of the split, so they are taken from its own value. */
function reportScale(btcPerShare: Decimal, time: number): Decimal {
  const factors = SPLITS.reduce((all, { ibit }) => {
    const [to, from] = parseRatio(ibit);
    return [...all, all.at(-1)!.mul(to).div(from)];
  }, [new Decimal(1)]);
  const distance = (factor: Decimal) => btcPerShare.mul(factor).div(BTC_PER_FIRST_SHARE).ln().abs();
  const reported = factors.reduce((closest, factor) => distance(factor).lt(distance(closest)) ? factor : closest);
  return reported.div(factors[SPLITS.filter(event => startOf(event) <= time).length]);
}

/**
 * The stored data in the units of this moment, whatever the last update did. A CEDEAR without trades since a split only has
 * a price in the old units, so it has none until the first trade.
 */
export function inCurrentUnits<T extends AnyRates>(rates: T, time = Date.now()): T {
  if (!SPLITS.length) return rates;
  const scale = reportScale(new Decimal(rates.btcPerShare), time);
  const btcPerShare = new Decimal(rates.btcPerShare).mul(scale).toDecimalPlaces(18).toFixed();
  if (isGlobalRates(rates)) {
    return { ...rates, btcPerShare, ibitUsd: rates.ibitUsd && { ...rates.ibitUsd, price: new Decimal(rates.ibitUsd.price).mul(scale).toDecimalPlaces(8).toFixed() } };
  }
  const cedearRatio = cedearRatioAt(time);
  const [cedears, shares] = parseRatio(cedearRatio);
  const changedAt = splitsOf('cedear', time).at(-1)?.startsAt ?? 0;
  const current = (quote: CedearQuote | null) => quote && Date.parse(quote.quotedAt ?? quote.fetchedAt) >= changedAt ? quote : null;
  return { ...rates, btcPerShare, cedearRatio, cedearsPerShare: new Decimal(cedears).div(shares).toFixed(),
    cedearUsd: current(rates.cedearUsd), cedearUsdCcl: current(rates.cedearUsdCcl), cedearArs: current(rates.cedearArs) } satisfies Rates as T;
}
