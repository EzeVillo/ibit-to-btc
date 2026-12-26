import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KVNamespace, ScheduledController } from '@cloudflare/workers-types';
import worker, { refresh } from '../refresh/worker.ts';
import { fixture } from '../shared/test-fixtures.ts';
import { SNAPSHOT_KEY } from '../shared/snapshot.ts';
import { SOURCES } from '../src/rates.ts';
import { BYMA_SESSION_URL } from './byma-session.ts';
import { BITCOIN_PRICE_URL } from './sources.ts';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Cloudflare private scheduled refresh', () => {
  function setup(failedSource?: string) {
    const csv = 'Fund Holdings as of,"Oct 08, 2026"\nShares Outstanding,"100000"\nTicker,Name,Quantity\nBTC,BITCOIN,56';
    const fetch = vi.fn(async (url: string) => {
      if (url === failedSource) return new Response('', { status: 503 });
      if (url === SOURCES.holdings) return new Response(csv);
      if (url === SOURCES.quotes) return Response.json(['IBIT', 'IBITD', 'IBITC'].map(symbol => ({ symbol, c: 50 })));
      if (url === BITCOIN_PRICE_URL) return Response.json({ data: { 1: { symbol: 'BTC', quotes: { USD: { price: 100000 } }, last_updated: Math.floor(Date.now() / 1000) } } });
      if (url === BYMA_SESSION_URL) return Response.json({ isWorkingDay: true, marketOpeningTime: '10:30:00', marketClosingTime: '17:00:00' });
      throw new Error('Unexpected network request');
    });
    vi.stubGlobal('fetch', fetch);
    const put = vi.fn().mockResolvedValue(undefined);
    const get = vi.fn().mockResolvedValue(fixture());
    const env = { RATES_KV: { get, put } as unknown as KVNamespace };
    return { env, fetch, get, put };
  }

  it('writes the existing KV key through a binding after querying each provider once', async () => {
    const { env, fetch, get, put } = setup();
    await worker.scheduled({} as ScheduledController, env);
    expect(get).toHaveBeenCalledWith(SNAPSHOT_KEY, 'json');
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(put).toHaveBeenCalledTimes(1);
    const [key, value] = put.mock.calls[0];
    expect(key).toBe(SNAPSHOT_KEY);
    expect(JSON.parse(value).global.ibitUsd.price).toBe('56');
    expect(worker).not.toHaveProperty('fetch');
  });
  it('retains the previous report while refreshing other providers without retrying', async () => {
    const { env, fetch, put } = setup(SOURCES.holdings);
    await refresh(env);
    expect(fetch).toHaveBeenCalledTimes(4); expect(put).toHaveBeenCalledOnce();
    const stored = JSON.parse(put.mock.calls[0][1]);
    expect(stored.ar.holdingsFetchedAt).toBe(fixture().ar!.fetchedAt);
    expect(stored.ar.refreshFailures).toEqual(['holdings']);
    expect(stored.global.refreshFailures).toEqual(['holdings']);
  });
  it('does not query providers if KV cannot be read', async () => {
    const { env, fetch, get, put } = setup();
    get.mockRejectedValue(new Error('KV unavailable'));
    await expect(refresh(env)).rejects.toThrow('KV unavailable');
    expect(fetch).not.toHaveBeenCalled(); expect(put).not.toHaveBeenCalled();
  });
});
