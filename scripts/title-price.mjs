import { validateGlobalRates } from '../src/rates.ts';
import { nextTitlePrice, readPublishedTitlePrice, TITLE_PRICE_FILE, TITLE_PRICES } from '../shared/title-price.ts';

const get = url => fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });

/** First price of the title for a production build. A source that fails is reported, but never blocks publishing. */
export async function currentTitlePrice({ siteUrl, gatewayUrl }) {
  let price = TITLE_PRICES[0];
  try { price = await readPublishedTitlePrice(await get(new URL(TITLE_PRICE_FILE, siteUrl))); }
  catch (error) { console.warn(`Published title price unavailable: ${error.message}`); }
  try {
    const response = await get(`${gatewayUrl}?market=global`);
    if (!response.ok) throw new Error(`the gateway answered HTTP ${response.status}.`);
    price = nextTitlePrice(validateGlobalRates(await response.json()), price);
  } catch (error) { console.warn(`Bitcoin price unavailable for the title: ${error.message}`); }
  return price;
}
