import { describe, expect, it } from 'vitest';
import { pageTitle, titlePrices } from './page-title';

describe('price-target title', () => {
  it.each([
    [null, [100_000, 200_000, 1_000_000]], [49_300, [100_000, 200_000, 1_000_000]], [109_999, [100_000, 200_000, 1_000_000]],
    [110_001, [150_000, 200_000, 1_000_000]], [165_001, [200_000, 500_000, 1_000_000]], [220_001, [500_000, 1_000_000]],
    [550_001, [1_000_000]], [2_000_000, [1_000_000]],
  ])('with Bitcoin at %s it names %s', (bitcoin, prices) => {
    expect(titlePrices(bitcoin)).toEqual(prices);
  });

  it('names the same prices in both markets', () => {
    expect(pageTitle('target', 'ar')).toBe('Precio del CEDEAR de IBIT si Bitcoin llega a USD 100.000, 200.000 o 1 millón');
    expect(pageTitle('target', 'global')).toBe('IBIT Price if Bitcoin Hits $100K, $200K or $1 Million');
    expect(pageTitle('target', 'ar', 120_000)).toBe('Precio del CEDEAR de IBIT si Bitcoin llega a USD 150.000, 200.000 o 1 millón');
    expect(pageTitle('target', 'global', 120_000)).toBe('IBIT Price if Bitcoin Hits $150K, $200K or $1 Million');
    expect(pageTitle('target', 'global', 600_000)).toBe('IBIT Price if Bitcoin Hits $1 Million');
  });
});
