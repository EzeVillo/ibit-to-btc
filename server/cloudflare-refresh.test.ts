import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KVNamespace, ScheduledController } from '@cloudflare/workers-types';
import worker, { refresh } from '../refresh/worker.ts';
import { fixture } from '../shared/test-fixtures.ts';
import { SNAPSHOT_KEY } from '../shared/snapshot.ts';
import { SOURCES } from '../src/rates.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Cloudflare private scheduled refresh', () => {
  function setup(failedSource?: string) {
    // Verify the explicit Worker secret is used instead of process-global configuration.
    vi.stubEnv('FINNHUB_API_KEY', 'wrong-process-token');
    const csv = 'Fund Holdings as of,"Oct 08, 2026"\nShares Outstanding,"100000"\nTicker,Name,Quantity\nBTC,BITCOIN,56';
    const html = '<tr><td>ISHARES BITCOIN TRUST</td><td></td><td>10:1</td><td></td><td></td><td>IBIT</td><td>IBIT</td></tr>';
    const fetch = vi.fn(async (url: string, options?: RequestInit) => {
      if (url === failedSource) return new Response('', { status: 503 });
      if (url === SOURCES.holdings) return new Response(csv);
      if (url === SOURCES.cedear) return new Response(html);
      if (url === SOURCES.quotes) return Response.json(['IBIT', 'IBITD', 'IBITC'].map(symbol => ({ symbol, c: 50 })));
      if (url === 'https://finnhub.io/api/v1/quote?symbol=IBIT') {
        expect(new Headers(options?.headers).get('X-Finnhub-Token')).toBe('worker-secret');
        return Response.json({ c: 50, t: Math.floor(Date.now() / 1000) });
      }
      throw new Error('Unexpected network request');
    });
    vi.stubGlobal('fetch', fetch);
    const put = vi.fn().mockResolvedValue(undefined);
    const get = vi.fn().mockResolvedValue(fixture());
    const env = { FINNHUB_API_KEY: 'worker-secret', RATES_KV: { get, put } as unknown as KVNamespace };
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
    expect(JSON.parse(value).global.ibitUsd.price).toBe('50');
    expect(value).not.toContain('worker-secret');
    expect(worker).not.toHaveProperty('fetch');
  });
  it('fails before storage or providers when the Worker secret is absent', async () => {
    const { env, fetch, get, put } = setup();
    await expect(refresh({ ...env, FINNHUB_API_KEY: '' })).rejects.toThrow('FINNHUB_API_KEY');
    expect(fetch).not.toHaveBeenCalled(); expect(get).not.toHaveBeenCalled(); expect(put).not.toHaveBeenCalled();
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
