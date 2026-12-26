// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUsageAnalytics } from './analytics';
import config from './analytics-config.json';

beforeEach(() => {
  document.head.innerHTML = '';
  vi.stubGlobal('location', { hostname: 'ibit.ezevillo.com' });
});
afterEach(() => {
  delete window.ibitBeforeSend;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('project usage analytics', () => {
  it.each(['localhost', '127.0.0.1', 'ezevillo-ibit-preview.ezevillodev.workers.dev', 'ezevillo.com.example.org'])('does not load or send analytics on %s', hostname => {
    vi.stubGlobal('location', { hostname });
    const track = vi.fn();
    vi.stubGlobal('umami', { track });
    const usage = createUsageAnalytics('ar');
    usage.conversionUsed('cedear');
    expect(document.querySelector('script')).toBeNull();
    expect(track).not.toHaveBeenCalled();
  });

  it.each([{ doNotTrack: '1' }, { globalPrivacyControl: true }])('respects browser privacy signals: %o', privacy => {
    vi.stubGlobal('navigator', privacy);
    createUsageAnalytics('global');
    expect(document.querySelector('script')).toBeNull();
  });

  it('reuses the shared website and tags IBIT, queues early actions and deduplicates milestones', () => {
    const track = vi.fn();
    vi.stubGlobal('umami', { track });
    const usage = createUsageAnalytics('ar');
    const script = document.querySelector<HTMLScriptElement>('#ibit-analytics')!;
    expect(script.src).toBe(config.scriptUrl);
    expect(script.dataset.websiteId).toBe('3a2b42f0-b1a7-4a50-be31-208570e49c88');
    expect(script.dataset.tag).toBe('ibit-to-btc');
    expect(script.dataset.domains).toBe('ibit.ezevillo.com');
    usage.conversionUsed('cedear'); usage.conversionUsed('btc');
    usage.averageCostUsed(); usage.averageCostUsed();
    usage.averageCostCombined();
    usage.priceTargetUsed(); usage.priceTargetUsed();
    expect(track).not.toHaveBeenCalled();
    script.dispatchEvent(new Event('load'));
    usage.conversionUsed('ibit');
    usage.methodologyOpened(); usage.methodologyOpened();
    expect(track.mock.calls).toEqual([
      ['calculator_used', { project: 'ibit-to-btc', market: 'ar', source: 'cedear' }],
      ['average_cost_used', { project: 'ibit-to-btc', market: 'ar' }],
      ['average_cost_combined', { project: 'ibit-to-btc', market: 'ar' }],
      ['price_target_used', { project: 'ibit-to-btc', market: 'ar' }],
      ['methodology_opened', { project: 'ibit-to-btc', market: 'ar' }],
    ]);
  });

  it('keeps campaign attribution while dropping arbitrary parameters, fragments and referrer queries', () => {
    createUsageAnalytics('ar');
    const payload = window.ibitBeforeSend!('event', {
      url: '/ar/?amount=987654&cost=4321&utm_source=reddit&utm_campaign=launch#987654',
      referrer: 'https://example.org/article?email=private@example.org#secret',
      name: 'calculator_used',
    });
    expect(payload).toEqual({
      url: '/ar/?utm_source=reddit&utm_campaign=launch',
      referrer: 'https://example.org/article', name: 'calculator_used',
    });
    vi.stubGlobal('location', { hostname: 'preview.workers.dev' });
    expect(window.ibitBeforeSend!('event', {})).toBe(false);
  });

  it('does not interrupt use when the tracker fails, throws or rejects', async () => {
    const usage = createUsageAnalytics('global');
    const track = vi.fn().mockImplementationOnce(() => { throw new Error('blocked'); }).mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('umami', { track });
    document.querySelector('#ibit-analytics')!.dispatchEvent(new Event('load'));
    expect(() => usage.conversionUsed('ibit')).not.toThrow();
    expect(() => usage.averageCostUsed()).not.toThrow();
    await Promise.resolve();
    document.querySelector('#ibit-analytics')!.dispatchEvent(new Event('error'));
    usage.methodologyOpened();
    expect(track).toHaveBeenCalledTimes(2);
  });

  it('discards pending events when the script cannot load', () => {
    const usage = createUsageAnalytics('ar');
    const track = vi.fn(); vi.stubGlobal('umami', { track });
    usage.conversionUsed('cedear');
    document.querySelector('#ibit-analytics')!.dispatchEvent(new Event('error'));
    document.querySelector('#ibit-analytics')!.dispatchEvent(new Event('load'));
    usage.averageCostUsed();
    expect(track).not.toHaveBeenCalled();
  });
});
