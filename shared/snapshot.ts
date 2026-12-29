import Decimal from 'decimal.js';
import { GLOBAL_SOURCES, validateGlobalRates, validateRates } from '../src/rates.ts';
import type { CedearQuote, GlobalRates, Rates } from '../src/rates.ts';

export const SNAPSHOT_KEY = 'rates:v1';
export const SNAPSHOT_CACHE_MS = 30_000;
export const RETRY_MS = 60_000;
export const STALE_AFTER_MS = 30 * 60_000;
/** Bitcoin always trades: an older price means that the provider stopped updating it. */
export const BITCOIN_PRICE_MAX_AGE_MS = 60 * 60_000;

export type CedearQuoteKey = 'cedearArs' | 'cedearUsd' | 'cedearUsdCcl';

/**
 * Checks, one every 15 minutes, with the market open and no movement: one hour, or three for IBITC.
 * In 59 sessions until December 2026, IBITC went over an hour without trades on nine days, but never over two and a half.
 */
const MAX_IDLE_CHECKS: Record<CedearQuoteKey, number> = { cedearArs: 4, cedearUsd: 4, cedearUsdCcl: 12 };

/** The provider answers, but with a price that should have changed by now. */
export function isCedearQuoteStuck(key: CedearQuoteKey, quote: CedearQuote): boolean {
  return quote.quotedAt !== undefined && (quote.idleChecks ?? 0) > MAX_IDLE_CHECKS[key];
}

export interface RatesSnapshot {
  version: 1;
  ar: Rates | null;
  global: GlobalRates | null;
}

export function validateSnapshot(value: unknown): RatesSnapshot {
  if (!value || typeof value !== 'object') throw new Error('Invalid rates snapshot.');
  const data = value as Partial<RatesSnapshot>;
  if (data.version !== 1 || data.ar === undefined || data.global === undefined) throw new Error('Invalid rates snapshot version.');
  return { version: 1, ar: data.ar === null ? null : validateRates(data.ar),
    global: data.global === null ? null : validateGlobalRates(data.global) };
}

/** An old Bitcoin price would be a wrong reference, so in that case there is none. */
function bitcoinPriceAt(time: string, global: GlobalRates | null): Pick<CedearQuote, 'bitcoinUsd'> {
  const bitcoin = global?.ibitUsd;
  if (!bitcoin || Date.parse(time) - Date.parse(bitcoin.quotedAt) > BITCOIN_PRICE_MAX_AGE_MS) return {};
  return { bitcoinUsd: new Decimal(bitcoin.price).div(global.btcPerShare).toDecimalPlaces(2).toFixed() };
}

/** Keep each last valid quote with its original timestamp, never mark it as newly fetched. */
export function mergeSnapshot(previous: RatesSnapshot | null, ar: Rates | null, global: GlobalRates | null): RatesSnapshot {
  const oldAr = previous?.ar;
  const oldGlobal = previous?.global;
  // A price from the previous provider is never presented as the current one.
  const oldIbitUsd = oldGlobal?.sources.quotes === GLOBAL_SOURCES.quotes ? oldGlobal.ibitUsd : null;
  // Bitcoin is calculated from the price and the BTC per share: without this, a split of IBIT would change it.
  const retainedIbitUsd = global && oldGlobal && oldIbitUsd && { ...oldIbitUsd,
    price: new Decimal(oldIbitUsd.price).mul(global.btcPerShare).div(oldGlobal.btcPerShare).toDecimalPlaces(8).toFixed() };
  // The price and the BTC per share have to come from the same update.
  const bitcoinSource = global?.ibitUsd ? global : oldGlobal ?? null;
  const oldTrading = oldAr?.lastTrading;
  /** Keeps the Bitcoin price of the last movement of the CEDEAR, or adds it to a new one. */
  const cedear = (key: CedearQuoteKey): CedearQuote | null => {
    const quote = ar?.[key];
    const last = oldAr?.[key] ?? null;
    if (!quote?.quotedAt) return quote ?? last;
    const known = [last, oldTrading && { ...oldTrading, quotedAt: oldTrading.checkedAt }].find(moment => moment?.quotedAt === quote.quotedAt);
    return { ...quote, ...known ? known.bitcoinUsd && { bitcoinUsd: known.bitcoinUsd } : bitcoinPriceAt(quote.quotedAt, bitcoinSource) };
  };
  const trading = ar?.lastTrading;
  const lastTrading = trading && trading.checkedAt !== oldTrading?.checkedAt ? { ...trading, ...bitcoinPriceAt(trading.checkedAt, bitcoinSource) } : oldTrading;
  return validateSnapshot({ version: 1,
    ar: ar ? { ...ar, lastTrading, cedearArs: cedear('cedearArs'), cedearUsd: cedear('cedearUsd'), cedearUsdCcl: cedear('cedearUsdCcl') } : oldAr ?? null,
    global: global ? { ...global, ibitUsd: global.ibitUsd ?? retainedIbitUsd ?? null,
      quoteStatus: global.ibitUsd || retainedIbitUsd ? 'available' : global.quoteStatus } : oldGlobal ?? null,
  });
}
