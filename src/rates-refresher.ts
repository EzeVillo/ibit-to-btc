import type { Market } from './market';
import { isGlobalRates } from './rates';
import type { AnyRates, GlobalRates } from './rates';
import { requestRates, RatesLoadError } from './rates-client';

const REFRESH_INTERVAL_MS = 15 * 60 * 1000;

interface RatesView {
  onStart: () => void;
  onLoaded: (rates: AnyRates) => void;
  /** For pages that need the Bitcoin price, which only the international data includes; null if it could not load. */
  onGlobalRates?: (rates: GlobalRates | null) => void;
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
    // Requested at the same time, but the page's own data neither waits for it nor fails with it.
    const separate = view.onGlobalRates && market !== 'global' ? requestRates('global').catch(() => null) : null;
    try {
      const rates = await requestRates(market);
      lastRefresh = Date.now();
      view.onLoaded(rates);
      const globalRates = separate ? await separate : rates;
      view.onGlobalRates?.(globalRates && isGlobalRates(globalRates) ? globalRates : null);
    } catch (error) {
      view.onFailed(error instanceof RatesLoadError ? error : new RatesLoadError('backend'));
    } finally { loading = false; view.onSettled(); }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastRefresh > REFRESH_INTERVAL_MS) void refresh(); });
  setInterval(() => { if (!document.hidden) void refresh(); }, REFRESH_INTERVAL_MS);
  return { refresh };
}
