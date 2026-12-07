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
import { STALE_AFTER_MS } from '../shared/snapshot';
import { localeFor } from './market';

/** Comafi changes the ratio only with a public notice: a missed check is not news until it lasts days. */
export const RATIO_STALE_AFTER_MS = 7 * 24 * 60 * 60_000;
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

/** Rebuild from the retained data so a failed refresh cannot hide existing warnings. */
export function ratesWarnings(rates: AnyRates | null, market: Market, error: RatesLoadError | null = null): string[] {
  const t = translator(market);
  const warnings: string[] = [];
  if (error) warnings.push(ratesFailureMessage(error, market), t(rates ? 'retryWithData' : 'retry'));
  if (!rates) return warnings;
  const zone = ZONES[market];
  const checkedAt = (timestamp: string) => new Intl.DateTimeFormat(localeFor(market), {
    dateStyle: 'medium', timeStyle: 'short', timeZone: zone.timeZone, hourCycle: 'h23',
  }).format(new Date(timestamp)) + ` ${zone.label}`;
  const reportDate = new Intl.DateTimeFormat(localeFor(market), { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(`${rates.asOf}T12:00:00Z`));
  const outdated = (timestamp: string) => Date.now() - Date.parse(timestamp) > STALE_AFTER_MS;
  const holdingsFetchedAt = rates.holdingsFetchedAt ?? rates.fetchedAt;
  if (rates.refreshFailures?.includes('holdings') || outdated(holdingsFetchedAt)) {
    warnings.push(t('holdingsRefreshFailed', { checkedAt: checkedAt(holdingsFetchedAt), reportDate,
      btc: formatAmount(new Decimal(rates.holdingsBtc).div(rates.sharesOutstanding), 'btc', market).text }));
    if (!isGlobalRates(rates)) warnings[warnings.length - 1] += ` ${t('holdingsCedearEffect')}`;
  }
  if (isStale(rates.asOf)) warnings.push(t('oldReport', { reportDate }));
  if (!isGlobalRates(rates)) {
    const ratioFetchedAt = rates.ratioFetchedAt ?? rates.fetchedAt;
    if (Date.now() - Date.parse(ratioFetchedAt) > RATIO_STALE_AFTER_MS) {
      const [cedears, shares] = rates.cedearRatio.split(':');
      warnings.push(t('ratioRefreshFailed', { cedears, shares, checkedAt: checkedAt(ratioFetchedAt) }));
    }
  }
  const info = assetInfo(market);
  for (const currency of currenciesFor(market)) {
    const quote = getCurrencyQuote(rates, currency);
    const quoteKey = isGlobalRates(rates) ? 'ibitUsd' : currency === 'ars' ? 'cedearArs' : currency === 'usd' ? 'cedearUsd' : 'cedearUsdCcl';
    if (quote && (rates.refreshFailures?.includes(quoteKey) || outdated(quote.fetchedAt))) {
      warnings.push(t('quoteRefreshFailed', {
        asset: isGlobalRates(rates) ? 'IBIT' : `CEDEAR ${info[currency].subtitle}`,
        currency: info[currency].label, price: formatAmount(new Decimal(quote.price), currency, market).text,
        provider: isGlobalRates(rates) ? 'Finnhub' : 'Data912', checkedAt: checkedAt(quote.fetchedAt),
      }));
    }
  }
  if (isGlobalRates(rates)) {
    if (!rates.ibitUsd) warnings.push(t('globalQuoteUnavailable'));
    else if (Date.now() - Date.parse(rates.ibitUsd.quotedAt) > 7 * 24 * 60 * 60 * 1000) warnings.push(t('oldQuote', { quotedAt: checkedAt(rates.ibitUsd.quotedAt) }));
  } else {
    const missing = currenciesFor(market).filter(asset => !getCurrencyQuote(rates, asset));
    if (missing.length) warnings.push(t('partialQuotes', { currencies: missing.map(asset => info[asset].label).join(', ') }));
  }
  return warnings;
}
