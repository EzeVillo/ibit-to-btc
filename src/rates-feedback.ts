import Decimal from 'decimal.js';
import { currenciesFor, formatAmount, getCurrencyQuote, isCurrencyAsset, isStale } from './conversion';
import type { Asset } from './conversion';
import { translator } from './i18n';
import type { MessageKey } from './i18n';
import type { Market } from './market';
import { isGlobalRates } from './rates';
import type { AnyRates } from './rates';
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
      btc: formatAmount(new Decimal(rates.holdingsBtc).div(rates.sharesOutstanding), 'btc', market).text }));
    if (!isGlobalRates(rates)) warnings[warnings.length - 1] += ` ${t('holdingsCedearEffect')}`;
  }
  if (isStale(rates.asOf)) warnings.push(t('oldReport', { reportDate }));
  return warnings;
}

/** Rebuild from the retained data so a failed refresh cannot hide existing warnings. */
export function ratesWarnings(rates: AnyRates | null, market: Market, error: RatesLoadError | null = null): string[] {
  const t = translator(market);
  const warnings = reportWarnings(rates, market, error);
  if (!rates) return warnings;
  const checkedAt = (timestamp: string) => timestampLabel(timestamp, market);
  const info = assetInfo(market);
  for (const currency of currenciesFor(market)) {
    const quote = getCurrencyQuote(rates, currency);
    const quoteKey = isGlobalRates(rates) ? 'ibitUsd' : currency === 'ars' ? 'cedearArs' : currency === 'usd' ? 'cedearUsd' : 'cedearUsdCcl';
    if (quote && (rates.refreshFailures?.includes(quoteKey) || outdated(quote.fetchedAt))) {
      const price = formatAmount(new Decimal(quote.price), currency, market).text;
      warnings.push(isGlobalRates(rates) ? t('estimateRefreshFailed', { price, checkedAt: checkedAt(quote.fetchedAt) }) : t('quoteRefreshFailed', {
        asset: `CEDEAR ${info[currency].subtitle}`, currency: info[currency].label, price,
        provider: 'Data912', checkedAt: checkedAt(quote.fetchedAt),
      }));
    } else if (quoteKey !== 'ibitUsd' && quote && 'idleChecks' in quote && quote.quotedAt && isCedearQuoteStuck(quoteKey, quote)) {
      warnings.push(t('oldCedearQuote', { asset: `CEDEAR ${info[currency].subtitle}`, currency: info[currency].label,
        price: formatAmount(new Decimal(quote.price), currency, market).text, quotedAt: checkedAt(quote.quotedAt) }));
    }
  }
  if (isGlobalRates(rates)) {
    if (!rates.ibitUsd) warnings.push(t('globalQuoteUnavailable'));
    else if (Date.parse(rates.ibitUsd.fetchedAt) - Date.parse(rates.ibitUsd.quotedAt) > BITCOIN_PRICE_MAX_AGE_MS) warnings.push(t('oldQuote', { quotedAt: checkedAt(rates.ibitUsd.quotedAt) }));
  } else {
    const missing = currenciesFor(market).filter(asset => !getCurrencyQuote(rates, asset));
    if (missing.length) warnings.push(t('partialQuotes', { currencies: missing.map(asset => info[asset].label).join(', ') }));
  }
  return warnings;
}
