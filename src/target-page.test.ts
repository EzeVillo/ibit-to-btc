// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Decimal from 'decimal.js';
import type { Market } from './market';
import { fixture } from '../shared/test-fixtures';
import { examplePrice } from './price-target';
import { holdingsKey } from './holdings-storage';
import type { Holding } from './average-cost';

const { requestRates } = vi.hoisted(() => ({ requestRates: vi.fn() }));
vi.mock('./rates-client', async importOriginal => ({ ...await importOriginal<object>(), requestRates }));

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bitcoin = () => byId<HTMLInputElement>('target-bitcoin');
const unit = () => byId<HTMLInputElement>('target-unit');
const result = () => byId('target-result').textContent;
const cells = (id: string) => [...document.querySelectorAll(`#${id} tr`)].map(row => [...row.children].map(cell => cell.textContent));
const table = () => cells('target-table');
const comparison = () => cells('target-compare-rows');

function enter(input: HTMLInputElement, value: string) {
  input.value = value; input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
}
// Bitcoin at USD 50000 and the CEDEAR at USD 2.94, 5% above the Bitcoin it represents.
function priced() {
  const { ar, global } = fixture();
  return { ar: { ...ar!, cedearUsd: { ...ar!.cedearUsd!, price: '2.94' } }, global: { ...global!, ibitUsd: { ...global!.ibitUsd!, price: '28' } } };
}
async function boot(market: Market = 'ar') {
  vi.resetModules();
  vi.stubGlobal('location', { hostname: 'localhost', pathname: market === 'ar' ? '/ar/precio-objetivo/' : '/price-target/', assign: vi.fn() });
  document.head.innerHTML = '<meta name="description" content="">';
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main');
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  localStorage.clear(); vi.useFakeTimers(); vi.setSystemTime('2026-10-08T17:05:00Z');
  requestRates.mockReset(); requestRates.mockImplementation(async (market: Market) => priced()[market]);
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('price-target page', () => {
  it('starts with an example and calculates in both directions', async () => {
    await boot('global');
    expect(document.querySelector('h1')!.textContent).toBe('What will IBIT be worth if Bitcoin hits your price target?');
    expect(document.querySelector('.site-nav [aria-current="page"]')!.getAttribute('href')).toBe('/price-target/');
    expect([bitcoin().value, unit().value]).toEqual(['75000', '42']);
    expect(result()).toBe('With Bitcoin at USD 75,000.00, each IBIT share would be worth about USD 42.00. Today it is at USD 28.00: that would be a change of +50.00%.');
    enter(unit(), '14');
    expect(bitcoin().value).toBe('25000');
    expect(result()).toContain('Bitcoin at USD 25,000.00'); expect(result()).toContain('−50.00%');
    expect(bitcoin().classList.contains('calculated')).toBe(true); expect(unit().classList.contains('calculated')).toBe(false);
    enter(bitcoin(), '1000000'); expect(unit().value).toBe('560');
    expect(document.querySelector('#app')!.textContent).not.toMatch(/CEDEAR|MEP|Comafi|pesos|Precio/);
  });

  it('keeps today’s difference between the CEDEAR and Bitcoin in Argentina', async () => {
    await boot();
    expect([bitcoin().value, unit().value]).toEqual(['75000', '4,41']);
    enter(bitcoin(), '100000'); expect(unit().value).toBe('5,88');
    expect(result()).toBe('Con Bitcoin a USD 100.000,00, cada CEDEAR valdría unos USD 5,88 MEP. Su último precio es USD 2,94: sería un cambio de +100,00\u00a0%.');
    enter(unit(), '2,94'); expect(bitcoin().value).toBe('50000');
    expect(result()).toBe('Con Bitcoin a USD 50.000,00, cada CEDEAR valdría unos USD 2,94 MEP.');
    // Today's price gives today's Bitcoin, and the Bitcoin it represents is shown next to it.
    expect(comparison()).toEqual([['Bitcoin', '50.000,00', '50.000,00'], ['Precio del CEDEAR', '2,94', '2,94'], ['Valor del Bitcoin que representa', '2,80', '2,80'], ['Diferencia', '+5,00\u00a0%', '+5,00\u00a0%']]);
    enter(bitcoin(), '100000');
    expect(comparison()).toEqual([['Bitcoin', '50.000,00', '100.000,00'], ['Precio del CEDEAR', '2,94', '5,88'], ['Valor del Bitcoin que representa', '2,80', '5,60'], ['Diferencia', '+5,00\u00a0%', '+5,00\u00a0%']]);
    enter(bitcoin(), ''); expect(comparison().map(row => row[2])).toEqual(['—', '—', '—', '—']);
    expect(document.querySelector('#target-compare thead')!.textContent).toBe('Último precioCon tu objetivo');
    // IBIT follows the fund report.
    expect(table()[2]).toEqual(['100.000', '5,88', '56,00']);
    expect(table().at(-1)).toEqual(['1.000.000', '58,80', '560,00']);
    expect(byId('data-warning').hidden).toBe(true);
  });

  it('follows the number typed last when prices are refreshed', async () => {
    await boot();
    enter(unit(), '5,88');
    const { ar, global } = priced();
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? ar : { ...global, ibitUsd: { ...global.ibitUsd, price: '56' } });
    byId<HTMLButtonElement>('refresh').click(); await vi.advanceTimersByTimeAsync(0);
    expect([unit().value, bitcoin().value]).toEqual(['5,88', '200000']);
  });

  it.each([[null, 100_000], ['40000', 50_000], ['49300', 75_000], ['68181', 75_000], ['68182', 100_000], ['90909', 100_000], ['90910', 150_000], ['1200000', 1_000_000]])('with Bitcoin at %s the example is %s', (today, example) => {
    expect(examplePrice(today === null ? null : new Decimal(today))).toBe(example);
  });

  it.each(['ar', 'global'] as const)('moves the example with Bitcoin without touching a typed price (%s)', async market => {
    const { ar, global } = priced();
    const withIbitAt = (price: string) => requestRates.mockImplementation(async (requested: Market) => requested === 'ar' ? ar : { ...global, ibitUsd: { ...global.ibitUsd, price } });
    const refresh = async () => { byId<HTMLButtonElement>('refresh').click(); await vi.advanceTimersByTimeAsync(0); };
    withIbitAt('67.2'); // Bitcoin at USD 120000.
    await boot(market);
    expect(bitcoin().value).toBe('150000'); expect(result()).toContain('+25');
    withIbitAt('78.4'); await refresh(); // Bitcoin at USD 140000, less than 10% below 150000.
    expect(bitcoin().value).toBe('200000');
    enter(bitcoin(), '100000'); withIbitAt('112'); await refresh(); // Bitcoin at USD 200000.
    expect(bitcoin().value).toBe('100000');
  });

  it('starts empty in Argentina and with USD 100,000 internationally while Bitcoin has no price', async () => {
    const { ar, global } = priced();
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? ar : { ...global, ibitUsd: null });
    await boot(); expect(bitcoin().value).toBe('');
    await boot('global'); expect([bitcoin().value, unit().value]).toEqual(['100000', '56']);
  });

  it('compares the CEDEAR with Bitcoin at the same moment, however much Bitcoin moved since then', async () => {
    const at = (bitcoin: number | null) => requestRates.mockImplementation(async (market: Market) => market === 'ar'
      ? { ...priced().ar, cedearUsd: { ...priced().ar.cedearUsd, bitcoinUsd: '50000' } }
      : { ...priced().global, ...bitcoin ? { ibitUsd: { ...priced().global.ibitUsd, price: (bitcoin * 0.00056).toFixed(8) } } : { ibitUsd: null, quoteStatus: 'unavailable' } });
    localStorage.setItem(holdingsKey('ar'), JSON.stringify([{ type: 'cedear', name: '', quantity: '1000', price: '2,94', paid: '' }, { type: 'btc', name: '', quantity: '0.01', price: '50000', paid: '' }]));
    for (const today of [50000, 45000, 65000]) {
      at(today); await boot(); enter(bitcoin(), '100000');
      expect(unit().value).toBe('5,88');
      expect(comparison()).toEqual([['Bitcoin', '50.000,00', '100.000,00'], ['Precio del CEDEAR', '2,94', '5,88'], ['Valor del Bitcoin que representa', '2,80', '5,60'], ['Diferencia', '+5,00\u00a0%', '+5,00\u00a0%']]);
      // Both purchases were made with Bitcoin at 50000, so that is where they break even.
      expect(['value', 'gain', 'break-even'].map(id => byId(`target-holdings-${id}`).textContent)).toEqual(['USD 6.880,00', '+USD 3.440,00 (+100,00\u00a0%)', 'USD 50.000,00']);
    }
    // At the current Bitcoin price, the change is the one the CEDEAR has not made yet.
    at(45000); await boot(); enter(bitcoin(), '45000');
    expect(result()).toContain('unos USD 2,65 MEP'); expect(result()).toContain('−10,00');
    at(null); await boot(); enter(bitcoin(), '100000'); expect(unit().value).toBe('5,88');
  });

  it('explains an empty field, an invalid character and a missing price', async () => {
    await boot();
    enter(bitcoin(), ''); expect(unit().value).toBe(''); expect(result()).toContain('Ingresá un precio');
    enter(bitcoin(), '0'); expect(result()).toContain('Ingresá un precio');
    enter(bitcoin(), '90000'); enter(bitcoin(), '90000x');
    expect(bitcoin().value).toBe('90000'); expect(byId('target-feedback').hidden).toBe(false);
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsd: null } : priced().global);
    await boot();
    expect(unit().value).toBe(''); expect(result()).toContain('Falta una cotización');
    expect(table()[2]).toEqual(['100.000', '—', '56,00']); expect(byId('target-compare').hidden).toBe(true);
    expect(byId('data-warning').textContent).toContain('CEDEAR en USD MEP');
  });

  describe('with saved purchases', () => {
    const save = (market: Market, ...purchases: Array<Partial<Holding>>) => localStorage.setItem(holdingsKey(market), JSON.stringify(purchases.map(purchase => ({ name: '', quantity: '', price: '', paid: '', ...purchase }))));
    const mine = () => ['value', 'gain-label', 'gain', 'break-even'].map(id => byId(`target-holdings-${id}`).textContent);

    it('is hidden without them and does not mix versions', async () => {
      save('global', { type: 'btc', quantity: '0.01', price: '60000' });
      await boot(); expect(byId('target-holdings').hidden).toBe(true); expect(byId('target-break-even').hidden).toBe(false);
    });

    it('values Bitcoin and CEDEARs at the target and finds the Bitcoin price that recovers what was paid', async () => {
      save('ar', { type: 'cedear', quantity: '100', price: '3,50' }, { type: 'btc', quantity: '0.01', price: '60000' });
      await boot();
      enter(bitcoin(), '100000');
      // Today 294 + 500 against 350 + 600; at twice the price, 588 + 1000. It breaks even at 50000 × 950 / 794.
      expect(mine()).toEqual(['USD 1.588,00', 'Ganancia', '+USD 638,00 (+67,16\u00a0%)', '≈ USD 59.823,68']);
      expect(byId('target-break-even').hidden).toBe(true);
      vi.advanceTimersByTime(450); expect(byId('target-announcement').textContent).toContain('Tus compras: Ganancia +USD 638,00');
      // Rounded to cents, it recovers what was paid except for less than a cent.
      enter(bitcoin(), '59823,68'); expect(mine()[2]).toBe('USD < 0,01 (< 0,01\u00a0%)');
      enter(unit(), '2,94'); expect(mine().slice(0, 3)).toEqual(['USD 794,00', 'Pérdida', '−USD 156,00 (−16,42\u00a0%)']);
      enter(bitcoin(), ''); expect(mine()).toEqual(['—', 'Ganancia', '—', '≈ USD 59.823,68']);
    });

    it('values a purchase in CCL with its own price and warns if it is missing', async () => {
      save('ar', { type: 'cedear', quantity: '100', price: '2,80', ccl: true });
      requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsdCcl: { ...priced().ar.cedearUsdCcl!, price: '2.80' } } : priced().global);
      await boot(); enter(bitcoin(), '100000');
      expect(mine()).toEqual(['USD 560,00', 'Ganancia', '+USD 280,00 (+100,00\u00a0%)', 'USD 50.000,00']);
      requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsdCcl: null } : priced().global);
      await boot(); expect(byId('target-holdings').hidden).toBe(true); expect(byId('data-warning').textContent).toContain('USD CCL');
    });

    it('works internationally, with a price alone, and counts unfinished purchases apart', async () => {
      save('global', { type: 'ibit', price: '35' });
      await boot('global'); enter(bitcoin(), '100000');
      expect(mine().slice(1)).toEqual(['Gain', '+60.00%', 'USD 62,500.00']); expect(byId('target-holdings-value-row').hidden).toBe(true);
      save('global', { type: 'ibit', quantity: '10', price: '35' }, { type: 'btc', price: '1' });
      window.dispatchEvent(new StorageEvent('storage', { key: holdingsKey('global') }));
      expect(mine()).toEqual(['USD 560.00', 'Gain', '+USD 210.00 (+60.00%)', 'USD 62,500.00']);
      expect(byId('target-holdings-note').textContent).toContain('not counted: 1');
      expect(document.querySelector('#target-holdings a')!.getAttribute('href')).toBe('/average-cost/');
    });
  });

  describe('without purchases to value', () => {
    const invitation = () => byId('target-holdings-empty');
    const link = () => byId<HTMLAnchorElement>('target-holdings-empty-link');
    const save = (market: Market, list: Array<Partial<Holding>>) => localStorage.setItem(holdingsKey(market), JSON.stringify(list.map(item => ({ name: '', quantity: '', price: '', paid: '', ...item }))));

    it.each([['ar', '/ar/precio-promedio/', 'Cargar mis compras'], ['global', '/average-cost/', 'Add my purchases']] as const)('explains what they are for and links to add them (%s)', async (market, path, text) => {
      await boot(market);
      expect(invitation().hidden).toBe(false);
      expect([link().getAttribute('href'), link().textContent]).toEqual([path, text]);
      save(market, [{ type: 'btc', quantity: '0.5', price: '40000' }]);
      window.dispatchEvent(new StorageEvent('storage', { key: holdingsKey(market) }));
      expect(invitation().hidden).toBe(true); expect(byId('target-holdings').hidden).toBe(false);
    });

    it('says when the ones there are unfinished, but not because a quote is missing', async () => {
      save('ar', [{ type: 'cedear', quantity: '100' }]);
      await boot();
      expect(invitation().hidden).toBe(false);
      expect(invitation().textContent).toContain('les faltan datos'); expect(link().textContent).toBe('Ver mis compras');
      save('ar', [{ type: 'cedear', quantity: '100', price: '2,8' }]);
      requestRates.mockImplementation(async (market: Market) => ({ ...priced()[market], cedearUsd: null }));
      await boot();
      expect(invitation().hidden).toBe(true); expect(byId('target-holdings').hidden).toBe(true);
    });
  });

  it('does not fill a field with a number it would not let edit', async () => {
    await boot();
    enter(unit(), '999999999999');
    expect(bitcoin().value).toBe(''); expect(result()).toContain('Con Bitcoin a USD');
  });
});
