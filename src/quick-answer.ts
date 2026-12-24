import Decimal from 'decimal.js';
import { convert, formatAmount } from './conversion';
import { translator } from './i18n';
import type { Market } from './market';
import type { AnyRates } from './rates';

/**
 * The one-line answer to the question in the page heading: how many IBIT shares
 * (or IBIT CEDEARs) equal one Bitcoin, and how much BTC one of them represents,
 * using the loaded report. `date` is the report date already formatted for the market.
 */
export function quickAnswer(rates: AnyRates, market: Market, date: string): string {
  const unit = market === 'ar' ? 'cedear' : 'ibit';
  const perBitcoin = convert(new Decimal(1), 'btc', rates)[unit];
  const btcPerUnit = convert(new Decimal(1), unit, rates).btc;
  if (!perBitcoin?.gt(0) || !btcPerUnit?.gt(0)) return '';
  const t = translator(market);
  const units = formatAmount(perBitcoin.toDecimalPlaces(2), unit, market).text;
  const btc = formatAmount(btcPerUnit, 'btc', market).text;
  return market === 'ar' ? t('quickAnswerAr', { date, cedears: units, btc }) : t('quickAnswerGlobal', { date, shares: units, btc });
}
