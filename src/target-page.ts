import { createUsageAnalytics } from './analytics';
import { marketFromPath } from './market';
import { createPriceTargetUI, priceTargetMarkup } from './price-target-ui';
import { renderPricedPage, startPricedPage } from './priced-page';
import { targetMethodologyMarkup } from './view';

const market = marketFromPath(location.pathname);
const analytics = createUsageAnalytics(market);
const app = renderPricedPage(market, 'target', priceTargetMarkup(market), targetMethodologyMarkup(market));
const priceTarget = createPriceTargetUI(app, market, { onCalculate: analytics.priceTargetUsed, onHoldingsChange: () => page.showWarnings() });
const page = startPricedPage(market, analytics, priceTarget);
