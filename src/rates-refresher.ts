import type { Market } from './market';
import type { AnyRates } from './rates';
import { requestRates, RatesLoadError } from './rates-client';

const REFRESH_INTERVAL_MS = 15 * 60 * 1000;

interface RatesView {
  onStart: () => void;
  onLoaded: (rates: AnyRates) => void;
  onFailed: (error: RatesLoadError) => void;
  onSettled: () => void;
}

/** Load the stored rates now, on demand and while the page stays visible. */
export function createRatesRefresher(market: Market, view: RatesView) {
  let loading = false;
  let lastRefresh = 0;

  async function refresh(): Promise<void> {
    if (loading) return;
    loading = true; view.onStart();
    try {
      const rates = await requestRates(market);
      lastRefresh = Date.now();
      view.onLoaded(rates);
    } catch (error) {
      view.onFailed(error instanceof RatesLoadError ? error : new RatesLoadError('backend'));
    } finally { loading = false; view.onSettled(); }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastRefresh > REFRESH_INTERVAL_MS) void refresh(); });
  setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH_INTERVAL_MS);
  return { refresh };
}
