import { describe, expect, it } from 'vitest';
import { pageTitle } from './page-title';

describe('price-target title', () => {
  it.each([
    [100_000, '$100K, $200K or $1 Million', '100.000, 200.000 o 1 millón'],
    [150_000, '$150K, $200K or $1 Million', '150.000, 200.000 o 1 millón'],
    [200_000, '$200K, $500K or $1 Million', '200.000, 500.000 o 1 millón'],
    [500_000, '$500K or $1 Million', '500.000 o 1 millón'],
    [1_000_000, '$1 Million', '1 millón'],
  ])('starting at %s names the same prices in both markets', (first, global, ar) => {
    expect(pageTitle('target', 'global', first)).toBe(`IBIT Price if Bitcoin Hits ${global}`);
    expect(pageTitle('target', 'ar', first)).toBe(`Precio del CEDEAR de IBIT si Bitcoin llega a USD ${ar}`);
  });
});
