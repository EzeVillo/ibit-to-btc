// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Decimal from 'decimal.js';
import type { Market } from './market';
import { fixture } from '../shared/test-fixtures';
import { examplePrice } from './price-target';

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
  vi.useFakeTimers(); vi.setSystemTime('2026-10-08T17:05:00Z');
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
    expect(result()).toBe('Con Bitcoin a USD 100.000,00, cada CEDEAR valdría unos USD 5,88 MEP. Hoy está a USD 2,94: sería un cambio de +100,00\u00a0%.');
    enter(unit(), '2,94'); expect(bitcoin().value).toBe('50000');
    expect(result()).toBe('Con Bitcoin a USD 50.000,00, cada CEDEAR valdría unos USD 2,94 MEP.');
    // Today's price gives today's Bitcoin, and the Bitcoin it represents is shown next to it.
    expect(comparison()).toEqual([['Precio del CEDEAR', '2,94', '2,94'], ['Valor del Bitcoin que representa', '2,80', '2,80'], ['Diferencia', '+5,00\u00a0%', '+5,00\u00a0%']]);
    enter(bitcoin(), '100000');
    expect(comparison()).toEqual([['Precio del CEDEAR', '2,94', '5,88'], ['Valor del Bitcoin que representa', '2,80', '5,60'], ['Diferencia', '+5,00\u00a0%', '+5,00\u00a0%']]);
    enter(bitcoin(), ''); expect(comparison().map(row => row[2])).toEqual(['—', '—', '—']);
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
    expect(document.title).toContain(market === 'ar' ? 'USD 150.000, 200.000 o 1 millón' : '$150K, $200K or $1 Million');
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

  it('does not fill a field with a number it would not let edit', async () => {
    await boot();
    enter(unit(), '999999999999');
    expect(bitcoin().value).toBe(''); expect(result()).toContain('Con Bitcoin a USD');
  });
});
