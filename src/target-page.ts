import { createUsageAnalytics } from './analytics';
import { marketFromPath } from './market';
import { pageTitle } from './page-title';
import { createPriceTargetUI, priceTargetMarkup } from './price-target-ui';
import { renderPricedPage, startPricedPage } from './priced-page';
import { targetMethodologyMarkup } from './view';

const market = marketFromPath(location.pathname);
const analytics = createUsageAnalytics(market);
const app = renderPricedPage(market, 'target', priceTargetMarkup(market), targetMethodologyMarkup(market));
const priceTarget = createPriceTargetUI(app, market, analytics.priceTargetUsed);
startPricedPage(market, analytics, (rates, prices) => {
  priceTarget.update(rates, prices);
  // Search engines that run the page read this title, so it follows Bitcoin without publishing the site again.
  if (prices.bitcoin) document.title = pageTitle('target', market, prices.bitcoin.usd.toNumber());
});
