import { afterEach, expect, it, vi } from 'vitest';
import { fixture } from '../shared/test-fixtures.ts';
import { currentTitlePrice } from './title-price.mjs';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const options = { siteUrl: 'https://ibit.ezevillo.com', gatewayUrl: 'https://rates.workers.dev/api/rates' };
function setup({ published = () => Response.json({ price: 100_000 }), ibit = '28' } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { global } = fixture();
  vi.stubGlobal('fetch', vi.fn(async url => String(url) === 'https://ibit.ezevillo.com/title-price.json' ? published()
    : ibit ? Response.json({ ...global, ibitUsd: { ...global.ibitUsd, price: ibit } }) : new Response(null, { status: 503 })));
}

it('follows Bitcoin from the published price, up and down', async () => {
  setup(); expect(await currentTitlePrice(options)).toBe(100_000);
  setup({ ibit: '67.2' }); expect(await currentTitlePrice(options)).toBe(150_000);
  setup({ published: () => Response.json({ price: 150_000 }), ibit: '56' }); expect(await currentTitlePrice(options)).toBe(150_000);
  setup({ published: () => Response.json({ price: 200_000 }) }); expect(await currentTitlePrice(options)).toBe(100_000);
  expect(console.warn).not.toHaveBeenCalled();
});

it('still builds when a source fails', async () => {
  setup({ published: () => Response.json({ price: 150_000 }), ibit: null });
  expect(await currentTitlePrice(options)).toBe(150_000);
  setup({ published: () => new Response(null, { status: 503 }), ibit: '67.2' });
  expect(await currentTitlePrice(options)).toBe(150_000);
  expect(console.warn).toHaveBeenCalledTimes(2); // One for each failed source.
});
