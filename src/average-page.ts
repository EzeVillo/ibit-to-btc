import { createUsageAnalytics } from './analytics';
import { averageCostMarkup, createAverageCostUI } from './average-cost-ui';
import { marketFromPath } from './market';
import { renderPricedPage, startPricedPage } from './priced-page';
import { averageMethodologyMarkup } from './view';

const market = marketFromPath(location.pathname);
const analytics = createUsageAnalytics(market);
const app = renderPricedPage(market, 'average', averageCostMarkup(market), averageMethodologyMarkup(market));
const averageCost = createAverageCostUI(app, market, { onCalculate: analytics.averageCostUsed, onCombine: analytics.averageCostCombined, onCclChange: () => page.showWarnings() });
const page = startPricedPage(market, analytics, averageCost);
