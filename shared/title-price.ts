import type { GlobalRates } from '../src/rates.ts';

const MILLION = 1_000_000;
/** Bitcoin prices, in USD, that the price-target title can start with. */
export const TITLE_PRICES = [100_000, 150_000, 200_000, 500_000, MILLION];
/** Published next to the pages, so a build and the checks Worker know which price the title starts with. */
export const TITLE_PRICE_FILE = 'title-price.json';
/** Bitcoin has to be this far above a price for the title to stop naming it. */
const PASSED_PRICE_RATIO = 1.1;

/**
 * First price the title should name. It never goes back from the published one, so a price moving
 * around a limit cannot publish the site again and again.
 */
export function nextTitlePrice({ ibitUsd, holdingsBtc, sharesOutstanding }: GlobalRates, published: number): number {
  if (!ibitUsd) return published;
  const bitcoin = Number(ibitUsd.price) * Number(sharesOutstanding) / Number(holdingsBtc);
  return Math.max(published, TITLE_PRICES.find(price => bitcoin < price * PASSED_PRICE_RATIO) ?? MILLION);
}

/** Read the published file. A site that does not have it yet starts at the first price. */
export async function readPublishedTitlePrice(response: Response): Promise<number> {
  if (response.status === 404) return TITLE_PRICES[0];
  if (!response.ok) throw new Error(`The site answered HTTP ${response.status} to ${TITLE_PRICE_FILE}.`);
  const { price } = await response.json() as { price?: unknown };
  if (typeof price !== 'number' || !TITLE_PRICES.includes(price)) throw new Error(`Invalid ${TITLE_PRICE_FILE}.`);
  return price;
}
