import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RatesSnapshot } from '../shared/snapshot';
import { fixture, fundFacts } from '../shared/test-fixtures';
import { GLOBAL_SOURCES, SOURCES } from '../src/rates';
import { manualCedearRatio } from './cedear-ratio';
import { refreshRates } from './refresh-rates';
import { BYMA_SESSION_URL } from './byma-session';
import { BITCOIN_PRICE_URL } from './sources';
import { cloudflareSnapshotStore } from './snapshot-store';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function providers(fail?: string) {
  const fetch = vi.fn(async (url: string) => {
    if (url === fail || fail === 'all') return new Response('failure', { status: 429 });
    if (url === SOURCES.holdings) return Response.json(fundFacts());
    if (url === SOURCES.quotes) return Response.json(['IBIT', 'IBITD', 'IBITC'].map(symbol => ({ symbol, c: 50 })));
    if (url === BITCOIN_PRICE_URL) return Response.json({ data: { 1: { symbol: 'BTC', quotes: { USD: { price: 100000 } }, last_updated: Math.floor(Date.now() / 1000) } } });
    if (url === BYMA_SESSION_URL) return Response.json({ isWorkingDay: true, marketOpeningTime: '10:30:00', marketClosingTime: '17:00:00' });
    throw new Error('Unexpected provider URL');
  });
  vi.stubGlobal('fetch', fetch); return fetch;
}

describe('private refresh cycle', () => {
  it('queries all providers exactly once and writes both markets in one snapshot', async () => {
    const fetch = providers();
    const store = { read: vi.fn().mockResolvedValue(null), write: vi.fn().mockResolvedValue(undefined) };
    const result = await refreshRates(store);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(result.snapshot.ar!.sessionSource).toBe('byma');
    expect(fetch.mock.calls.filter(([url]) => url === GLOBAL_SOURCES.holdings)).toHaveLength(1);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(result.arUpdated).toBe(true); expect(result.globalUpdated).toBe(true);
    expect(result.snapshot.ar!.cedearRatio).toBe('10:1'); expect(result.snapshot.global!.ibitUsd!.price).toBe('56');
  });
  it('replaces a ratio stored by the automatic check with the manual one, without contacting Comafi', async () => {
    const fetch = providers();
    const previous = fixture();
    Object.assign(previous.ar!, { cedearRatio: '20:1', cedearsPerShare: '20', ratioFetchedAt: '2026-10-06T12:00:00Z', refreshFailures: ['cedearRatio'] });
    const store = { read: vi.fn().mockResolvedValue(previous), write: vi.fn().mockResolvedValue(undefined) };
    const result = await refreshRates(store);
    const ar = result.snapshot.ar!;
    expect(ar).toMatchObject(manualCedearRatio());
    expect(ar).not.toHaveProperty('ratioFetchedAt');
    expect(fetch).not.toHaveBeenCalledWith(SOURCES.cedear, expect.anything());
    expect(ar.fetchedAt).toBe(ar.holdingsFetchedAt);
    expect(ar.cedearArs!.fetchedAt).not.toBe(fixture().ar!.cedearArs!.fetchedAt);
    expect(ar.refreshFailures).toEqual([]);
    expect(result.arUpdated).toBe(true);
    expect(result.globalUpdated).toBe(true);
  });
  it('does not retry Bitcoin price errors and keeps the previous estimate and its timestamp', async () => {
    const fetch = providers(BITCOIN_PRICE_URL);
    const result = await refreshRates({ read: async () => fixture(), write: async () => {} });
    expect(result.snapshot.global!.ibitUsd).toEqual(fixture().global!.ibitUsd);
    expect(result.quotesUpdated.global).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it('keeps refreshing every source when BYMA does not answer', async () => {
    providers(BYMA_SESSION_URL);
    const { snapshot } = await refreshRates({ read: async () => fixture(), write: async () => {} });
    expect(snapshot.ar!.refreshFailures).toEqual([]);
    expect(snapshot.ar!.sessionSource).toBe('estimated');
    expect(snapshot.ar!.sessionCheckedAt).toBeUndefined();
    providers();
    const answered = await refreshRates({ read: async () => snapshot, write: async () => {} });
    const checkedAt = answered.snapshot.ar!.sessionCheckedAt;
    expect(checkedAt).toBeDefined();
    providers(BYMA_SESSION_URL);
    const failed = await refreshRates({ read: async () => answered.snapshot, write: async () => {} });
    expect(failed.snapshot.ar!.sessionCheckedAt).toBe(checkedAt);
  });
  it('counts a fund report that is still being published as a valid answer and keeps the last complete one', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-10-10T01:00:00Z') });
    const stored = fixture();
    for (const market of ['ar', 'global'] as const) stored[market]!.holdingsFetchedAt = '2026-10-10T00:45:00Z';
    const fetch = providers();
    const answer = fetch.getMockImplementation()!;
    const facts = fundFacts({ btc: 11.2, asOfDate: 20261009 });
    facts.componentsByNameMap.keyFundFacts.containersByNameMap.default.dataPointsByNameMap.sharesOutstanding.asOfDate = 20261008;
    fetch.mockImplementation(async url => url === SOURCES.holdings ? Response.json(facts) : answer(url));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { snapshot } = await refreshRates({ read: async () => stored, write: async () => {} });
    for (const market of ['ar', 'global'] as const) {
      const previous = fixture()[market]!;
      expect(snapshot[market]).toMatchObject({ asOf: previous.asOf, btcPerShare: previous.btcPerShare, refreshFailures: [] });
      expect(snapshot[market]!.holdingsFetchedAt).toBe('2026-10-10T01:00:00.000Z');
    }
    expect(warn).not.toHaveBeenCalled();
  });
  it('keeps a failed fund report with its date while refreshing all quotes', async () => {
    providers(SOURCES.holdings);
    const store = { read: vi.fn().mockResolvedValue(fixture()), write: vi.fn() };
    const result = await refreshRates(store);
    for (const market of ['ar', 'global'] as const) {
      expect(result.snapshot[market]!.asOf).toBe(fixture()[market]!.asOf);
      expect(result.snapshot[market]!.holdingsFetchedAt).toBe(fixture()[market]!.fetchedAt);
      expect(result.snapshot[market]!.fetchedAt).toBe(fixture()[market]!.fetchedAt);
      expect(result.snapshot[market]!.refreshFailures).toContain('holdings');
    }
    expect(result.snapshot.ar).toMatchObject(manualCedearRatio());
    expect(result.quotesUpdated).toEqual({ ar: true, global: true });
    expect(store.write).toHaveBeenCalledOnce();
  });
  it('preserves each successful verification date across repeated failures and clears errors on recovery', async () => {
    providers('all');
    const previous = fixture();
    previous.ar!.holdingsFetchedAt = '2026-10-07T12:00:00Z';
    const store = { read: vi.fn().mockResolvedValue(previous), write: vi.fn() };
    const first = await refreshRates(store);
    store.read.mockResolvedValue(first.snapshot);
    const second = await refreshRates(store);
    expect(second.snapshot.ar!.holdingsFetchedAt).toBe(previous.ar!.holdingsFetchedAt);
    expect(second.snapshot.ar!.cedearUsd).toEqual(previous.ar!.cedearUsd);
    expect(second.snapshot.ar!.refreshFailures).toEqual(expect.arrayContaining(['holdings', 'cedearArs', 'cedearUsd', 'cedearUsdCcl']));
    providers(); store.read.mockResolvedValue(second.snapshot);
    const recovered = await refreshRates(store);
    expect(recovered.snapshot.ar!.refreshFailures).toEqual([]);
    expect(recovered.snapshot.global!.refreshFailures).toEqual([]);
    expect(recovered.snapshot.ar!.holdingsFetchedAt).not.toBe(previous.ar!.holdingsFetchedAt);
  });
  describe('CEDEAR prices found with the market closed', () => {
    afterEach(() => { vi.useRealTimers(); });
    /** One cycle at an Argentine time of Thursday 2026-10-08. Without a CEDEAR price, Data912 is down. */
    async function cycle(previous: RatesSnapshot | null, time: string, bitcoin: number, cedear?: number) {
      vi.useFakeTimers({ toFake: ['Date'], now: at(time) });
      const fetch = providers(cedear ? undefined : SOURCES.quotes);
      const answer = fetch.getMockImplementation()!;
      fetch.mockImplementation(async url => {
        if (url === SOURCES.quotes && cedear) return Response.json([{ symbol: 'IBITD', c: cedear }]);
        if (url === BITCOIN_PRICE_URL) return Response.json({ data: { 1: { symbol: 'BTC', quotes: { USD: { price: bitcoin } }, last_updated: Math.floor(Date.now() / 1000) } } });
        return answer(url);
      });
      return (await refreshRates({ read: async () => previous, write: async () => {} })).snapshot;
    }
    const at = (time: string) => Date.parse(`2026-10-08T${time}:00-03:00`);
    const iso = (time: string) => new Date(at(time)).toISOString();
    const trading = async () => cycle(await cycle(null, '14:45', 47000, 2.8), '15:00', 48000, 2.88);

    it('belong to the last check of the session if Data912 was down at the close', async () => {
      const close = await cycle(await cycle(await trading(), '16:45', 49000), '18:15', 51000);
      const back = await cycle(close, '22:00', 52000, 2.95);
      expect(back.ar!.cedearUsd).toMatchObject({ price: '2.95', quotedAt: iso('16:45'), bitcoinUsd: '49000' });
      const later = await cycle(back, '22:15', 53000, 2.95);
      expect(later.ar!.cedearUsd).toMatchObject({ quotedAt: iso('16:45'), bitcoinUsd: '49000' });
    });
    it('are from now if Data912 kept answering, because CEDEARs trade for an hour after the close that BYMA reports', async () => {
      const last = await cycle(await cycle(await trading(), '17:15', 49000, 2.88), '17:30', 50000, 2.92);
      expect(last.ar!.cedearUsd).toMatchObject({ quotedAt: iso('17:30'), bitcoinUsd: '50000' });
      // That movement shows that there were trades, so it is the last known moment of the session.
      const back = await cycle(await cycle(last, '18:00', 51000), '22:00', 52000, 2.95);
      expect(back.ar!.cedearUsd).toMatchObject({ quotedAt: iso('17:30'), bitcoinUsd: '50000' });
    });
    it('are from now if they are found with the market open', async () => {
      const back = await cycle(await cycle(await trading(), '15:15', 49000), '16:30', 50000, 2.95);
      expect(back.ar!.cedearUsd).toMatchObject({ quotedAt: iso('16:30'), bitcoinUsd: '50000' });
    });
  });
  describe('reasons of the failures in the logs', () => {
    const run = async (previous: RatesSnapshot | null = fixture()) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await refreshRates({ read: async () => previous, write: async () => {} }).catch(() => {});
      return warn.mock.calls;
    };
    it('include every provider', async () => {
      providers('all');
      const calls = await run();
      for (const source of ['holdings', 'bitcoin', 'cedear']) {
        expect(calls).toContainEqual(['Rates source refresh failed.', { source, reason: 'La fuente no respondió correctamente (429).' }]);
      }
      expect(calls).toContainEqual(['BYMA session unavailable, using the usual schedule.', 'BYMA answered HTTP 429.']);
    });
    it('tell which CEDEAR is missing or has an invalid price', async () => {
      const fetch = providers();
      const answer = fetch.getMockImplementation()!;
      fetch.mockImplementation(async url => url === SOURCES.quotes ? Response.json([{ symbol: 'IBIT', c: 50 }, { symbol: 'IBITD', c: 0 }]) : answer(url));
      expect(await run()).toEqual([
        ['Rates source refresh failed.', { source: 'cedear', symbol: 'IBITD', reason: 'Invalid price: 0.' }],
        ['Rates source refresh failed.', { source: 'cedear', symbol: 'IBITC', reason: 'Missing from the answer.' }],
      ]);
    });
    it('include a market that could not be updated', async () => {
      providers(SOURCES.holdings);
      const calls = await run(null);
      for (const market of ['ar', 'global']) expect(calls).toContainEqual(['Market rates update failed.', { market, reason: 'La fuente no respondió correctamente (429).' }]);
    });
    it('are not logged when everything works', async () => {
      providers();
      expect(await run()).toEqual([]);
    });
  });
  it('does not write incomplete markets when the first report cannot be fetched', async () => {
    providers(SOURCES.holdings);
    const store = { read: vi.fn().mockResolvedValue(null), write: vi.fn() };
    await expect(refreshRates(store)).rejects.toThrow('All source updates failed');
    expect(store.write).not.toHaveBeenCalled();
  });
  it('does not spend provider quota when storage cannot be read', async () => {
    const fetch = providers();
    await expect(refreshRates({ read: async () => { throw new Error('KV failed'); }, write: async () => {} })).rejects.toThrow('KV failed');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('private KV REST credentials and bounded calls', () => {
  const env = { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_KV_NAMESPACE_ID: 'b'.repeat(32), CLOUDFLARE_KV_API_TOKEN: 'private-kv-token' };
  it('only calls the configured snapshot URL, keeping credentials out of the body and URL', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(Response.json({ success: true }));
    vi.stubGlobal('fetch', fetch);
    const store = cloudflareSnapshotStore(env);
    expect(await store.read()).toBeNull(); await store.write(fixture());
    const [url, options] = fetch.mock.calls[1];
    expect(url).toBe(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/storage/kv/namespaces/${env.CLOUDFLARE_KV_NAMESPACE_ID}/values/rates%3Av1`);
    expect(options.headers.Authorization).toBe('Bearer private-kv-token');
    expect(options.body).not.toContain('private-kv-token'); expect(options.redirect).toBe('error');
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });
  it('fails before any sources on invalid configuration', () => {
    expect(() => cloudflareSnapshotStore({ ...env, CLOUDFLARE_KV_NAMESPACE_ID: 'invalid' })).toThrow('Configure Cloudflare');
  });
  it('requires write confirmation and does not retry a failed write', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ success: false })); vi.stubGlobal('fetch', fetch);
    await expect(cloudflareSnapshotStore(env).write(fixture())).rejects.toThrow('KV did not confirm');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
