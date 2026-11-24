import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixture } from '../shared/test-fixtures';
import { GLOBAL_SOURCES, SOURCES } from '../src/rates';
import { refreshRates } from './refresh-rates';
import { cloudflareSnapshotStore } from './snapshot-store';

const csv = 'Fund Holdings as of,"Oct 08, 2026"\nShares Outstanding,"100000"\nTicker,Name,Quantity\nBTC,BITCOIN,56';
const html = '<table><tr><td>ISHARES BITCOIN TRUST</td><td></td><td>10:1</td><td></td><td></td><td>IBIT</td><td>IBIT</td></tr></table>';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function providers(fail?: string) {
  vi.stubEnv('FINNHUB_API_KEY', 'private-finnhub-token');
  const fetch = vi.fn(async (url: string) => {
    if (url === fail || fail === 'all') return new Response('failure', { status: 429 });
    if (url === SOURCES.holdings) return new Response(csv);
    if (url === SOURCES.cedear) return new Response(html);
    if (url === SOURCES.quotes) return Response.json(['IBIT', 'IBITD', 'IBITC'].map(symbol => ({ symbol, c: 50 })));
    if (url === 'https://finnhub.io/api/v1/quote?symbol=IBIT') return Response.json({ c: 50, t: Math.floor(Date.now() / 1000) });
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
    expect(fetch.mock.calls.filter(([url]) => url === GLOBAL_SOURCES.holdings)).toHaveLength(1);
    expect(store.write).toHaveBeenCalledTimes(1);
    expect(result.arUpdated).toBe(true); expect(result.globalUpdated).toBe(true);
    expect(result.snapshot.ar!.cedearRatio).toBe('10:1'); expect(result.snapshot.global!.ibitUsd!.price).toBe('50');
    expect(JSON.stringify(result.snapshot)).not.toContain('private-finnhub-token');
  });
  it('keeps only the Comafi ratio and its legacy date while updating the fund and all prices', async () => {
    providers(SOURCES.cedear);
    const store = { read: vi.fn().mockResolvedValue(fixture()), write: vi.fn().mockResolvedValue(undefined) };
    const result = await refreshRates(store);
    const ar = result.snapshot.ar!;
    expect(ar.cedearRatio).toBe(fixture().ar!.cedearRatio);
    expect(ar.ratioFetchedAt).toBe(fixture().ar!.fetchedAt);
    expect(ar.fetchedAt).toBe(ar.ratioFetchedAt);
    expect(ar.holdingsFetchedAt).not.toBe(ar.ratioFetchedAt);
    expect(ar.cedearArs!.fetchedAt).not.toBe(fixture().ar!.cedearArs!.fetchedAt);
    expect(ar.refreshFailures).toEqual(['cedearRatio']);
    expect(result.arUpdated).toBe(true);
    expect(result.globalUpdated).toBe(true);
  });
  it('does not retry Finnhub errors and keeps the previous quote timestamp', async () => {
    const fetch = providers('https://finnhub.io/api/v1/quote?symbol=IBIT');
    const result = await refreshRates({ read: async () => fixture(), write: async () => {} });
    expect(result.snapshot.global!.ibitUsd).toEqual(fixture().global!.ibitUsd);
    expect(result.quotesUpdated.global).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it('keeps a failed fund report with its date while refreshing ratios and all quotes', async () => {
    providers(SOURCES.holdings);
    const store = { read: vi.fn().mockResolvedValue(fixture()), write: vi.fn() };
    const result = await refreshRates(store);
    for (const market of ['ar', 'global'] as const) {
      expect(result.snapshot[market]!.asOf).toBe(fixture()[market]!.asOf);
      expect(result.snapshot[market]!.holdingsFetchedAt).toBe(fixture()[market]!.fetchedAt);
      expect(result.snapshot[market]!.fetchedAt).toBe(fixture()[market]!.fetchedAt);
      expect(result.snapshot[market]!.refreshFailures).toContain('holdings');
    }
    expect(result.snapshot.ar!.ratioFetchedAt).not.toBe(fixture().ar!.fetchedAt);
    expect(result.quotesUpdated).toEqual({ ar: true, global: true });
    expect(store.write).toHaveBeenCalledOnce();
  });
  it('preserves each successful verification date across repeated failures and clears errors on recovery', async () => {
    providers('all');
    const previous = fixture();
    previous.ar!.holdingsFetchedAt = '2026-10-07T12:00:00Z';
    previous.ar!.ratioFetchedAt = '2026-10-06T12:00:00Z';
    const store = { read: vi.fn().mockResolvedValue(previous), write: vi.fn() };
    const first = await refreshRates(store);
    store.read.mockResolvedValue(first.snapshot);
    const second = await refreshRates(store);
    expect(second.snapshot.ar!.holdingsFetchedAt).toBe(previous.ar!.holdingsFetchedAt);
    expect(second.snapshot.ar!.ratioFetchedAt).toBe(previous.ar!.ratioFetchedAt);
    expect(second.snapshot.ar!.cedearUsd).toEqual(previous.ar!.cedearUsd);
    expect(second.snapshot.ar!.refreshFailures).toEqual(expect.arrayContaining(['holdings', 'cedearRatio', 'cedearArs', 'cedearUsd', 'cedearUsdCcl']));
    providers(); store.read.mockResolvedValue(second.snapshot);
    const recovered = await refreshRates(store);
    expect(recovered.snapshot.ar!.refreshFailures).toEqual([]);
    expect(recovered.snapshot.global!.refreshFailures).toEqual([]);
    expect(recovered.snapshot.ar!.ratioFetchedAt).not.toBe(previous.ar!.ratioFetchedAt);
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
