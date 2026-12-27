import Decimal from 'decimal.js';
import { AMOUNT_DECIMAL_PLACES, SATOSHIS_PER_BTC, formatAmount, parseAmount } from './conversion';
import { NO_PRICES } from './market-prices';
import type { MarketPrices } from './market-prices';
import { isGlobalRates } from './rates';
import type { AnyRates } from './rates';
import { decimalSeparator } from './market';
import type { Market } from './market';
import { translator } from './i18n';
import { parseNumericInput } from './numeric-input';
import type { NumericInputRules } from './numeric-input';
import { isSplitUnit, possibleSplitBefore, splitsOf } from './splits';

/** What a purchase is held as. Its average price and total paid are always in USD. */
export type HoldingType = 'btc' | 'sats' | 'cedear' | 'ibit';
/** At most two of the three numbers are typed; the other one is calculated. */
export type HoldingNumber = 'quantity' | 'price' | 'paid';
/** Either one turns a purchase in pesos into dollars: the exchange rate, or the Bitcoin price in USD at that time. */
export type RateNumber = 'dollar' | 'bitcoin';
/** At most one of the two is typed; the other one is calculated. */
export type PesoRate = Record<RateNumber, string>;
export interface Holding extends Record<HoldingNumber, string> {
  type: HoldingType;
  name: string;
  /** Only in purchases paid in pesos, whose price and total are in pesos. */
  pesos?: PesoRate;
  /** Only in CEDEARs paid in CCL dollars, which are also valued in CCL. The others are valued in MEP. */
  ccl?: true;
  /**
   * When its type or one of its numbers was last typed. After a split, it tells which purchases are still in the old units.
   * Opening the page does not change it: someone could visit between the split and the release that knows about it.
   */
  editedAt?: string;
  /** Its numbers are known to be in the units after the last split, because they were converted or the person said so. */
  splitChecked?: true;
  /** What was typed before that changed the numbers, to be able to choose again. */
  beforeSplit?: Record<HoldingNumber, string>;
}

/** Only these are priced per BTC. The CEDEAR and IBIT have their own market price, so Bitcoin's would give a wrong rate. */
export function acceptsBitcoinRate(type: HoldingType): boolean {
  return type === 'btc' || type === 'sats';
}

export function isEmptyHolding({ quantity, price, paid }: Holding): boolean {
  return !quantity && !price && !paid;
}

/** Number to leave out when all three are filled. The quantity stays: price and total say the same in two ways. */
export function redundantNumber({ quantity, price, paid }: Holding, typed: HoldingNumber): HoldingNumber | null {
  if (!quantity || !price || !paid) return null;
  return typed === 'price' ? 'paid' : 'price';
}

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

/** One sign for the whole text, however many of its values are rounded. */
export function approximately(text: string, ...values: ReturnType<typeof formatAmount>[]): string {
  return `${values.some(value => value.approximate && !value.text.startsWith('<')) ? '≈ ' : ''}${text}`;
}

export type HoldingStatus = 'empty' | 'missingPrice' | 'missingUnits' | 'missingRate' | 'missingQuantity' | 'waiting' | 'checkSplit' | 'complete';
/** What it is worth today and how much that changed over the price paid, as a fraction. */
interface Valuation { value: Decimal | null; change: Decimal | null }
export interface HoldingView extends Valuation {
  status: HoldingStatus;
  /** USD per BTC, known from the price alone. */
  costPerBtc: Decimal | null;
  btc: Decimal | null;
  paid: Decimal | null;
  /** The number that follows from the two typed ones; it does not need the report. */
  calculated: { field: HoldingNumber; value: Decimal } | null;
  /** The same for the exchange rate and the Bitcoin price of a purchase in pesos. */
  calculatedRate: { field: RateNumber; value: Decimal } | null;
  /** Total paid in pesos, before converting it. */
  paidPesos: Decimal | null;
  /** Price per unit and total in dollars, which do not need the report either. */
  usd: { price: Decimal; paid: Decimal | null } | null;
}
/** All the complete purchases paid in one currency, with their amounts in USD. */
export interface CurrencyAverage extends Valuation {
  currency: 'ars' | 'usd';
  /** The same purchases in pesos, as they were paid. */
  pesos: { paid: Decimal; costPerBtc: Decimal } | null;
  btc: Decimal;
  paid: Decimal;
  costPerBtc: Decimal;
}
export interface AverageCostView extends Valuation {
  rows: HoldingView[];
  /** Empty without purchases in pesos, because it would repeat the result. */
  currencies: CurrencyAverage[];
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

/** BTC represented by the unit that the price refers to; satoshis are priced per BTC. */
function btcPerPricedUnit(type: HoldingType, rates: AnyRates | null): Decimal | null {
  if (!isSplitUnit(type)) return new Decimal(1);
  if (!rates) return null;
  const btcPerShare = new Decimal(rates.btcPerShare);
  if (type === 'ibit') return btcPerShare;
  return isGlobalRates(rates) ? null : btcPerShare.div(rates.cedearsPerShare);
}

/** Converts a price in pesos with the exchange rate, or takes the Bitcoin price typed as it is. */
function priceInDollars({ type, pesos }: Holding, price: Decimal, market: Market): Pick<HoldingView, 'calculatedRate'> & { usd: Decimal | null } {
  const dollar = positive(() => parseAverageCost(pesos!.dollar, market));
  const usd = dollar && price.div(dollar);
  if (!acceptsBitcoinRate(type)) return { usd, calculatedRate: null };
  if (usd) return { usd, calculatedRate: { field: 'bitcoin', value: usd } };
  const bitcoin = positive(() => parseAverageCost(pesos!.bitcoin, market));
  return { usd: bitcoin, calculatedRate: bitcoin && { field: 'dollar', value: price.div(bitcoin) } };
}

/** The three numbers, with the one that follows from the two typed; units are those that the price refers to. */
export function holdingNumbers(holding: Holding, market: Market): { units: Decimal | null; price: Decimal | null; paid: Decimal | null; calculated: HoldingView['calculated'] } {
  const unitsPerPricedUnit = holding.type === 'sats' ? SATOSHIS_PER_BTC : 1;
  const units = positive(() => parseAmount(holding.quantity, holding.type, market))?.div(unitsPerPricedUnit) ?? null;
  const price = positive(() => parseAverageCost(holding.price, market));
  const paid = positive(() => parseAverageCost(holding.paid, market));
  if (units && price) { const value = units.mul(price); return { units, price, paid: value, calculated: { field: 'paid', value } }; }
  if (units && paid) { const value = paid.div(units); return { units, price: value, paid, calculated: { field: 'price', value } }; }
  if (price && paid) { const value = paid.div(price); return { units: value, price, paid, calculated: { field: 'quantity', value: value.mul(unitsPerPricedUnit) } }; }
  return { units, price, paid, calculated: null };
}

/** Average price in USD, once there is enough data to know it. */
export function dollarPrice(holding: Holding, market: Market): Decimal | null {
  const { price } = holdingNumbers(holding, market);
  return price && (holding.pesos ? priceInDollars(holding, price, market).usd : price);
}

/** The quantity and the price may be in different units, which would show a gain or a loss that does not exist. */
function needsSplitCheck({ type, splitChecked }: Holding, price: Decimal): boolean {
  return isSplitUnit(type) && !splitChecked && possibleSplitBefore(price, splitsOf(type)) >= 0;
}

function viewHolding(holding: Holding, rates: AnyRates | null, market: Market, prices: MarketPrices): HoldingView {
  const none = { costPerBtc: null, btc: null, paid: null, paidPesos: null, calculated: null, calculatedRate: null, usd: null, value: null, change: null };
  if (isEmptyHolding(holding)) return { status: 'empty', ...none };
  const { units, calculated, ...typed } = holdingNumbers(holding, market);
  let { price, paid } = typed;
  if (!price) return { status: paid ? 'missingUnits' : 'missingPrice', ...none };
  let calculatedRate: HoldingView['calculatedRate'] = null;
  const paidPesos = holding.pesos ? paid : null;
  if (holding.pesos) {
    const rate = priceInDollars(holding, price, market);
    if (!rate.usd) return { ...none, status: 'missingRate', calculated };
    calculatedRate = rate.calculatedRate;
    paid = paid && paid.mul(rate.usd).div(price);
    price = rate.usd;
  }
  const usd = { price, paid };
  if (needsSplitCheck(holding, price)) return { ...none, status: 'checkSplit', calculated, calculatedRate, usd };
  const btcPerUnit = btcPerPricedUnit(holding.type, rates);
  if (!btcPerUnit) return { ...none, status: units ? 'waiting' : 'missingQuantity', calculated, calculatedRate, usd };
  const costPerBtc = price.div(btcPerUnit);
  // The CEDEAR has its own market price, which can differ from the Bitcoin it represents. Valuing a purchase in CCL at the
  // MEP price would show the difference between both dollars as a gain.
  const priceToday = holding.type === 'cedear' ? (holding.ccl ? prices.cedearCcl : prices.cedear)?.usd : prices.bitcoin?.usd.mul(btcPerUnit);
  const change = priceToday?.div(price).minus(1) ?? null;
  if (!units) return { ...none, status: 'missingQuantity', costPerBtc, calculatedRate, usd, change };
  return { status: 'complete', costPerBtc, btc: units.mul(btcPerUnit), paid, paidPesos, calculated, calculatedRate, usd, value: priceToday?.mul(units) ?? null, change };
}

/** Without the price of one of them, a total would show a loss that does not exist. */
function valuation(rows: HoldingView[], paid: Decimal): Valuation {
  const values = rows.flatMap(row => row.value ?? []);
  const value = values.length === rows.length ? Decimal.sum(...values) : null;
  return { value, change: value?.div(paid).minus(1) ?? null };
}

function averagesByCurrency(rows: HoldingView[]): CurrencyAverage[] {
  if (!rows.some(row => row.paidPesos)) return [];
  const groups = [{ currency: 'ars' as const, rows: rows.filter(row => row.paidPesos) }, { currency: 'usd' as const, rows: rows.filter(row => !row.paidPesos) }];
  return groups.filter(group => group.rows.length).map(({ currency, rows }) => {
    const btc = Decimal.sum(...rows.map(row => row.btc!));
    const paid = Decimal.sum(...rows.map(row => row.paid!));
    const paidPesos = currency === 'ars' ? Decimal.sum(...rows.map(row => row.paidPesos!)) : null;
    return { currency, pesos: paidPesos && { paid: paidPesos, costPerBtc: paidPesos.div(btc) }, btc, paid, costPerBtc: paid.div(btc), ...valuation(rows, paid) };
  });
}

/** Total paid divided by total BTC; averaging the prices would ignore how much was bought at each one. */
export function calculateAverageCost(holdings: Holding[], rates: AnyRates | null, market: Market, prices: MarketPrices = NO_PRICES): AverageCostView {
  const rows = holdings.map(holding => viewHolding(holding, rates, market, prices));
  const used = rows.flatMap((row, index) => row.status === 'empty' ? [] : [{ row, type: holdings[index].type }]);
  const waiting = used.some(({ row, type }) => isSplitUnit(type) && !rates && (row.status === 'waiting' || row.status === 'missingQuantity'));
  const result = { rows, currencies: [], waiting, costPerBtc: null, btc: null, paid: null, value: null, change: null, omitted: 0, usesReport: false };

  // A single purchase needs no quantity: its own cost per BTC is the average.
  if (used.length === 1 && used[0].row.costPerBtc) {
    const { costPerBtc, btc, paid, value, change } = used[0].row;
    return { ...result, currencies: averagesByCurrency(btc ? [used[0].row] : []), costPerBtc, btc, paid, value, change, usesReport: isSplitUnit(used[0].type) };
  }
  const complete = used.filter(({ row }) => row.status === 'complete');
  const omitted = used.length - complete.length;
  if (!complete.length) return { ...result, omitted };
  const btc = Decimal.sum(...complete.map(({ row }) => row.btc!));
  const paid = Decimal.sum(...complete.map(({ row }) => row.paid!));
  return { ...result, currencies: averagesByCurrency(complete.map(({ row }) => row)), btc, paid, ...valuation(complete.map(({ row }) => row), paid), costPerBtc: paid.div(btc), omitted, usesReport: complete.some(({ type }) => isSplitUnit(type)) };
}
