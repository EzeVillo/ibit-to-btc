import { TITLE_PRICES } from '../shared/title-price.ts';
import { translator } from './i18n.ts';
import type { Market } from './market.ts';
import { pageMeta } from './page.ts';
import type { Page } from './page.ts';

const MILLION = 1_000_000;

/** The first price, then the following round ones: 100K, 200K and 1 million, for example. */
function titlePrices(first: number): number[] {
  if (first === MILLION) return [MILLION];
  if (first === 500_000) return [first, MILLION];
  return [first, first < 200_000 ? 200_000 : 500_000, MILLION];
}

function formatPrices(prices: number[], market: Market): string {
  const texts = prices.map(price => market === 'ar'
    ? price === MILLION ? '1 millón' : price.toLocaleString('es-AR')
    : price === MILLION ? '$1 Million' : `$${price / 1000}K`);
  const last = texts.pop()!;
  return texts.length ? `${texts.join(', ')} ${market === 'ar' ? 'o' : 'or'} ${last}` : last;
}

/** Title of a page. Only the price-target one names prices. */
export function pageTitle(page: Page, market: Market, firstPrice = TITLE_PRICES[0]): string {
  return translator(market)(pageMeta(page, market).title, { prices: formatPrices(titlePrices(firstPrice), market) });
}
