import { describe, expect, it } from 'vitest';
import { fixture } from './test-fixtures';
import { nextTitlePrice, readPublishedTitlePrice } from './title-price';

/** The fixture represents 0.00056 BTC per share. */
const ratesAt = (bitcoin: number) => ({ ...fixture().global!, ibitUsd: { ...fixture().global!.ibitUsd!, price: String(bitcoin * 0.00056) } });

describe('first price of the price-target title', () => {
  it.each([[49_300, 100_000], [109_900, 100_000], [110_100, 150_000], [165_100, 200_000], [220_100, 500_000], [550_100, 1_000_000], [2_000_000, 1_000_000]])('with Bitcoin at %s it is %s', (bitcoin, price) => {
    expect(nextTitlePrice(ratesAt(bitcoin), 100_000)).toBe(price);
  });
  it.each([[105_000, 150_000, 150_000], [90_100, 150_000, 150_000], [89_900, 150_000, 100_000], [50_000, 150_000, 100_000], [170_000, 500_000, 200_000], [50_000, 1_000_000, 100_000]])('when Bitcoin falls to %s it goes from %s to %s', (bitcoin, published, price) => {
    expect(nextTitlePrice(ratesAt(bitcoin), published)).toBe(price);
  });
  it('stays the same without a Bitcoin price', () => {
    expect(nextTitlePrice({ ...ratesAt(300_000), ibitUsd: null }, 150_000)).toBe(150_000);
  });
  it('reads the published price and rejects anything else', async () => {
    expect(await readPublishedTitlePrice(Response.json({ price: 150_000 }))).toBe(150_000);
    expect(await readPublishedTitlePrice(new Response('Not found', { status: 404 }))).toBe(100_000);
    await expect(readPublishedTitlePrice(new Response(null, { status: 503 }))).rejects.toThrow('HTTP 503');
    await expect(readPublishedTitlePrice(Response.json({ price: 123 }))).rejects.toThrow('Invalid title-price.json');
  });
});
