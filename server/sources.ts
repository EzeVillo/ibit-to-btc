import Decimal from 'decimal.js';
import { GLOBAL_SOURCES, SOURCES, validateGlobalRates, validateRates } from '../src/rates.ts';
import type { AnyRates, CedearQuote, GlobalRates, Rates, RefreshFailure } from '../src/rates.ts';
import type { RatesSnapshot } from '../shared/snapshot.ts';
import { fetchSession } from './byma-session.ts';
import { manualCedearRatio } from './cedear-ratio.ts';

/** Quoted CSV fields are necessary because issuer numbers contain commas. */
function csvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (char === '"' && quoted && csv[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { cells.push(cell.trim()); cell = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) {
      cells.push(cell.trim()); rows.push(cells); cells = []; cell = '';
      if (char === '\r' && csv[i + 1] === '\n') i++;
    }
    else cell += char;
  }
  if (quoted) throw new Error('El archivo de iShares está incompleto.');
  cells.push(cell.trim());
  rows.push(cells);
  return rows;
}

export function csvRow(line: string): string[] {
  return csvRows(line)[0];
}

export function parseHoldings(csv: string): Pick<Rates, 'asOf' | 'holdingsBtc' | 'sharesOutstanding'> {
  const rows = csvRows(csv.replace(/^\uFEFF/, ''));
  const date = rows.find(row => row[0] === 'Fund Holdings as of')?.[1];
  const shares = rows.find(row => row[0] === 'Shares Outstanding')?.[1];
  const headerIndex = rows.findIndex(row => row[0] === 'Ticker' && row.includes('Quantity'));
  const header = rows[headerIndex];
  const btc = rows.slice(headerIndex + 1).find(row => row[0] === 'BTC' && row[1] === 'BITCOIN');
  if (!date || !shares || headerIndex < 0 || !btc) throw new Error('Faltan datos en el archivo de iShares.');
  const match = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/.exec(date);
  if (!match) throw new Error('La fecha de iShares no es válida.');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = String(months.indexOf(match[1]) + 1).padStart(2, '0');
  const asOf = `${match[3]}-${month}-${match[2].padStart(2, '0')}`;
  if (new Date(`${asOf}T00:00:00Z`).toISOString().slice(0, 10) !== asOf) throw new Error('La fecha de iShares no es válida.');
  const report = { asOf, holdingsBtc: btc[header.indexOf('Quantity')]?.replaceAll(',', ''), sharesOutstanding: shares.replaceAll(',', '') };
  // Validate at the source boundary so malformed reports can retain the previous report.
  const valid = validateGlobalRates({ ...report, market: 'global', fetchedAt: new Date().toISOString(),
    ibitUsd: null, quoteStatus: 'unavailable', sources: GLOBAL_SOURCES });
  return { asOf: valid.asOf, holdingsBtc: valid.holdingsBtc, sharesOutstanding: valid.sharesOutstanding };
}

async function retainSource<T>(source: RefreshFailure, request: Promise<T>, previous: T | null, failures: RefreshFailure[]): Promise<T> {
  try { return await request; }
  catch (error) {
    console.warn('Rates source refresh failed.', { source, reason: error instanceof Error ? error.message : 'Unknown error' });
    if (previous === null) throw error;
    failures.push(source);
    return previous;
  }
}

function readHoldings(request: Promise<string>, previous: AnyRates | undefined, failures: RefreshFailure[]) {
  return retainSource('holdings', request.then(csv => ({ ...parseHoldings(csv), holdingsFetchedAt: new Date().toISOString() })),
    previous ? { asOf: previous.asOf, holdingsBtc: previous.holdingsBtc, sharesOutstanding: previous.sharesOutstanding,
      holdingsFetchedAt: previous.holdingsFetchedAt ?? previous.fetchedAt } : null, failures);
}

async function getSource(url: string, extraHeaders: Record<string, string> = {}): Promise<string> {
  const response = await fetch(url, {
    headers: { Accept: 'text/csv, text/html;q=0.9, */*;q=0.5', ...extraHeaders },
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
  const priceRequest = getSource(BITCOIN_PRICE_URL, { Accept: 'application/json' }).then(body => {
    const fetchedAt = new Date().toISOString();
    return { ...parseBitcoinPrice(JSON.parse(body), fetchedAt), fetchedAt };
  }).catch(() => null);
  const [holdings, bitcoin] = await Promise.all([readHoldings(holdingsRequest, previous, refreshFailures), priceRequest]);
  if (!bitcoin) refreshFailures.push('ibitUsd');
  const ibitUsd = bitcoin && { price: bitcoin.price.mul(holdings.holdingsBtc).div(holdings.sharesOutstanding).toDecimalPlaces(8).toFixed(),
    fetchedAt: bitcoin.fetchedAt, quotedAt: bitcoin.quotedAt };
  return validateGlobalRates({ ...holdings, market: 'global', ibitUsd, refreshFailures,
    quoteStatus: ibitUsd ? 'available' : 'unavailable',
    fetchedAt: holdings.holdingsFetchedAt, sources: GLOBAL_SOURCES });
}

type CedearQuotes = Pick<Rates, 'cedearUsd' | 'cedearUsdCcl' | 'cedearArs'>;

export function parseQuotes(value: unknown, fetchedAt: string, previous?: CedearQuotes, marketOpen = false): CedearQuotes {
  if (!Array.isArray(value)) throw new Error('El proveedor no devolvió cotizaciones válidas.');
  const entries: unknown[] = value;
  function quote(symbol: string, last?: CedearQuote | null): CedearQuote | null {
    const entry = entries.find(row => row && typeof row === 'object' && 'symbol' in row && row.symbol === symbol);
    if (!entry || typeof entry !== 'object' || !('c' in entry) || typeof entry.c !== 'number' || !Number.isFinite(entry.c) || entry.c <= 0 || entry.c > 1_000_000_000) return null;
    const price = String(entry.c);
    const count = 'q_op' in entry ? entry.q_op : undefined;
    const operations = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
    // The count returns to zero before each session, which is not a trade.
    const moved = last && (price !== last.price || (operations && last.operations !== undefined && operations !== last.operations));
    const quotedAt = moved ? fetchedAt : last?.quotedAt;
    const idleChecks = moved ? 0 : (last?.idleChecks ?? 0) + (last && marketOpen ? 1 : 0);
    return { price, fetchedAt, idleChecks, ...(quotedAt && { quotedAt }), ...(operations !== undefined && { operations }) };
  }
  return { cedearUsd: quote('IBITD', previous?.cedearUsd), cedearUsdCcl: quote('IBITC', previous?.cedearUsdCcl), cedearArs: quote('IBIT', previous?.cedearArs) };
}

export async function fetchRates(holdingsRequest = getSource(SOURCES.holdings), previous?: Rates): Promise<Rates> {
  const refreshFailures: RefreshFailure[] = [];
  const session = fetchSession();
  const [holdings, quotes, { source: sessionSource }] = await Promise.all([
    readHoldings(holdingsRequest, previous, refreshFailures),
    getSource(SOURCES.quotes).then(async text => parseQuotes(JSON.parse(text), new Date().toISOString(), previous, (await session).open))
      .catch(() => ({ cedearUsd: null, cedearUsdCcl: null, cedearArs: null })),
    session,
  ]);
  for (const key of ['cedearArs', 'cedearUsd', 'cedearUsdCcl'] as const) if (!quotes[key]) refreshFailures.push(key);
  return validateRates({
    ...holdings,
    ...manualCedearRatio(),
    ...quotes,
    sessionSource,
    sessionCheckedAt: sessionSource === 'byma' ? new Date().toISOString() : previous?.sessionCheckedAt,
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
