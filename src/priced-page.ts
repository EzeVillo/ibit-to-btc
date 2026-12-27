import Decimal from 'decimal.js';
import type { createUsageAnalytics } from './analytics';
import { faqMarkup, footerMarkup, introMarkup } from './content';
import { formatAmount } from './conversion';
import { translator } from './i18n';
import { icon } from './icons';
import type { Market } from './market';
import { marketPrices } from './market-prices';
import type { MarketPrices } from './market-prices';
import type { Page } from './page';
import { isGlobalRates } from './rates';
import type { AnyRates, GlobalRates } from './rates';
import type { RatesLoadError } from './rates-client';
import { priceWarnings, ratesFailureMessage, reportDateLabel, reportWarnings } from './rates-feedback';
import { createRatesRefresher } from './rates-refresher';
import { bindVersionPicker, dataBarMarkup, headerMarkup, renderWarnings, setDocumentMeta } from './shell';

/** Layout shared by the pages that value something at today's prices. */
export function renderPricedPage(market: Market, page: Page, content: string, methodology: string): HTMLElement {
  setDocumentMeta(market, page);
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.dataset.market = market;
  app.innerHTML = `
  ${headerMarkup(market, page)}
  <main id="main" class="main">
    ${introMarkup(market, page)}
    <div class="average-card">${content}${dataBarMarkup(market)}</div>
    <ul id="data-warning" class="data-warning" role="status" hidden></ul>
    ${faqMarkup(market, page)}
    <details class="methodology"><summary><span>${translator(market)('methodTitle')}</span>${icon('chevron')}</summary>${methodology}</details>
    ${footerMarkup(market, page)}
  </main>`;
  bindVersionPicker(market, page);
  return app;
}

interface PricedContent {
  update: (rates: AnyRates, prices: MarketPrices) => void;
  /** Whether the page needs the CEDEAR price in CCL dollars. */
  usesCcl?: () => boolean;
}

/** Load the report and the prices, and keep the data bar, warnings and methodology in step with them. */
export function startPricedPage(market: Market, analytics: ReturnType<typeof createUsageAnalytics>, { update, usesCcl }: PricedContent): { showWarnings: () => void } {
  const t = translator(market);
  const statusEl = document.querySelector<HTMLSpanElement>('#data-status')!;
  const warningEl = document.querySelector<HTMLUListElement>('#data-warning')!;
  const refreshButton = document.querySelector<HTMLButtonElement>('#refresh')!;
  let rates: AnyRates | null = null;
  let globalRates: GlobalRates | null = null;
  let error: RatesLoadError | null = null;
  const showWarnings = () =>
    renderWarnings(warningEl, [...reportWarnings(rates, market, error), ...rates ? priceWarnings(rates, globalRates, market, usesCcl?.()) : []]);

  const ratesRefresher = createRatesRefresher(market, {
    onStart() { refreshButton.disabled = true; statusEl.textContent = t('loading'); statusEl.classList.add('loading'); },
    onLoaded(loaded) {
      rates = loaded; error = null;
      update(rates, marketPrices(rates, globalRates));
      const date = reportDateLabel(rates.asOf, market);
      if (isGlobalRates(rates)) statusEl.textContent = t('averageStatusGlobal', { date });
      else {
        statusEl.textContent = t('averageStatusAr', { ratio: rates.cedearRatio, date });
        const [cedears, shares] = rates.cedearRatio.split(':');
        document.querySelector('#cedear-method')!.textContent = t('cedearMethodLoaded', { cedears, shares });
      }
      document.querySelector('#btc-method')!.textContent = t('btcMethodLoaded', { btc: formatAmount(new Decimal(rates.btcPerShare), 'btc', market).text, date });
      renderWarnings(warningEl, reportWarnings(rates, market));
    },
    onGlobalRates(loaded) {
      // Keep the last price if it could not load; its date is always shown.
      globalRates = loaded ?? globalRates;
      if (rates) update(rates, marketPrices(rates, globalRates));
      showWarnings();
    },
    onFailed(failure) {
      error = failure;
      statusEl.textContent = rates ? t('refreshFailed', { date: reportDateLabel(rates.asOf, market) }) : ratesFailureMessage(failure, market);
      showWarnings();
    },
    onSettled() { refreshButton.disabled = false; statusEl.classList.remove('loading'); },
  });
  refreshButton.addEventListener('click', () => { void ratesRefresher.refresh(); });
  document.querySelector<HTMLDetailsElement>('.methodology')!.addEventListener('toggle', event => {
    if ((event.currentTarget as HTMLDetailsElement).open) analytics.methodologyOpened();
  });
  void ratesRefresher.refresh();
  return { showWarnings };
}
