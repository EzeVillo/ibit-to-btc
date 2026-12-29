import Decimal from 'decimal.js';

Decimal.set({ precision: 50, rounding: Decimal.ROUND_HALF_UP });

/** 'cedearRatio' is only read from snapshots stored while the ratio was fetched automatically. */
export type RefreshFailure = 'holdings' | 'cedearRatio' | 'cedearArs' | 'cedearUsd' | 'cedearUsdCcl' | 'ibitUsd';

interface SourceFreshness {
  holdingsFetchedAt?: string;
  refreshFailures?: RefreshFailure[];
}

export interface CedearQuote {
  price: string;
  fetchedAt: string;
  /** Data912 does not report trade times: this is the check that last detected a movement. Absent until the first one. */
  quotedAt?: string;
  /** Bitcoin price at that movement, to compare both at the same moment. Absent if it was not known. */
  bitcoinUsd?: string;
  /** Trades of the session, which reveal a movement even when the price is the same. */
  operations?: number;
  /** Checks in a row with the market open and without a movement. */
  idleChecks?: number;
}

export interface Rates extends SourceFreshness {
  asOf: string;
  fetchedAt: string;
  btcPerShare: string;
  cedearsPerShare: string;
  cedearRatio: string;
  cedearUsd: CedearQuote | null;
  cedearUsdCcl: CedearQuote | null;
  cedearArs: CedearQuote | null;
  /** Whether BYMA confirmed if the market was open, or its usual schedule was assumed. */
  sessionSource?: 'byma' | 'estimated';
  /** Last valid answer from BYMA. */
  sessionCheckedAt?: string;
  /** Last check with the market open, or that found a trade, and the Bitcoin price then. It dates a price found later, if Data912 was down. */
  lastTrading?: { checkedAt: string; bitcoinUsd?: string };
  sources: { fund: string; holdings: string; cedear: string; quotes: string };
}

export interface GlobalRates extends SourceFreshness {
  market: 'global';
  asOf: string;
  fetchedAt: string;
  btcPerShare: string;
  /** Estimated from the BTC per share and the Bitcoin price; quotedAt is the time of the Bitcoin price. */
  ibitUsd: { price: string; fetchedAt: string; quotedAt: string } | null;
  quoteStatus: 'available' | 'unavailable';
  sources: { fund: string; holdings: string; quotes: string };
}

export type AnyRates = Rates | GlobalRates;

export function isGlobalRates(rates: AnyRates): rates is GlobalRates {
  return 'market' in rates && rates.market === 'global';
}

export const SOURCES = {
  fund: 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf',
  /** The API behind the fund page. It gives the BTC of a creation basket without rounding. */
  holdings: 'https://www.blackrock.com/varnish-api/blk-one01-product-data/product-data/api/v2/get-product-data?appType=PRODUCT_PAGE&appSubType=ISHARES&targetSite=us-ishares&locale=en_US&portfolioId=333011&component=keyFundFacts',
  cedear: 'https://www.comafi.com.ar/custodiaglobal/Programas-CEDEARs-2483.note.aspx',
  quotes: 'https://data912.com/live/arg_cedears',
} as const;

export const GLOBAL_SOURCES = {
  fund: SOURCES.fund,
  holdings: SOURCES.holdings,
  quotes: 'https://alternative.me/crypto/',
} as const;

/** Only accepted so snapshots stored before the change of source remain readable until the next refresh. */
const PREVIOUS_GLOBAL_QUOTES = 'https://finnhub.io/docs/api/quote';

/** The same, for the report that gave the fund's BTC and its shares outstanding, which iShares publishes a day late. */
const PREVIOUS_HOLDINGS = 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf/latest-holdings.csv';

function isPositiveDecimal(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) && new Decimal(value).gt(0);
}

function upgradeHoldings(value: object): object {
  const { holdingsBtc, sharesOutstanding, ...data } = value as { holdingsBtc?: unknown; sharesOutstanding?: unknown; sources?: { holdings?: unknown } };
  if (data.sources?.holdings !== PREVIOUS_HOLDINGS || !isPositiveDecimal(holdingsBtc) || !isPositiveDecimal(sharesOutstanding)) return value;
  return { ...data, btcPerShare: new Decimal(holdingsBtc).div(sharesOutstanding).toDecimalPlaces(18).toFixed(), sources: { ...data.sources, holdings: SOURCES.holdings } };
}

export function validateGlobalRates(value: unknown): GlobalRates {
  if (!value || typeof value !== 'object') throw new Error('Invalid fund data.');
  const data = upgradeHoldings(value) as Partial<GlobalRates>;
  validateFreshness(data, ['holdings', 'ibitUsd']);
  if (data.market !== 'global' || typeof data.asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.asOf)
    || !Number.isFinite(Date.parse(`${data.asOf}T00:00:00Z`))
    || new Date(`${data.asOf}T00:00:00Z`).toISOString().slice(0, 10) !== data.asOf
    || !validTimestamp(data.fetchedAt)) throw new Error('Invalid fund date.');
  if (!isPositiveDecimal(data.btcPerShare) || new Decimal(data.btcPerShare).gte(1)) throw new Error('Invalid IBIT equivalent.');
  if (!data.sources || data.sources.fund !== GLOBAL_SOURCES.fund || data.sources.holdings !== GLOBAL_SOURCES.holdings
    || ![GLOBAL_SOURCES.quotes, PREVIOUS_GLOBAL_QUOTES].includes(data.sources.quotes)) {
    throw new Error('Unverified data source.');
  }
  if (!['available', 'unavailable'].includes(data.quoteStatus ?? '')) throw new Error('Invalid quote status.');
  if (data.ibitUsd !== null) {
    const quote = data.ibitUsd;
    if (!quote || typeof quote.price !== 'string' || !/^\d+(?:\.\d+)?$/.test(quote.price)
      || !new Decimal(quote.price).gt(0) || new Decimal(quote.price).gt('1000000000')
      || !validTimestamp(quote.fetchedAt) || !validTimestamp(quote.quotedAt)
      || Date.parse(quote.quotedAt) > Date.parse(quote.fetchedAt) + 5 * 60_000
      || data.quoteStatus !== 'available') throw new Error('Invalid IBIT quote.');
  } else if (data.quoteStatus === 'available') throw new Error('Missing IBIT quote.');
  return data as GlobalRates;
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

/** It is absent if it was not known. */
function validBitcoinPrice(value: unknown): boolean {
  return value === undefined || (isPositiveDecimal(value) && new Decimal(value).lte('1000000000'));
}

function validateFreshness(data: SourceFreshness, allowed: RefreshFailure[]): void {
  if (data.holdingsFetchedAt !== undefined && !validTimestamp(data.holdingsFetchedAt)) throw new Error('Invalid report retrieval date.');
  if (data.refreshFailures !== undefined && (!Array.isArray(data.refreshFailures)
    || data.refreshFailures.some(source => !allowed.includes(source)))) throw new Error('Invalid source refresh status.');
}

export function validateRates(value: unknown): Rates {
  if (!value || typeof value !== 'object') throw new Error('Datos de equivalencia inválidos.');
  if ('market' in value && value.market !== 'ar') throw new Error('Datos de mercado argentino inválidos.');
  const data = upgradeHoldings(value) as Partial<Rates>;
  validateFreshness(data, ['holdings', 'cedearRatio', 'cedearArs', 'cedearUsd', 'cedearUsdCcl']);
  if (typeof data.asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.asOf)
    || !Number.isFinite(Date.parse(`${data.asOf}T00:00:00Z`))
    || typeof data.fetchedAt !== 'string' || !Number.isFinite(Date.parse(data.fetchedAt))) {
    throw new Error('La fuente no incluyó una fecha válida.');
  }
  if (new Date(`${data.asOf}T00:00:00Z`).toISOString().slice(0, 10) !== data.asOf) {
    throw new Error('La fecha del informe no es válida.');
  }
  if (!isPositiveDecimal(data.cedearsPerShare) || new Decimal(data.cedearsPerShare).gt('1000000000000000')) {
    throw new Error('La fuente no incluyó una equivalencia válida.');
  }
  if (!isPositiveDecimal(data.btcPerShare) || new Decimal(data.btcPerShare).gte(1)) throw new Error('La equivalencia de IBIT no es válida.');
  if (typeof data.cedearRatio !== 'string' || !/^\d+:\d+$/.test(data.cedearRatio)
    || !data.sources || data.sources.fund !== SOURCES.fund || data.sources.quotes !== SOURCES.quotes
    || data.sources.holdings !== SOURCES.holdings || data.sources.cedear !== SOURCES.cedear) {
    throw new Error('No se pudo verificar la fuente de las equivalencias.');
  }
  if (data.sessionCheckedAt !== undefined && !validTimestamp(data.sessionCheckedAt)) throw new Error('La fecha de consulta a BYMA no es válida.');
  if (data.lastTrading !== undefined && (!validTimestamp(data.lastTrading?.checkedAt) || !validBitcoinPrice(data.lastTrading.bitcoinUsd))) {
    throw new Error('La última consulta con operaciones no es válida.');
  }
  const [cedearUnits, shareUnits] = data.cedearRatio.split(':');
  if (!new Decimal(shareUnits).gt(0) || !new Decimal(cedearUnits).div(shareUnits).eq(data.cedearsPerShare)) {
    throw new Error('El ratio de CEDEAR no coincide con su equivalencia.');
  }
  for (const key of ['cedearUsd', 'cedearUsdCcl', 'cedearArs'] as const) {
    const quote = data[key];
    if (quote === null) continue;
    if (!quote || typeof quote.price !== 'string' || !/^\d+(?:\.\d+)?$/.test(quote.price)
      || !new Decimal(quote.price).gt(0) || new Decimal(quote.price).gt('1000000000')
      || typeof quote.fetchedAt !== 'string' || !Number.isFinite(Date.parse(quote.fetchedAt))
      || (quote.quotedAt !== undefined && (!validTimestamp(quote.quotedAt) || Date.parse(quote.quotedAt) > Date.parse(quote.fetchedAt)))
      || !validBitcoinPrice(quote.bitcoinUsd)
      || [quote.operations, quote.idleChecks].some(count => count !== undefined && (!Number.isSafeInteger(count) || count < 0))) {
      throw new Error('La cotización del CEDEAR no es válida.');
    }
  }
  return data as Rates;
}
