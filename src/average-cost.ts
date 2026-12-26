import Decimal from 'decimal.js';
import { AMOUNT_DECIMAL_PLACES, SATOSHIS_PER_BTC, formatAmount, parseAmount } from './conversion';
import { isGlobalRates } from './rates';
import type { AnyRates } from './rates';
import { decimalSeparator } from './market';
import type { Market } from './market';
import { translator } from './i18n';
import { parseNumericInput } from './numeric-input';
import type { NumericInputRules } from './numeric-input';

/** What a purchase is held as. Its average price is always in USD. */
export type HoldingType = 'btc' | 'sats' | 'cedear' | 'ibit';
export interface Holding { type: HoldingType; name: string; quantity: string; price: string }

export const COST_DECIMAL_PLACES = AMOUNT_DECIMAL_PLACES;
export const MAX_AVERAGE_COST = new Decimal('1e30');

export function holdingTypesFor(market: Market): HoldingType[] {
  return market === 'ar' ? ['btc', 'sats', 'cedear', 'ibit'] : ['btc', 'sats', 'ibit'];
}

/** The first row starts with the instrument each version is about. */
export function defaultHoldingType(market: Market): HoldingType {
  return market === 'ar' ? 'cedear' : 'ibit';
}

export function costFormatHint(market: Market = 'ar'): string {
  return translator(market)(market === 'ar' ? 'costCommaHint' : 'costDotHint');
}
export function getCostInputRules(market: Market = 'ar'): NumericInputRules {
  const t = translator(market);
  return { market, separator: decimalSeparator(market), decimalPlaces: COST_DECIMAL_PLACES, maximum: MAX_AVERAGE_COST,
    separatorMessage: t(market === 'ar' ? 'costCommaError' : 'costDotError'),
    precisionMessage: t('costPrecision'), maximumMessage: t('costMaximum'), zeroMessage: t('costZero') };
}
export const COST_INPUT_RULES = getCostInputRules();

export function parseAverageCost(raw: string, market: Market = 'ar'): Decimal | null {
  return parseNumericInput(raw, getCostInputRules(market));
}

export function formatCost(price: Decimal, market: Market = 'ar'): { text: string; approximate: boolean } {
  return formatAmount(price, 'usd', market);
}

export type HoldingStatus = 'empty' | 'missingPrice' | 'missingQuantity' | 'waiting' | 'complete';
export interface HoldingView {
  status: HoldingStatus;
  /** USD per BTC, known from the price alone. */
  costPerBtc: Decimal | null;
  btc: Decimal | null;
  paid: Decimal | null;
}
export interface AverageCostView {
  rows: HoldingView[];
  costPerBtc: Decimal | null;
  btc: Decimal | null;
  paid: Decimal | null;
  /** Rows with data that the result leaves out. */
  omitted: number;
  waiting: boolean;
  usesReport: boolean;
}

/** An unfinished or zero field counts as missing while it is being typed. */
function positive(parse: () => Decimal | null): Decimal | null {
  try { const value = parse(); return value?.gt(0) ? value : null; } catch { return null; }
}

function needsReport(type: HoldingType): boolean {
  return type === 'cedear' || type === 'ibit';
}

/** BTC represented by the unit that the price refers to; satoshis are priced per BTC. */
function btcPerPricedUnit(type: HoldingType, rates: AnyRates | null): Decimal | null {
  if (!needsReport(type)) return new Decimal(1);
  if (!rates) return null;
  const btcPerShare = new Decimal(rates.holdingsBtc).div(rates.sharesOutstanding);
  if (type === 'ibit') return btcPerShare;
  return isGlobalRates(rates) ? null : btcPerShare.div(rates.cedearsPerShare);
}

function viewHolding(holding: Holding, rates: AnyRates | null, market: Market): HoldingView {
  const none = { costPerBtc: null, btc: null, paid: null };
  if (!holding.quantity && !holding.price) return { status: 'empty', ...none };
  const quantity = positive(() => parseAmount(holding.quantity, holding.type, market));
  const price = positive(() => parseAverageCost(holding.price, market));
  if (!price) return { status: 'missingPrice', ...none };
  const btcPerUnit = btcPerPricedUnit(holding.type, rates);
  if (!btcPerUnit) return { status: quantity ? 'waiting' : 'missingQuantity', ...none };
  const costPerBtc = price.div(btcPerUnit);
  if (!quantity) return { ...none, status: 'missingQuantity', costPerBtc };
  const pricedUnits = holding.type === 'sats' ? quantity.div(SATOSHIS_PER_BTC) : quantity;
  return { status: 'complete', costPerBtc, btc: pricedUnits.mul(btcPerUnit), paid: pricedUnits.mul(price) };
}

/** Total paid divided by total BTC; averaging the prices would ignore how much was bought at each one. */
export function calculateAverageCost(holdings: Holding[], rates: AnyRates | null, market: Market): AverageCostView {
  const rows = holdings.map(holding => viewHolding(holding, rates, market));
  const used = rows.flatMap((row, index) => row.status === 'empty' ? [] : [{ row, type: holdings[index].type }]);
  const waiting = used.some(({ row, type }) => needsReport(type) && !rates && row.status !== 'missingPrice');
  const result = { rows, waiting, costPerBtc: null, btc: null, paid: null, omitted: 0, usesReport: false };

  // A single purchase needs no quantity: its own cost per BTC is the average.
  if (used.length === 1 && used[0].row.costPerBtc) {
    const { costPerBtc, btc, paid } = used[0].row;
    return { ...result, costPerBtc, btc, paid, usesReport: needsReport(used[0].type) };
  }
  const complete = used.filter(({ row }) => row.status === 'complete');
  const omitted = used.length - complete.length;
  if (!complete.length) return { ...result, omitted };
  const btc = Decimal.sum(...complete.map(({ row }) => row.btc!));
  const paid = Decimal.sum(...complete.map(({ row }) => row.paid!));
  return { ...result, btc, paid, costPerBtc: paid.div(btc), omitted, usesReport: complete.some(({ type }) => needsReport(type)) };
}
