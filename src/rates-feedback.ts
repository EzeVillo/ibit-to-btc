import Decimal from 'decimal.js';
import { currenciesFor, formatAmount, getCurrencyQuote, isCurrencyAsset, isStale } from './conversion';
import type { Asset, CurrencyAsset } from './conversion';
import { translator } from './i18n';
import type { MessageKey } from './i18n';
import type { Market } from './market';
import { marketPrices } from './market-prices';
import { isGlobalRates } from './rates';
import type { AnyRates, GlobalRates, Rates } from './rates';
import type { RatesFailure, RatesLoadError } from './rates-client';
import { assetInfo } from './view';
import { BITCOIN_PRICE_MAX_AGE_MS, STALE_AFTER_MS, isCedearQuoteStuck } from '../shared/snapshot';
import { localeFor } from './market';

const ZONES: Record<Market, { timeZone: string; label: string }> = {
  ar: { timeZone: 'America/Argentina/Buenos_Aires', label: 'UTC-3' },
  global: { timeZone: 'UTC', label: 'UTC' },
};

const failureMessages: Record<RatesFailure, MessageKey> = {
  offline: 'ratesOffline', network: 'ratesNetwork', timeout: 'ratesTimeout',
  backend: 'ratesBackend', sources: 'sourcesFailed', invalid: 'ratesInvalid',
};

export function ratesFailureMessage(error: RatesLoadError, market: Market): string {
  return translator(market)(failureMessages[error.kind]);
}

export function sourceQuoteWarning(rates: AnyRates | null, source: Asset, market: Market): string {
  if (!rates || !isCurrencyAsset(source) || getCurrencyQuote(rates, source)) return '';
  return translator(market)('sourceQuoteUnavailable', { currency: assetInfo(market)[source].label });
}

export function timestampLabel(timestamp: string, market: Market): string {
  const zone = ZONES[market];
  return new Intl.DateTimeFormat(localeFor(market), {
    dateStyle: 'medium', timeStyle: 'short', timeZone: zone.timeZone, hourCycle: 'h23',
  }).format(new Date(timestamp)) + ` ${zone.label}`;
}

export function reportDateLabel(asOf: string, market: Market): string {
  return new Intl.DateTimeFormat(localeFor(market), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${asOf}T12:00:00Z`));
}

const outdated = (timestamp: string) => Date.now() - Date.parse(timestamp) > STALE_AFTER_MS;

/** Loading problems and the fund report, for pages that do not use quotes. */
export function reportWarnings(rates: AnyRates | null, market: Market, error: RatesLoadError | null = null): string[] {
  const t = translator(market);
  const warnings: string[] = [];
  if (error) warnings.push(ratesFailureMessage(error, market), t(rates ? 'retryWithData' : 'retry'));
  if (!rates) return warnings;
  const checkedAt = (timestamp: string) => timestampLabel(timestamp, market);
  const reportDate = new Intl.DateTimeFormat(localeFor(market), { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(`${rates.asOf}T12:00:00Z`));
  const holdingsFetchedAt = rates.holdingsFetchedAt ?? rates.fetchedAt;
  if (rates.refreshFailures?.includes('holdings') || outdated(holdingsFetchedAt)) {
    warnings.push(t('holdingsRefreshFailed', { checkedAt: checkedAt(holdingsFetchedAt), reportDate,
      btc: formatAmount(new Decimal(rates.btcPerShare), 'btc', market).text }));
    if (!isGlobalRates(rates)) warnings[warnings.length - 1] += ` ${t('holdingsCedearEffect')}`;
  }
  if (isStale(rates.asOf)) warnings.push(t('oldReport', { reportDate }));
  return warnings;
}

function cedearQuoteWarning(rates: Rates, currency: CurrencyAsset, market: Market): string | null {
  const t = translator(market);
  const quote = getCurrencyQuote(rates, currency);
  if (!quote) return null;
  const quoteKey = currency === 'ars' ? 'cedearArs' : currency === 'usd' ? 'cedearUsd' : 'cedearUsdCcl';
  const { subtitle, label } = assetInfo(market)[currency];
  const values = { asset: `CEDEAR ${subtitle}`, currency: label, price: formatAmount(new Decimal(quote.price), currency, market).text };
  if (rates.refreshFailures?.includes(quoteKey) || outdated(quote.fetchedAt)) {
    return t('quoteRefreshFailed', { ...values, provider: 'Data912', checkedAt: timestampLabel(quote.fetchedAt, market) });
  }
  return quote.quotedAt && isCedearQuoteStuck(quoteKey, quote) ? t('oldCedearQuote', { ...values, quotedAt: timestampLabel(quote.quotedAt, market) }) : null;
}

/** The prices used to value holdings: Bitcoin and, in Argentina, the CEDEAR in MEP dollars and, if a purchase needs it, in CCL. */
export function priceWarnings(rates: AnyRates, globalRates: GlobalRates | null, market: Market, usesCcl = false): string[] {
  const t = translator(market);
  const warnings: string[] = [];
  if (!isGlobalRates(rates)) {
    for (const currency of usesCcl ? ['usd', 'usd_ccl'] as const : ['usd'] as const) {
      const warning = getCurrencyQuote(rates, currency) ? cedearQuoteWarning(rates, currency, market)
        : t('cedearPriceMissing', { currency: assetInfo(market)[currency].label });
      if (warning) warnings.push(warning);
    }
  }
  const quote = globalRates?.ibitUsd;
  const bitcoin = marketPrices(null, globalRates).bitcoin;
  if (!quote || !bitcoin) warnings.push(t('bitcoinPriceMissing'));
  else if (globalRates.refreshFailures?.includes('ibitUsd') || outdated(quote.fetchedAt)) {
    warnings.push(t('bitcoinPriceRetained', { price: formatAmount(bitcoin.usd, 'usd', market).text, checkedAt: timestampLabel(quote.fetchedAt, market) }));
  } else if (Date.parse(quote.fetchedAt) - Date.parse(quote.quotedAt) > BITCOIN_PRICE_MAX_AGE_MS) {
    warnings.push(t('bitcoinPriceOld', { quotedAt: timestampLabel(quote.quotedAt, market) }));
  }
  return warnings;
}

/** Rebuild from the retained data so a failed refresh cannot hide existing warnings. */
export function ratesWarnings(rates: AnyRates | null, market: Market, error: RatesLoadError | null = null): string[] {
  const t = translator(market);
  const warnings = reportWarnings(rates, market, error);
  if (!rates) return warnings;
  const checkedAt = (timestamp: string) => timestampLabel(timestamp, market);
  if (isGlobalRates(rates)) {
    const quote = rates.ibitUsd;
    if (!quote) return [...warnings, t('globalQuoteUnavailable')];
    if (rates.refreshFailures?.includes('ibitUsd') || outdated(quote.fetchedAt)) {
      warnings.push(t('estimateRefreshFailed', { price: formatAmount(new Decimal(quote.price), 'usd', market).text, checkedAt: checkedAt(quote.fetchedAt) }));
    }
    if (Date.parse(quote.fetchedAt) - Date.parse(quote.quotedAt) > BITCOIN_PRICE_MAX_AGE_MS) warnings.push(t('oldQuote', { quotedAt: checkedAt(quote.quotedAt) }));
  } else {
    const info = assetInfo(market);
    warnings.push(...currenciesFor(market).flatMap(currency => cedearQuoteWarning(rates, currency, market) ?? []));
    const missing = currenciesFor(market).filter(asset => !getCurrencyQuote(rates, asset));
    if (missing.length) warnings.push(t('partialQuotes', { currencies: missing.map(asset => info[asset].label).join(', ') }));
  }
  return warnings;
}
