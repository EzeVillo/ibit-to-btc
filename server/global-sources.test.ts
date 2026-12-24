import { afterEach, describe, expect, it, vi } from 'vitest';
import { BITCOIN_PRICE_URL, fetchGlobalRates, parseBitcoinPrice } from './sources';
import { SOURCES } from '../src/rates';

const fetchedAt = '2026-10-06T17:00:00Z';
const timestamp = Date.parse('2026-10-06T16:59:00Z') / 1000;
const csv = `Fund Holdings as of,"Oct 05, 2026"\nShares Outstanding,"100000"\nTicker,Name,Quantity\nBTC,BITCOIN,56`;
const ticker = (price: unknown, last_updated: unknown = Math.floor(Date.now() / 1000), symbol = 'BTC') => ({ data: { 1: { symbol, quotes: { USD: { price } }, last_updated } }, metadata: { error: null } });
afterEach(() => { vi.unstubAllGlobals(); });

describe('Bitcoin price parsing', () => {
  it('keeps the time of the price separate from the retrieval time', () => {
    const { price, quotedAt } = parseBitcoinPrice(ticker(48459.5, timestamp), fetchedAt);
    expect(price.toFixed()).toBe('48459.5'); expect(quotedAt).toBe('2026-10-06T16:59:00.000Z');
  });
  it.each([null, [], {}, { data: null }, ticker(0, timestamp), ticker(-5, timestamp), ticker('50', timestamp), ticker(Infinity, timestamp), ticker(50, 0), ticker(50, null),
    ticker(50, timestamp + 86400), ticker(50, timestamp + 0.5), ticker(50, timestamp, 'ETH')])('rejects %j instead of inventing a price', value => {
    expect(() => parseBitcoinPrice(value, fetchedAt)).toThrow();
  });
});

describe('global source isolation', () => {
  it('estimates IBIT as BTC per share times the Bitcoin price, using only the fund report and the fixed ticker', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === SOURCES.holdings) return new Response(csv);
      expect(url).toBe(BITCOIN_PRICE_URL);
      return Response.json(ticker(48459));
    });
    vi.stubGlobal('fetch', fetchMock);
    const data = await fetchGlobalRates();
    expect(data.ibitUsd!.price).toBe('27.13704'); expect(data.quoteStatus).toBe('available');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(data)).not.toContain('Comafi');
  });
  it.each([429, 403, 500])('retains fund conversions when the price API returns HTTP %s', async status => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === SOURCES.holdings ? new Response(csv) : new Response('API error', { status })));
    const data = await fetchGlobalRates(); expect(data.ibitUsd).toBeNull(); expect(data.quoteStatus).toBe('unavailable');
    expect(data.refreshFailures).toEqual(['ibitUsd']); expect(data.holdingsBtc).toBe('56');
  });
  it('fails explicitly if the essential fund report fails, regardless of the price', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === SOURCES.holdings ? new Response('Unavailable', { status: 500 }) : Response.json(ticker(48459))));
    await expect(fetchGlobalRates()).rejects.toThrow();
  });
});
