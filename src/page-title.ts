import { translator } from './i18n.ts';
import type { Market } from './market.ts';
import { pageMeta } from './page.ts';
import type { Page } from './page.ts';

const MILLION = 1_000_000;
/** Bitcoin prices named in the price-target title, in USD. */
const TITLE_PRICES = [100_000, 150_000, 200_000, 500_000, MILLION];
/** Bitcoin has to be this far above a price for the title to stop naming it. */
const PASSED_PRICE_RATIO = 1.1;

/** The next price for Bitcoin, then the following round ones: 100K, 200K and 1 million, for example. */
export function titlePrices(bitcoin: number | null): number[] {
  const next = TITLE_PRICES.find(price => bitcoin === null || bitcoin < price * PASSED_PRICE_RATIO) ?? MILLION;
  if (next === MILLION) return [MILLION];
  if (next === 500_000) return [next, MILLION];
  return [next, next < 200_000 ? 200_000 : 500_000, MILLION];
}

function formatPrices(prices: number[], market: Market): string {
  const texts = prices.map(price => market === 'ar'
    ? price === MILLION ? '1 millón' : price.toLocaleString('es-AR')
    : price === MILLION ? '$1 Million' : `$${price / 1000}K`);
  const last = texts.pop()!;
  return texts.length ? `${texts.join(', ')} ${market === 'ar' ? 'o' : 'or'} ${last}` : last;
}

/** Title of a page. Only the price-target one depends on the Bitcoin price; without it, it starts at USD 100,000. */
export function pageTitle(page: Page, market: Market, bitcoin: number | null = null): string {
  return translator(market)(pageMeta(page, market).title, { prices: formatPrices(titlePrices(bitcoin), market) });
}
