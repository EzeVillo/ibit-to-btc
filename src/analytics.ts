import config from './analytics-config.json' with { type: 'json' };
import type { Asset } from './conversion';
import type { Market } from './market';

type Payload = Record<string, unknown>;
declare global {
  interface Window {
    umami?: { track: (name: string, properties: Payload) => unknown };
    ibitBeforeSend?: (type: string, payload: Payload) => Payload | false;
  }
}

const campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

/** Keep campaign attribution, but never send arbitrary URL parameters or fragments. */
function cleanUrl(value: unknown, campaign: boolean): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, `https://${config.hostname}`);
    const search = new URLSearchParams();
    if (campaign) for (const key of campaignKeys) {
      const value = url.searchParams.get(key);
      if (value) search.set(key, value.slice(0, 100));
    }
    return `${value.startsWith('/') ? '' : url.origin}${url.pathname}${search.size ? `?${search}` : ''}`;
  } catch { return ''; }
}

/** Each milestone is emitted at most once per document, including while the tracker loads. */
export function createUsageAnalytics(market: Market) {
  const privacy = navigator as Navigator & { globalPrivacyControl?: boolean };
  let enabled = location.hostname === config.hostname && privacy.doNotTrack !== '1' && !privacy.globalPrivacyControl;
  let ready = false;
  const pending: Array<[string, Payload]> = [];
  const milestones = new Set<string>();

  function send(name: string, properties: Payload) {
    try {
      const result = window.umami?.track(name, properties);
      void Promise.resolve(result).catch(() => {});
    } catch { /* Analytics must never interrupt a calculation. */ }
  }

  if (enabled) {
    window.ibitBeforeSend = (_type, payload) => location.hostname === config.hostname ? {
      ...payload, url: cleanUrl(payload.url, true), referrer: cleanUrl(payload.referrer, false),
    } : false;
    const script = document.createElement('script');
    script.id = 'ibit-analytics';
    script.src = config.scriptUrl;
    script.defer = true;
    script.dataset.websiteId = config.websiteId;
    script.dataset.domains = config.hostname;
    script.dataset.tag = config.tag;
    script.dataset.beforeSend = 'ibitBeforeSend';
    script.dataset.excludeHash = 'true';
    script.dataset.doNotTrack = 'true';
    script.addEventListener('load', () => {
      ready = true;
      for (const [name, properties] of pending.splice(0)) send(name, properties);
    }, { once: true });
    script.addEventListener('error', () => { enabled = false; pending.length = 0; }, { once: true });
    document.head.append(script);
  }

  function once(name: string, properties: Payload = {}) {
    if (!enabled || milestones.has(name)) return;
    milestones.add(name);
    const data = { project: config.tag, market, ...properties };
    if (ready) send(name, data);
    else pending.push([name, data]);
  }

  return {
    conversionUsed: (source: Asset) => once('calculator_used', { source }),
    averageCostUsed: () => once('average_cost_used'),
    averageCostCombined: () => once('average_cost_combined'),
    priceTargetUsed: () => once('price_target_used'),
    methodologyOpened: () => once('methodology_opened'),
  };
}
