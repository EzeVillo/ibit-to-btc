// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateAverageCost } from './average-cost';
import type { Market } from './market';
import { fixture } from '../shared/test-fixtures';

const { requestRates } = vi.hoisted(() => ({ requestRates: vi.fn() }));
vi.mock('./rates-client', async importOriginal => ({ ...await importOriginal<object>(), requestRates }));

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bitcoin = () => byId<HTMLInputElement>('target-bitcoin');
const unit = () => byId<HTMLInputElement>('target-unit');
const result = () => byId('target-result').textContent;
const table = () => [...document.querySelectorAll('#target-table tr')].map(row => [...row.children].map(cell => cell.textContent));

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
    expect([bitcoin().value, unit().value]).toEqual(['100000', '56']);
    expect(result()).toBe('With Bitcoin at USD 100,000.00, each IBIT share would be worth about USD 56.00. Today it is at USD 28.00: that would be a change of +100.00%.');
    enter(unit(), '14');
    expect(bitcoin().value).toBe('25000');
    expect(result()).toContain('Bitcoin at USD 25,000.00'); expect(result()).toContain('−50.00%');
    expect(bitcoin().classList.contains('calculated')).toBe(true); expect(unit().classList.contains('calculated')).toBe(false);
    enter(bitcoin(), '1000000'); expect(unit().value).toBe('560');
    expect(document.querySelector('#app')!.textContent).not.toMatch(/CEDEAR|MEP|Comafi|pesos|Precio/);
  });

  it('uses the Bitcoin that each CEDEAR represents in Argentina, like the average cost', async () => {
    await boot();
    expect(unit().value).toBe('5,6');
    expect(result()).toBe('Con Bitcoin a USD 100.000,00, cada CEDEAR valdría unos USD 5,60. Bitcoin hoy está a USD 50.000,00: sería un cambio de +100,00\u00a0%.');
    expect(byId('target-market').textContent).toBe('Hoy el CEDEAR cotiza a USD 2,94 MEP; por el Bitcoin que representa, serían USD 2,80.');
    // The same CEDEAR price means the same Bitcoin price on both pages.
    enter(unit(), '5,04'); expect(bitcoin().value).toBe('90000');
    const purchase = { type: 'cedear' as const, name: '', quantity: '100', price: '5,04', paid: '' };
    expect(calculateAverageCost([purchase], priced().ar, 'ar').costPerBtc!.eq(90000)).toBe(true);
    expect(table()[2]).toEqual(['100.000', '5,60', '56,00']);
    expect(table().at(-1)).toEqual(['1.000.000', '56,00', '560,00']);
    expect(byId('data-warning').hidden).toBe(true);
  });

  it('follows the number typed last when prices are refreshed', async () => {
    await boot();
    enter(unit(), '5,60');
    const { ar, global } = priced();
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? ar : { ...global, ibitUsd: { ...global.ibitUsd, price: '56' } });
    byId<HTMLButtonElement>('refresh').click(); await vi.advanceTimersByTimeAsync(0);
    expect([unit().value, bitcoin().value]).toEqual(['5,60', '100000']);
  });

  it('explains an empty field, an invalid character and a missing quote', async () => {
    await boot();
    enter(bitcoin(), ''); expect(unit().value).toBe(''); expect(result()).toContain('Ingresá un precio');
    enter(bitcoin(), '0'); expect(result()).toContain('Ingresá un precio');
    enter(bitcoin(), '90000'); enter(bitcoin(), '90000x');
    expect(bitcoin().value).toBe('90000'); expect(byId('target-feedback').hidden).toBe(false);
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsd: null } : priced().global);
    await boot();
    // Only the comparison with the market needs the quote.
    expect(unit().value).toBe('5,6'); expect(byId('target-market').textContent).toBe('');
    expect(byId('data-warning').textContent).toContain('CEDEAR en USD MEP');
  });

  it('does not fill a field with a number it would not let edit', async () => {
    await boot();
    enter(unit(), '999999999999');
    expect(bitcoin().value).toBe(''); expect(result()).toContain('Con Bitcoin a USD');
  });
});
