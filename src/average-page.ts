import Decimal from 'decimal.js';
import { createUsageAnalytics } from './analytics';
import { averageCostMarkup, createAverageCostUI } from './average-cost-ui';
import { faqMarkup, footerMarkup, introMarkup } from './content';
import { formatAmount } from './conversion';
import { translator } from './i18n';
import { icon } from './icons';
import { marketFromPath } from './market';
import { isGlobalRates } from './rates';
import type { AnyRates } from './rates';
import { ratesFailureMessage, reportDateLabel, reportWarnings } from './rates-feedback';
import { createRatesRefresher } from './rates-refresher';
import { bindVersionPicker, dataBarMarkup, headerMarkup, renderWarnings, setDocumentMeta } from './shell';
import { averageMethodologyMarkup } from './view';

const market = marketFromPath(location.pathname);
const analytics = createUsageAnalytics(market);
const t = translator(market);
setDocumentMeta(market, 'average');

const app = document.querySelector<HTMLDivElement>('#app')!;
app.dataset.market = market;
app.innerHTML = `
  ${headerMarkup(market, 'average')}
  <main id="main" class="main">
    ${introMarkup(market, 'average')}
    <div class="average-card">${averageCostMarkup(market)}${dataBarMarkup(market)}</div>
    <ul id="data-warning" class="data-warning" role="status" hidden></ul>
    ${faqMarkup(market, 'average')}
    <details class="methodology"><summary><span>${t('methodTitle')}</span>${icon('chevron')}</summary>${averageMethodologyMarkup(market)}</details>
    ${footerMarkup(market, 'average')}
  </main>`;

const statusEl = document.querySelector<HTMLSpanElement>('#data-status')!;
const warningEl = document.querySelector<HTMLUListElement>('#data-warning')!;
const refreshButton = document.querySelector<HTMLButtonElement>('#refresh')!;
const averageCost = createAverageCostUI(app, market, { onCalculate: analytics.averageCostUsed, onCombine: analytics.averageCostCombined });
bindVersionPicker(market, 'average');
let rates: AnyRates | null = null;

const ratesRefresher = createRatesRefresher(market, {
  onStart() { refreshButton.disabled = true; statusEl.textContent = t('loading'); statusEl.classList.add('loading'); },
  onLoaded(loaded) {
    rates = loaded;
    averageCost.update(rates);
    const date = reportDateLabel(rates.asOf, market);
    if (isGlobalRates(rates)) statusEl.textContent = t('averageStatusGlobal', { date });
    else {
      statusEl.textContent = t('averageStatusAr', { ratio: rates.cedearRatio, date });
      const [cedears, shares] = rates.cedearRatio.split(':');
      document.querySelector('#cedear-method')!.textContent = t('cedearMethodLoaded', { cedears, shares });
    }
    document.querySelector('#btc-method')!.textContent = t('btcMethodLoaded', { btc: formatAmount(new Decimal(rates.holdingsBtc).div(rates.sharesOutstanding), 'btc', market).text, date });
    renderWarnings(warningEl, reportWarnings(rates, market));
  },
  onFailed(error) {
    statusEl.textContent = rates ? t('refreshFailed', { date: reportDateLabel(rates.asOf, market) }) : ratesFailureMessage(error, market);
    renderWarnings(warningEl, reportWarnings(rates, market, error));
  },
  onSettled() { refreshButton.disabled = false; statusEl.classList.remove('loading'); },
});
refreshButton.addEventListener('click', () => { void ratesRefresher.refresh(); });
document.querySelector<HTMLDetailsElement>('.methodology')!.addEventListener('toggle', event => {
  if ((event.currentTarget as HTMLDetailsElement).open) analytics.methodologyOpened();
});
void ratesRefresher.refresh();
