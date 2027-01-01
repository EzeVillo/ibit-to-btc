import Decimal from 'decimal.js';
import { GLOBAL_SOURCES, SOURCES, validateGlobalRates, validateRates } from '../src/rates.ts';
import type { AnyRates, CedearQuote, GlobalRates, Rates, RefreshFailure } from '../src/rates.ts';
import { STALE_AFTER_MS } from '../shared/snapshot.ts';
import type { RatesSnapshot } from '../shared/snapshot.ts';
import { errorReason } from '../shared/error-reason.ts';
import { fetchSession } from './byma-session.ts';
import { manualCedearRatio } from './cedear-ratio.ts';

/** Shares that a creation basket has had since the fund started. */
const INITIAL_SHARES_PER_BASKET = 40_000;

/**
 * iShares only states the size of a basket in a text, so it is calculated: its dollars divided by the net assets per share.
 * The result is almost exact, and a split can only multiply or divide the initial size by a whole number.
 */
function sharesPerBasket(dollars: Decimal, shares: Decimal, netAssets: Decimal): Decimal {
  const estimate = dollars.mul(shares).div(netAssets);
  const growth = estimate.div(INITIAL_SHARES_PER_BASKET);
  const size = growth.gte(1) ? growth.round().mul(INITIAL_SHARES_PER_BASKET) : new Decimal(INITIAL_SHARES_PER_BASKET).div(growth.pow(-1).round());
  if (estimate.div(size).minus(1).abs().gt('0.02')) throw new Error('No se pudo determinar la cantidad de cuotas por canasta de iShares.');
  return size;
}

/** A report still incomplete at 03:00 in Argentina on the day after its date is a failure. The two delays seen ended by 23:15. */
const reportDeadline = (date: string) => Date.parse(`${date}T03:00:00-03:00`) + 24 * 60 * 60_000;

function reportDate(date: string): string {
  const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(date) ?? [];
  if (!year) throw new Error('La fecha de iShares no es válida.');
  return `${year}-${month}-${day}`;
}

/**
 * BTC per share from the fund's creation basket. The total BTC divided by the shares outstanding is not used because iShares
 * publishes those shares "as of the prior day": when money moved in or out of the fund, it was off by up to 1%.
 *
 * iShares can take over an hour to update every figure. Until then the last complete report, if it is the one stored, is
 * still the current one. Once it counts as a failure, only a complete report ends it, not the next one starting. The mixed
 * figures are never used: on the day of a split they would give a wrong result.
 */
export function parseHoldings(value: unknown, previous?: Pick<Rates, 'asOf' | 'btcPerShare' | 'holdingsFetchedAt'>, now = Date.now()): Pick<Rates, 'asOf' | 'btcPerShare'> {
  const component = (value as { componentsByNameMap?: { keyFundFacts?: { containersByNameMap?: { default?: { dataPointsByNameMap?: Record<string, { value?: unknown; asOfDate?: unknown }> } } } } } | null)
    ?.componentsByNameMap?.keyFundFacts?.containersByNameMap?.default?.dataPointsByNameMap;
  const read = (name: string) => {
    const { value: number, asOfDate } = component?.[name] ?? {};
    if (typeof number !== 'number' || !Number.isFinite(number) || number <= 0) throw new Error(`Falta un dato en la ficha de iShares: ${name}.`);
    return { number: new Decimal(number), date: String(asOfDate) };
  };
  // Despite its name, BasketBitcoinAmount is the basket in dollars; basketAmt is the one in BTC.
  const [btc, dollars, shares, netAssets] = ['basketAmt', 'BasketBitcoinAmount', 'sharesOutstanding', 'totalNetAssetsFundLevel'].map(read);
  const dates = [btc, dollars, shares, netAssets].map(({ date }) => reportDate(date)).sort();
  const [complete, incoming] = [dates[0], dates[dates.length - 1]];
  if (complete !== incoming) {
    const answering = previous?.holdingsFetchedAt && now - Date.parse(previous.holdingsFetchedAt) <= STALE_AFTER_MS;
    if (previous?.asOf === complete && answering && now < reportDeadline(incoming)) return { asOf: previous.asOf, btcPerShare: previous.btcPerShare };
    throw new Error('Los datos de iShares tienen fechas distintas.');
  }
  // Validate at the source boundary so a malformed answer can retain the previous one.
  const valid = validateGlobalRates({ asOf: complete, btcPerShare: btc.number.div(sharesPerBasket(dollars.number, shares.number, netAssets.number)).toDecimalPlaces(18).toFixed(),
    market: 'global', fetchedAt: new Date().toISOString(), ibitUsd: null, quoteStatus: 'unavailable', sources: GLOBAL_SOURCES });
  return { asOf: valid.asOf, btcPerShare: valid.btcPerShare };
}

/** The snapshot only records which source failed: the reason is in these logs. */
const logFailure = (source: 'holdings' | 'bitcoin' | 'cedear', reason: string, symbol?: string) =>
  console.warn('Rates source refresh failed.', { source, ...symbol && { symbol }, reason });

async function retainSource<T>(source: 'holdings', request: Promise<T>, previous: T | null, failures: RefreshFailure[]): Promise<T> {
  try { return await request; }
  catch (error) {
    logFailure(source, errorReason(error));
    if (previous === null) throw error;
    failures.push(source);
    return previous;
  }
}

function readHoldings(request: Promise<string>, previous: AnyRates | undefined, failures: RefreshFailure[]) {
  return retainSource('holdings', request.then(body => ({ ...parseHoldings(JSON.parse(body), previous), holdingsFetchedAt: new Date().toISOString() })),
    previous ? { asOf: previous.asOf, btcPerShare: previous.btcPerShare,
      holdingsFetchedAt: previous.holdingsFetchedAt ?? previous.fetchedAt } : null, failures);
}

async function getSource(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
    // Workers supports manual/follow; reject 3xx via response.ok without following it.
    redirect: 'manual',
  });
  if (!response.ok) throw new Error(`La fuente no respondió correctamente (${response.status}).`);
  const content = await response.text();
  if (content.length > 2_000_000) throw new Error('La fuente devolvió un archivo demasiado grande.');
  return content;
}

/** Updated every 5 minutes. No key; the terms allow any use of the data. */
export const BITCOIN_PRICE_URL = 'https://api.alternative.me/v2/ticker/bitcoin/';

/** last_updated is the provider's Unix timestamp for the price. */
export function parseBitcoinPrice(value: unknown, fetchedAt: string): { price: Decimal; quotedAt: string } {
  const bitcoin = (value as { data?: Record<string, { symbol?: unknown; last_updated?: unknown; quotes?: { USD?: { price?: unknown } } }> } | null)?.data?.['1'];
  const price = bitcoin?.quotes?.USD?.price;
  const updated = bitcoin?.last_updated;
  if (bitcoin?.symbol !== 'BTC' || typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > 1_000_000_000
    || typeof updated !== 'number' || !Number.isSafeInteger(updated) || updated <= 0
    || updated * 1000 > Date.parse(fetchedAt) + 5 * 60_000) throw new Error('Invalid Bitcoin price or timestamp.');
  return { price: new Decimal(price), quotedAt: new Date(updated * 1000).toISOString() };
}

/** IBIT in USD is estimated as BTC per share × Bitcoin price, so it also moves while the stock market is closed. */
export async function fetchGlobalRates(holdingsRequest = getSource(GLOBAL_SOURCES.holdings), previous?: GlobalRates): Promise<GlobalRates> {
  const refreshFailures: RefreshFailure[] = [];
  const priceRequest = getSource(BITCOIN_PRICE_URL).then(body => {
    const fetchedAt = new Date().toISOString();
    return { ...parseBitcoinPrice(JSON.parse(body), fetchedAt), fetchedAt };
  }).catch(error => { logFailure('bitcoin', errorReason(error)); return null; });
  const [holdings, bitcoin] = await Promise.all([readHoldings(holdingsRequest, previous, refreshFailures), priceRequest]);
  if (!bitcoin) refreshFailures.push('ibitUsd');
  const ibitUsd = bitcoin && { price: bitcoin.price.mul(holdings.btcPerShare).toDecimalPlaces(8).toFixed(),
    fetchedAt: bitcoin.fetchedAt, quotedAt: bitcoin.quotedAt };
  return validateGlobalRates({ ...holdings, market: 'global', ibitUsd, refreshFailures,
    quoteStatus: ibitUsd ? 'available' : 'unavailable',
    fetchedAt: holdings.holdingsFetchedAt, sources: GLOBAL_SOURCES });
}

type CedearQuotes = Pick<Rates, 'cedearUsd' | 'cedearUsdCcl' | 'cedearArs'>;

export function parseQuotes(value: unknown, fetchedAt: string, previous?: CedearQuotes & Pick<Rates, 'lastTrading'>, marketOpen = false): CedearQuotes {
  if (!Array.isArray(value)) throw new Error('El proveedor no devolvió cotizaciones válidas.');
  const entries: unknown[] = value;
  function quote(symbol: string, last?: CedearQuote | null): CedearQuote | null {
    const entry = entries.find(row => row && typeof row === 'object' && 'symbol' in row && row.symbol === symbol);
    if (!entry || typeof entry !== 'object' || !('c' in entry) || typeof entry.c !== 'number' || !Number.isFinite(entry.c) || entry.c <= 0 || entry.c > 1_000_000_000) {
      logFailure('cedear', entry ? `Invalid price: ${String((entry as { c?: unknown }).c).slice(0, 50)}.` : 'Missing from the answer.', symbol);
      return null;
    }
    const price = String(entry.c);
    const count = 'q_op' in entry ? entry.q_op : undefined;
    const operations = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
    // The count returns to zero before each session, which is not a trade.
    const moved = last && (price !== last.price || (operations && last.operations !== undefined && operations !== last.operations));
    // After an outage, a price found with the market closed is from the session. Without one it is recent, whatever BYMA says:
    // it reports the close at 17:00, but CEDEARs trade until 18:00.
    const fromSession = last && !marketOpen && Date.parse(fetchedAt) - Date.parse(last.fetchedAt) > STALE_AFTER_MS;
    const movedAt = fromSession ? previous?.lastTrading?.checkedAt ?? fetchedAt : fetchedAt;
    const quotedAt = moved ? movedAt : last?.quotedAt;
    const idleChecks = moved ? 0 : (last?.idleChecks ?? 0) + (last && marketOpen ? 1 : 0);
    return { price, fetchedAt, idleChecks, ...(quotedAt && { quotedAt }), ...(operations !== undefined && { operations }) };
  }
  return { cedearUsd: quote('IBITD', previous?.cedearUsd), cedearUsdCcl: quote('IBITC', previous?.cedearUsdCcl), cedearArs: quote('IBIT', previous?.cedearArs) };
}

export async function fetchRates(holdingsRequest = getSource(SOURCES.holdings), previous?: Rates): Promise<Rates> {
  const refreshFailures: RefreshFailure[] = [];
  const session = fetchSession();
  const [holdings, quotes, { open, source: sessionSource }] = await Promise.all([
    readHoldings(holdingsRequest, previous, refreshFailures),
    getSource(SOURCES.quotes).then(async text => parseQuotes(JSON.parse(text), new Date().toISOString(), previous, (await session).open))
      .catch(error => { logFailure('cedear', errorReason(error)); return { cedearUsd: null, cedearUsdCcl: null, cedearArs: null }; }),
    session,
  ]);
  for (const key of ['cedearArs', 'cedearUsd', 'cedearUsdCcl'] as const) if (!quotes[key]) refreshFailures.push(key);
  const trading = open || Object.values(quotes).some(quote => quote && quote.quotedAt === quote.fetchedAt);
  return validateRates({
    ...holdings,
    ...manualCedearRatio(),
    ...quotes,
    sessionSource,
    sessionCheckedAt: sessionSource === 'byma' ? new Date().toISOString() : previous?.sessionCheckedAt,
    lastTrading: trading ? { checkedAt: new Date().toISOString() } : previous?.lastTrading,
    refreshFailures,
    fetchedAt: holdings.holdingsFetchedAt,
    sources: SOURCES,
  });
}

/** A scheduled cycle queries each of the three providers and the BYMA session once; failures stay isolated by market. */
export async function collectRates(previous?: RatesSnapshot | null) {
  const holdings = getSource(SOURCES.holdings);
  const [ar, global] = await Promise.allSettled([fetchRates(holdings, previous?.ar ?? undefined), fetchGlobalRates(holdings, previous?.global ?? undefined)]);
  return { ar, global };
}
