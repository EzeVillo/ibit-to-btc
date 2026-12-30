// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Decimal from 'decimal.js';
import type { Holding, HoldingType } from './average-cost';
import { holdingsCsv } from './holdings-csv';
import { holdingsKey, loadHoldings, MAX_HOLDINGS } from './holdings-storage';
import type { Market } from './market';
import { fixture } from '../shared/test-fixtures';

const { requestRates } = vi.hoisted(() => ({ requestRates: vi.fn() }));
vi.mock('./rates-client', async importOriginal => ({ ...await importOriginal<object>(), requestRates }));

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const rows = () => [...document.querySelectorAll<HTMLFieldSetElement>('.holding')];
const field = <T extends HTMLInputElement | HTMLSelectElement = HTMLInputElement>(row: number, name: string) => rows()[row].querySelector<T>(`[data-field="${name}"]`)!;
const note = (row: number) => rows()[row].querySelector('.holding-note')!.textContent;
const cost = () => byId('cost-per-btc').textContent;
const click = (id: string) => byId<HTMLButtonElement>(id).click();
const saved = (market: Market = 'ar') => JSON.parse(localStorage.getItem(holdingsKey(market)) ?? 'null') as Holding[] | null;

function enter(input: HTMLInputElement, value: string) {
  input.value = value; input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
}
function select(row: number, type: HoldingType) {
  const input = field<HTMLSelectElement>(row, 'type');
  input.value = type; input.dispatchEvent(new Event('change', { bubbles: true }));
}
function fill(row: number, type: HoldingType, quantity: string, price: string) {
  select(row, type); enter(field(row, 'quantity'), quantity); enter(field(row, 'price'), price);
}

async function boot(market: Market = 'ar', analytics = false) {
  vi.resetModules();
  vi.stubGlobal('location', { hostname: analytics ? 'ibit.ezevillo.com' : 'localhost', pathname: market === 'ar' ? '/ar/precio-promedio/' : '/average-cost/', assign: vi.fn() });
  document.head.innerHTML = '<meta name="description" content="">';
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main');
  await vi.advanceTimersByTimeAsync(0);
}

type ListenerArguments = [type: string, listener: EventListener, options?: boolean | AddEventListenerOptions];
let listeners: Array<[EventTarget, ListenerArguments]>;
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear();
  requestRates.mockReset(); requestRates.mockImplementation(async (market: Market) => fixture()[market]);
  listeners = [];
  for (const target of [document, window]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(((...args: ListenerArguments) => { listeners.push([target, args]); add(...args); }) as typeof target.addEventListener);
  }
});
afterEach(() => {
  for (const [target, [type, listener, options]] of listeners) target.removeEventListener(type, listener, options);
  delete window.ibitBeforeSend;
  delete document.documentElement.dataset.theme; delete document.documentElement.dataset.themePreference;
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('average-cost page', () => {
  it('shows the saved theme although the page renders after theme.js runs', async () => {
    localStorage.setItem('ibit-to-btc-theme', 'dark');
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }));
    document.head.innerHTML = '<meta name="color-scheme" content=""><meta name="theme-color" content="">';
    new Function(readFileSync('public/theme.js', 'utf8'))();
    await boot();
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(byId<HTMLSelectElement>('theme-select').value).toBe('dark');
  });

  it('starts with one CEDEAR and calculates from its price alone', async () => {
    await boot();
    expect(document.documentElement.lang).toBe('es-AR');
    expect(rows()).toHaveLength(1);
    expect(field<HTMLSelectElement>(0, 'type').value).toBe('cedear');
    expect(rows()[0].textContent).toContain('Cantidad (opcional)');
    expect(cost()).toBe('—');
    enter(field(0, 'price'), '4,48');
    expect(cost()).toBe('80.000,00');
    expect(note(0)).toContain('USD 80.000,00 por BTC');
    expect(byId('cost-totals').hidden).toBe(true);
    expect(byId('cost-result-note').textContent).toContain('informe de iShares');
  });

  it('combines repeated and mixed types and requires quantities once there are several', async () => {
    await boot();
    enter(field(0, 'price'), '5,04');
    click('holding-add');
    expect(document.activeElement).toBe(field(1, 'type'));
    expect(field<HTMLSelectElement>(1, 'type').value).toBe('btc');
    // An empty row does not interrupt the result.
    expect(cost()).toBe('90.000,00');
    fill(1, 'btc', '0.01', '60000');
    expect(cost()).toBe('60.000,00');
    expect(byId('cost-omitted').textContent).toContain('1 compra');
    expect(note(0)).toContain('Falta la cantidad');
    enter(field(0, 'quantity'), '100');
    click('holding-add'); fill(2, 'btc', '0.005', '70000');
    // (504 + 600 + 350) / (0,0056 + 0,01 + 0,005)
    expect(cost()).toBe('70.582,52');
    expect(byId('cost-omitted').hidden).toBe(true);
    expect(byId('total-btc').textContent).toBe('0.02060000 BTC');
    expect(byId('total-paid').textContent).toBe('USD 1.454,00');
    vi.advanceTimersByTime(450);
    expect(byId('cost-announcement').textContent).toContain('70.582,52');
  });

  it('calculates the third number in its own field, whichever two are typed', async () => {
    await boot();
    select(0, 'btc'); enter(field(0, 'paid'), '500');
    expect(note(0)).toBe('Falta la cantidad o el precio promedio.'); expect(cost()).toBe('—');
    enter(field(0, 'quantity'), '0.008');
    expect(cost()).toBe('62.500,00');
    expect([field(0, 'price').value, field(0, 'price').placeholder]).toEqual(['', '= 62.500,00']);
    expect(field(0, 'price').getAttribute('aria-label')).toBe('Precio promedio (USD por BTC), calculado: = 62.500,00');
    expect(byId('total-paid').textContent).toBe('USD 500,00');
    enter(field(0, 'quantity'), ''); enter(field(0, 'price'), '60000');
    expect(field(0, 'quantity').placeholder).toBe('≈ 0.00833333');
    enter(field(0, 'price'), '');
    expect(field(0, 'price').placeholder).toBe('Ej. 78000'); expect(field(0, 'price').hasAttribute('aria-label')).toBe(false);
  });

  it('replaces the price when typing the total and the other way round, keeping the quantity', async () => {
    await boot();
    fill(0, 'btc', '0.01', '60000');
    expect(field(0, 'paid').placeholder).toBe('= 600,00');
    enter(field(0, 'paid'), '650');
    expect([field(0, 'quantity').value, field(0, 'price').value, cost()]).toEqual(['0.01', '', '65.000,00']);
    enter(field(0, 'price'), '61000');
    expect([field(0, 'quantity').value, field(0, 'paid').value, cost()]).toEqual(['0.01', '', '61.000,00']);
    expect(saved()).toMatchObject([{ type: 'btc', name: '', quantity: '0.01', price: '61000', paid: '' }]);
  });

  it('uses English, USD per share and no CEDEAR in the international version', async () => {
    await boot('global');
    expect(document.querySelector('h1')!.textContent).toBe('Bitcoin average cost calculator');
    expect([...field<HTMLSelectElement>(0, 'type').options].map(option => option.value)).toEqual(['btc', 'sats', 'ibit']);
    fill(0, 'ibit', '2.5', '43.68');
    expect(cost()).toBe('78,000.00');
    expect(document.querySelector('#app')!.textContent).not.toMatch(/CEDEAR|MEP|CCL|Comafi|pesos|Ingresá|Compra/);
  });

  it('keeps valid numbers when correcting the type and drops a quantity that does not fit', async () => {
    await boot();
    fill(0, 'ibit', '2,5', '43,68');
    select(0, 'btc');
    expect([field(0, 'quantity').value, field(0, 'price').value]).toEqual(['2.5', '43,68']);
    expect(field(0, 'quantity').lang).toBe('en-US');
    select(0, 'cedear');
    expect([field(0, 'quantity').value, field(0, 'price').value]).toEqual(['', '43,68']);
    expect(field(0, 'quantity').inputMode).toBe('numeric');
  });

  it('rejects invalid text in its own row and keeps the previous value', async () => {
    await boot();
    click('holding-add'); enter(field(1, 'quantity'), '0.01');
    enter(field(1, 'quantity'), '0.01x');
    expect(field(1, 'quantity').value).toBe('0.01');
    expect(rows()[1].querySelector<HTMLElement>('.input-format-feedback')!.hidden).toBe(false);
    expect(rows()[0].querySelector<HTMLElement>('.input-format-feedback')!.hidden).toBe(true);
  });

  it('keeps the text being edited when a new report arrives', async () => {
    await boot();
    fill(0, 'cedear', '100', '4,48');
    const price = field(0, 'price');
    price.focus(); price.setSelectionRange(1, 2);
    requestRates.mockResolvedValue({ ...fixture().ar, btcPerShare: '0.00028' });
    click('refresh'); await vi.advanceTimersByTimeAsync(0);
    expect(cost()).toBe('160.000,00');
    expect(document.activeElement).toBe(price);
    expect([price.value, price.selectionStart, price.selectionEnd]).toEqual(['4,48', 1, 2]);
  });

  it('still calculates Bitcoin purchases when the report cannot load', async () => {
    requestRates.mockRejectedValue(new Error('down'));
    await boot();
    expect(byId('data-warning').hidden).toBe(false);
    enter(field(0, 'price'), '4,48');
    expect(cost()).toBe('—'); expect(note(0)).toContain('Esperá');
    fill(0, 'btc', '0.01', '60000');
    expect(cost()).toBe('60.000,00');
  });

  it('warns about the report but not about quotes this page does not use', async () => {
    vi.setSystemTime('2026-10-08T17:05:00Z');
    requestRates.mockImplementation(async (market: Market) => market === 'ar'
      ? { ...fixture().ar, cedearArs: null, cedearUsdCcl: null, refreshFailures: ['holdings', 'cedearArs'] } : fixture().global);
    await boot();
    expect(byId('data-warning').textContent).toContain('informe de iShares');
    expect(byId('data-warning').textContent).not.toMatch(/ARS|MEP|CCL|Data912|Bitcoin con/);
  });

  it('counts all dollars equally and says what to do with pesos, only in Argentina', async () => {
    await boot();
    expect(document.querySelector('.holdings-panel')!.textContent).toContain('contamos todos los dólares por igual');
    await boot('global');
    expect(document.querySelector('.holdings-panel')!.textContent).not.toMatch(/pesos|equally/);
  });
});

describe('gain at today’s prices', () => {
  // Bitcoin at USD 50000 and the CEDEAR at USD 2.94, 5% above the Bitcoin it represents.
  const priced = () => {
    const { ar, global } = fixture();
    return { ar: { ...ar!, cedearUsd: { ...ar!.cedearUsd!, price: '2.94' } }, global: { ...global!, ibitUsd: { ...global!.ibitUsd!, price: '28' } } };
  };
  const gain = () => [byId('gain-label').textContent, byId('gain-value').textContent];
  beforeEach(() => { requestRates.mockImplementation(async (market: Market) => priced()[market]); });

  it('values each type at its own price and adds them up', async () => {
    await boot();
    fill(0, 'cedear', '100', '3,50');
    expect(note(0)).toBe('0.00560000 BTC a USD 62.500,00 por BTC · hoy vale USD 294,00 (−16,00\u00a0%)');
    expect(gain()).toEqual(['Pérdida', '−USD 56,00 (−16,00\u00a0%)']);
    expect(byId('gain-note').textContent).toContain('CEDEAR a USD 2,94 MEP'); expect(byId('gain-note').textContent).not.toContain('Bitcoin a');
    click('holding-add'); fill(1, 'sats', '1000000', '20000');
    // 294 + 500 against 350 + 200.
    expect(byId('value-today').textContent).toBe('USD 794,00');
    expect(gain()).toEqual(['Ganancia', '+USD 244,00 (+44,36\u00a0%)']);
    expect(byId('gain-note').textContent).toContain('Bitcoin a USD 50.000,00');
    expect(byId('gain-value').className).toBe('gain-value');
    vi.advanceTimersByTime(450);
    expect(byId('cost-announcement').textContent).toContain('Ganancia: +USD 244,00');
  });

  it('says that IBIT is estimated, in both versions and only with a purchase of it', async () => {
    const warning = 'Con la bolsa cerrada, tu broker puede mostrar otro valor.';
    await boot();
    fill(0, 'cedear', '100', '3,50'); click('holding-add'); fill(1, 'btc', '0.01', '50000');
    expect(byId('gain-note').textContent).not.toContain(warning);
    click('holding-add'); fill(2, 'ibit', '10', '30');
    expect(byId('gain-note').textContent).toMatch(/^Bitcoin a USD 50\.000,00, del .+\. IBIT se estima con ese precio de Bitcoin\. Con la bolsa cerrada, tu broker puede mostrar otro valor\. CEDEAR a USD 2,94 MEP/);
    await boot('global'); fill(0, 'ibit', '10', '30');
    expect(byId('gain-note').textContent).toContain('IBIT is estimated with that Bitcoin price. While the stock market is closed, your broker may show another value.');
  });

  it('compares the average with what buying the same costs today, not with Bitcoin', async () => {
    await boot();
    expect(byId('cost-today').hidden).toBe(true);
    fill(0, 'cedear', '1000', '2,94');
    // Bitcoin is at 50000: without the comparison, no gain would look like a loss.
    expect([cost(), gain()[1], byId('cost-today-value').textContent]).toEqual(['52.500,00', 'USD 0,00 (0,00\u00a0%)', 'Comprar lo mismo hoy: USD 52.500,00 por BTC']);
    enter(field(0, 'quantity'), ''); enter(field(0, 'price'), '3');
    expect(byId('cost-today-value').textContent).toBe('Comprar lo mismo hoy: USD 52.500,00 por BTC');
    select(0, 'btc'); enter(field(0, 'price'), '60000');
    expect(byId('gain').hidden).toBe(false); expect(byId('cost-today').hidden).toBe(true);
    await boot('global'); expect(document.getElementById('cost-today')).toBeNull();
  });

  describe('when Bitcoin moved since the last CEDEAR price', () => {
    const moved = () => byId('gain-moved').hidden ? null : byId('gain-moved').textContent;
    const at = (bitcoin: number, references: { mep?: string; ccl?: string }) => requestRates.mockImplementation(async (market: Market) => {
      const { ar, global } = priced();
      const quote = (bitcoinUsd?: string) => ({ ...ar.cedearUsd, ...bitcoinUsd && { bitcoinUsd } });
      return market === 'ar' ? { ...ar, cedearUsd: quote(references.mep), cedearUsdCcl: quote(references.ccl) } : { ...global, ibitUsd: { ...global.ibitUsd, price: String(bitcoin * 0.00056) } };
    });

    it('estimates what the purchases would be worth, next to their last price', async () => {
      at(45000, { mep: '50000' }); await boot();
      fill(0, 'cedear', '1000', '2,94');
      expect(gain()[1]).toBe('USD 0,00 (0,00\u00a0%)');
      expect(moved()).toBe('Bitcoin bajó 10,00\u00a0% desde el último precio del CEDEAR. Si el CEDEAR lo sigue, tus compras valdrían unos USD 2.646,00 (−10,00\u00a0%).');
      vi.advanceTimersByTime(450); expect(byId('cost-announcement').textContent).toContain('Bitcoin bajó 10,00');
      // Bitcoin is already valued at its current price: 2646 + 450 against 2940 + 500.
      click('holding-add'); fill(1, 'btc', '0.01', '50000');
      expect(moved()).toContain('unos USD 3.096,00 (−10,00\u00a0%)');
      enter(field(1, 'quantity'), ''); enter(field(1, 'price'), ''); enter(field(0, 'quantity'), '');
      expect(moved()).toContain('Si el CEDEAR lo sigue, el cambio sería de −10,00\u00a0%.');
    });

    it('says when it rose and uses the price of each dollar', async () => {
      at(55000, { mep: '54900', ccl: '50000' }); await boot();
      fill(0, 'cedear', '1000', '2,94'); expect(moved()).toBeNull();
      const currency = field<HTMLSelectElement>(0, 'currency');
      currency.value = 'usd_ccl'; currency.dispatchEvent(new Event('change', { bubbles: true }));
      expect(moved()).toBe('Bitcoin subió 10,00\u00a0% desde el último precio del CEDEAR. Si el CEDEAR lo sigue, tus compras valdrían unos USD 3.234,00 (+10,00\u00a0%).');
    });

    it('says nothing with a small move, an unknown one or no CEDEAR in the total', async () => {
      at(50400, { mep: '50000' }); await boot(); fill(0, 'cedear', '1000', '2,94'); expect(moved()).toBeNull();
      at(45000, {}); await boot(); expect(gain()[1]).not.toBe(''); expect(moved()).toBeNull();
      at(45000, { mep: '50000' }); await boot(); expect(moved()).not.toBeNull();
      enter(field(0, 'quantity'), ''); enter(field(0, 'price'), ''); click('holding-add'); fill(1, 'btc', '0.01', '50000');
      expect(byId('gain').hidden).toBe(false); expect(moved()).toBeNull();
    });
  });

  it('values a CEDEAR in the dollar it was bought with, so the gap between MEP and CCL is not a gain', async () => {
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsdCcl: { ...priced().ar.cedearUsdCcl!, price: '2.80' } } : priced().global);
    await boot();
    const currency = (value: string) => { const input = field<HTMLSelectElement>(0, 'currency'); input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); };
    const options = () => [...field<HTMLSelectElement>(0, 'currency').options].map(option => option.textContent);
    expect(options()).toEqual(['Dólares MEP', 'Dólares CCL', 'Pesos']);
    fill(0, 'cedear', '100', '2,80');
    expect(gain()).toEqual(['Ganancia', '+USD 14,00 (+5,00\u00a0%)']);
    currency('usd_ccl');
    expect(gain()).toEqual(['Ganancia', 'USD 0,00 (0,00\u00a0%)']);
    expect(byId('gain-note').textContent).toContain('CEDEAR a USD 2,80 CCL'); expect(byId('gain-note').textContent).not.toContain('MEP');
    expect(saved()![0].ccl).toBe(true); expect(loadHoldings('ar')[0].ccl).toBe(true);
    expect(holdingsCsv(loadHoldings('ar'), 'ar', fixture().ar!)).toContain('"CEDEAR (CCL)"');
    await boot();
    expect(field<HTMLSelectElement>(0, 'currency').value).toBe('usd_ccl');
    // The other types have a single dollar.
    select(0, 'ibit');
    expect(options()).toEqual(['Dólares', 'Pesos']); expect(saved()![0]).not.toHaveProperty('ccl');
  });

  it('warns about the CCL price only while a purchase needs it', async () => {
    vi.setSystemTime('2026-10-08T17:05:00Z');
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsdCcl: null } : priced().global);
    await boot();
    fill(0, 'cedear', '100', '2,80');
    expect(byId('data-warning').hidden).toBe(true); expect(byId('gain').hidden).toBe(false);
    const currency = field<HTMLSelectElement>(0, 'currency');
    currency.value = 'usd_ccl'; currency.dispatchEvent(new Event('change', { bubbles: true }));
    expect(byId('data-warning').textContent).toContain('No hay cotización del CEDEAR en USD CCL'); expect(byId('gain').hidden).toBe(true);
    click('holdings-clear');
    expect(byId('data-warning').hidden).toBe(true);
  });

  it('can gain with a CEDEAR although Bitcoin is below the average price', async () => {
    await boot();
    fill(0, 'cedear', '100', '2,90');
    expect(cost()).toBe('51.785,71');
    expect(gain()).toEqual(['Ganancia', '+USD 4,00 (+1,38\u00a0%)']);
  });

  it('shows only the percentage when the price is all there is', async () => {
    await boot('global');
    enter(field(0, 'price'), '35');
    expect(note(0)).toBe('USD 62,500.00 per BTC · −20.00% at today’s price');
    expect(gain()).toEqual(['Loss', '−20.00%']); expect(byId('value-row').hidden).toBe(true);
    enter(field(0, 'price'), '28'); expect(gain()).toEqual(['Gain', '0.00%']);
  });

  it('hides the total instead of showing a false loss when a price is missing', async () => {
    requestRates.mockImplementation(async (market: Market) => {
      if (market === 'global') throw new Error('down');
      return priced().ar;
    });
    await boot();
    fill(0, 'cedear', '100', '3,50');
    expect(byId('gain').hidden).toBe(false);
    click('holding-add'); fill(1, 'btc', '0.01', '60000');
    expect(byId('gain').hidden).toBe(true); expect(cost()).toBe('60.897,44');
    expect(note(0)).toContain('hoy vale'); expect(note(1)).toBe('0.01000000 BTC a USD 60.000,00 por BTC');
    expect(byId('data-warning').textContent).toContain('No pudimos obtener el precio de Bitcoin');
  });

  it('keeps the last Bitcoin price if only its refresh fails', async () => {
    await boot();
    fill(0, 'btc', '0.01', '40000');
    requestRates.mockImplementation(async (market: Market) => {
      if (market === 'global') throw new Error('down');
      return priced().ar;
    });
    click('refresh'); await vi.advanceTimersByTimeAsync(0);
    expect(gain()).toEqual(['Ganancia', '+USD 100,00 (+25,00\u00a0%)']);
  });

  it('does not wait for the Bitcoin price to show the average', async () => {
    requestRates.mockImplementation((market: Market) => market === 'global' ? new Promise(() => {}) : Promise.resolve(priced().ar));
    await boot();
    fill(0, 'cedear', '100', '3,50');
    expect(cost()).toBe('62.500,00'); expect(byId('gain').hidden).toBe(false);
  });

  it('warns when a price is missing or could not be refreshed', async () => {
    vi.setSystemTime('2026-10-08T17:05:00Z');
    requestRates.mockImplementation(async (market: Market) => market === 'ar' ? { ...priced().ar, cedearUsd: null }
      : { ...priced().global, refreshFailures: ['ibitUsd'] });
    await boot();
    expect(byId('data-warning').textContent).toContain('No hay cotización del CEDEAR en USD MEP');
    expect(byId('data-warning').textContent).toContain('Usamos USD 50.000,00');
    requestRates.mockImplementation(async (market: Market) => priced()[market]);
    click('refresh'); await vi.advanceTimersByTimeAsync(0);
    expect(byId('data-warning').hidden).toBe(true);
  });
});

describe('saved purchases', () => {
  it('restores them on the next visit, separately for each version', async () => {
    await boot();
    fill(0, 'cedear', '100', '5,04');
    enter(field(0, 'name'), '<b>Broker</b>');
    click('holding-add'); fill(1, 'btc', '0.01', '60000');
    expect(saved()).toMatchObject([
      { type: 'cedear', name: '<b>Broker</b>', quantity: '100', price: '5,04', paid: '' }, { type: 'btc', name: '', quantity: '0.01', price: '60000', paid: '' },
    ]);
    const result = cost();
    await boot();
    expect(rows()).toHaveLength(2);
    expect(field(0, 'name').value).toBe('<b>Broker</b>');
    expect(document.querySelector('.holding b')).toBeNull();
    expect(cost()).toBe(result);
    await boot('global');
    expect(rows()).toHaveLength(1); expect(field(0, 'price').value).toBe('');
  });

  it('removes a purchase, restores it in place with Undo and drops Undo after another edit', async () => {
    await boot();
    fill(0, 'btc', '1', '10'); click('holding-add'); fill(1, 'btc', '2', '20'); click('holding-add'); fill(2, 'btc', '3', '30');
    const remove = () => rows()[1].querySelector<HTMLButtonElement>('.holding-remove')!.click();
    remove();
    expect(saved()!.map(({ price }) => price)).toEqual(['10', '30']);
    expect(document.activeElement).toBe(byId('holdings-undo'));
    click('holdings-undo');
    expect(rows().map((_, index) => field(index, 'price').value)).toEqual(['10', '20', '30']);
    expect(saved()).toHaveLength(3);
    remove(); enter(field(0, 'price'), '11');
    expect(byId('holdings-undo').hidden).toBe(true);
  });

  it('deletes everything from the browser and can undo it', async () => {
    await boot();
    fill(0, 'btc', '1', '10'); click('holding-add'); fill(1, 'cedear', '2', '20');
    const before = saved();
    click('holdings-clear');
    expect(localStorage.getItem(holdingsKey('ar'))).toBeNull();
    expect(rows()).toHaveLength(1); expect(cost()).toBe('—');
    expect(rows()[0].querySelector<HTMLButtonElement>('.holding-remove')!.hidden).toBe(true);
    click('holdings-undo');
    expect(saved()).toEqual(before); expect(rows()).toHaveLength(2);
  });

  it('says so when the browser blocks storage and keeps calculating', async () => {
    await boot();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('blocked'); });
    fill(0, 'btc', '1', '60000');
    expect(cost()).toBe('60.000,00');
    expect(byId('holdings-saved').textContent).toContain('no permite guardarlas');
  });

  it('shows the list saved by another tab', async () => {
    await boot();
    localStorage.setItem(holdingsKey('ar'), JSON.stringify([{ type: 'btc', name: 'Otra', quantity: '1', price: '50000' }]));
    window.dispatchEvent(new StorageEvent('storage', { key: holdingsKey('ar') }));
    expect(field(0, 'name').value).toBe('Otra'); expect(cost()).toBe('50.000,00');
  });

  it.each(['{', 'null', '{"a":1}', '[1,null,{"type":"doge","name":"","quantity":"1","price":"1"}]'])('ignores damaged data: %s', raw => {
    localStorage.setItem(holdingsKey('ar'), raw);
    expect(loadHoldings('ar')).toEqual([]);
  });

  it('discards rows with invalid numbers or types from the other version and limits the list', () => {
    const good = { type: 'btc', name: '', quantity: '0.5', price: '1', paid: '' };
    localStorage.setItem(holdingsKey('global'), JSON.stringify([good, { ...good, type: 'cedear' }, { ...good, price: '1,5' }, { ...good, quantity: '-1' }, { ...good, paid: 'x' }]));
    expect(loadHoldings('global')).toEqual([good]);
    localStorage.setItem(holdingsKey('ar'), JSON.stringify(Array(MAX_HOLDINGS + 5).fill(good)));
    expect(loadHoldings('ar')).toHaveLength(MAX_HOLDINGS);
  });

  it('restores lists saved before the total existed and never keeps the three numbers', () => {
    const old = { type: 'btc', name: '', quantity: '0.5', price: '1' };
    localStorage.setItem(holdingsKey('ar'), JSON.stringify([old, { ...old, paid: '7' }]));
    expect(loadHoldings('ar')).toEqual([{ ...old, paid: '' }, { ...old, paid: '' }]);
  });

  it('remembers when each purchase was last typed, not when the page was opened or a name changed', async () => {
    vi.setSystemTime('2026-10-08T17:00:00Z');
    await boot();
    fill(0, 'cedear', '100', '5,04'); click('holding-add'); fill(1, 'btc', '0.01', '60000');
    vi.setSystemTime('2026-11-02T12:00:00Z');
    await boot();
    enter(field(0, 'name'), 'Broker');
    enter(field(1, 'quantity'), '0.02');
    expect(saved()!.map(({ editedAt }) => editedAt)).toEqual(['2026-10-08T17:00:00.000Z', '2026-11-02T12:00:00.000Z']);
    // Lists saved without it, or with a damaged one, are still valid.
    const row = { type: 'btc', name: '', quantity: '0.5', price: '1', paid: '' };
    localStorage.setItem(holdingsKey('ar'), JSON.stringify([row, { ...row, editedAt: 'x' }, { ...row, editedAt: 5 }]));
    expect(loadHoldings('ar')).toEqual([row, row, row]);
  });

  it('ignores a CCL mark where it does not apply', () => {
    const row = { type: 'cedear', name: '', quantity: '10', price: '1', paid: '' };
    localStorage.setItem(holdingsKey('ar'), JSON.stringify([{ ...row, ccl: true }, { ...row, ccl: 'x' }, { ...row, type: 'btc', ccl: true }, { ...row, ccl: true, pesos: { dollar: '1600', bitcoin: '' } }]));
    expect(loadHoldings('ar').map(({ ccl }) => ccl)).toEqual([true, undefined, undefined, undefined]);
  });

  it('converts a purchase in pesos with either rate and keeps results in dollars', async () => {
    await boot();
    const currency = (row: number, value: string) => { const input = field<HTMLSelectElement>(row, 'currency'); input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); };
    const rateBox = () => rows()[0].querySelector<HTMLElement>('.holding-rate')!;
    select(0, 'btc');
    expect(rateBox().hidden).toBe(true);
    currency(0, 'ars'); enter(field(0, 'quantity'), '0.0005'); enter(field(0, 'paid'), '50000');
    expect(rateBox().hidden).toBe(false);
    expect([cost(), note(0)]).toEqual(['—', 'Falta el dólar o el precio de Bitcoin de ese momento.']);
    enter(field(0, 'dollar'), '1600');
    expect([cost(), field(0, 'bitcoin').placeholder, byId('total-paid').textContent]).toEqual(['62.500,00', '= 62.500,00', 'USD 31,25']);
    expect(note(0)).toContain('Pagaste USD 31,25');
    // The last rate typed replaces the other one.
    enter(field(0, 'bitcoin'), '50000');
    expect([cost(), field(0, 'dollar').value, field(0, 'dollar').placeholder]).toEqual(['50.000,00', '', '= 2.000,00']);
    const pesos = { dollar: '', bitcoin: '50000' };
    expect(saved()).toMatchObject([{ type: 'btc', name: '', quantity: '0.0005', price: '', paid: '50000', pesos }]);
    expect(loadHoldings('ar')[0].pesos).toEqual(pesos);
    select(0, 'cedear'); enter(field(0, 'quantity'), '100');
    expect(field(0, 'bitcoin').parentElement!.hidden).toBe(true);
    expect(note(0)).toBe('Falta el dólar de ese momento.');
    enter(field(0, 'paid'), ''); enter(field(0, 'price'), '6400'); enter(field(0, 'dollar'), '1600');
    expect(note(0)).toContain('Pagaste USD 400,00 (USD 4,00 por CEDEAR)');
    // 640,000 pesos / 0.0056 BTC; the dollars are the result itself.
    expect(byId('cost-currencies').textContent).toContain('Compras en pesos≈ $114.285.714,29');
    expect(byId('cost-currencies').textContent).not.toContain('USD');
    click('holding-add'); fill(1, 'btc', '0.01', '60000');
    expect(byId('cost-currencies').hidden).toBe(false);
    expect([...byId('cost-currencies-list').children].map(row => row.textContent)).toEqual(['Compras en pesos≈ $114.285.714,29≈ USD 71.428,57', 'Compras en dólaresUSD 60.000,00']);
    const csv = holdingsCsv(loadHoldings('ar'), 'ar', fixture().ar!).trim().split('\r\n').map(line => line.replaceAll('"', '').split(';'));
    expect(csv.slice(3).map(line => line.slice(0, 5))).toEqual([['Total pagado en pesos', '', '', '', '400,00'], ['Total pagado en dólares', '', '', '', '600,00'], ['Total', '', '', '', '1000,00']]);
    expect(new Set(csv.map(line => line.length)).size).toBe(1);
    expect(csv[3].slice(-4)).toEqual(['', '640000,00', '114285714,29', '']);
    rows()[1].querySelector<HTMLButtonElement>('.holding-remove')!.click();
    currency(0, 'usd');
    expect(rateBox().hidden).toBe(true); expect(saved()![0]).not.toHaveProperty('pesos');
  });

  it('offers pesos only in Argentina and discards rows whose rate is damaged', async () => {
    const row = { type: 'btc', name: '', quantity: '0.5', price: '1', paid: '' };
    const good = { ...row, pesos: { dollar: '1600', bitcoin: '' } };
    const stored = JSON.stringify([good, { ...row, pesos: { dollar: 'x', bitcoin: '' } }, { ...row, pesos: 1 }, { ...row, pesos: null }]);
    localStorage.setItem(holdingsKey('ar'), stored); localStorage.setItem(holdingsKey('global'), stored);
    expect(loadHoldings('ar')).toEqual([good]);
    expect(loadHoldings('global')).toEqual([]);
    await boot('global');
    expect(document.querySelector('[data-field="currency"], .holding-rate')).toBeNull();
    expect(document.body.textContent).not.toMatch(/pesos/i);
  });

  it('exports pesos in their own columns, only when there are any', () => {
    const inPesos: Holding = { type: 'btc', name: '', quantity: '0.0005', price: '', paid: '50000', pesos: { dollar: '1600', bitcoin: '' } };
    const inDollars: Holding = { type: 'btc', name: '', quantity: '0.01', price: '60000', paid: '' };
    const lines = holdingsCsv([inPesos, inDollars], 'ar', null).trim().split('\r\n').map(line => line.replaceAll('"', '').split(';'));
    expect(new Set(lines.map(line => line.length)).size).toBe(1);
    expect(lines[0].slice(-4)).toEqual(['Precio promedio en pesos', 'Total pagado en pesos', 'Precio por BTC en pesos', 'Dólar de la compra']);
    expect([lines[1].slice(2, 5), lines[1].slice(-4)]).toEqual([['0,0005', '62500,00', '31,25'], ['100000000,00', '50000', '100000000,00', '1600']]);
    expect(lines[2].slice(-4)).toEqual(['', '', '', '']);
    expect(holdingsCsv([inDollars], 'ar', null)).not.toContain('pesos');
  });

  it('exports the calculated number and one decimal separator for every column', () => {
    const row = (type: HoldingType, quantity: string, price: string, paid: string): Holding => ({ type, name: '', quantity, price, paid });
    const cells = (holding: Holding, market: Market) => holdingsCsv([holding], market, null).split('\r\n')[1].replaceAll('"', '').split(market === 'ar' ? ';' : ',').slice(2, 5);
    expect(cells(row('btc', '0.015', '', '930'), 'ar')).toEqual(['0,015', '62000,00', '930']);
    expect(cells(row('btc', '', '60000', '500'), 'ar')).toEqual(['0,00833333', '60000', '500']);
    expect(cells(row('sats', '500000', '71000', ''), 'ar')).toEqual(['500000', '71000', '355,00']);
    expect(cells(row('cedear', '', '3,40', '500'), 'ar')).toEqual(['147,06', '3,40', '500']);
    expect(cells(row('btc', '0.015', '', '930'), 'global')).toEqual(['0.015', '62000.00', '930']);
    expect(cells(row('ibit', '', '43.68', '100'), 'global')).toEqual(['2.289377', '43.68', '100']);
    // Nothing is made up for incomplete purchases or values that would round to zero.
    expect(cells(row('btc', '0.5', '', ''), 'ar')).toEqual(['0,5', '', '']);
    expect(cells(row('btc', '0.00000001', '1', ''), 'ar')).toEqual(['0,00000001', '1', '']);
  });

  it('ends the export with the same average the page shows', async () => {
    await boot();
    fill(0, 'cedear', '100', '5,04'); click('holding-add'); fill(1, 'btc', '0.01', '60000');
    const price = (usd: string) => ({ usd: new Decimal(usd), at: '2026-10-08T17:00:00Z' });
    const prices = { bitcoin: price('60000'), cedear: price('2.94'), cedearCcl: null };
    const lines = (list: Holding[], rates: Parameters<typeof holdingsCsv>[2] = fixture().ar!) => holdingsCsv(list, 'ar', rates, prices).trimEnd().split('\r\n').map(line => line.replaceAll('"', '').split(';'));
    expect(lines(saved()!)).toEqual([
      ['Nombre', 'Tipo', 'Cantidad', 'Precio promedio USD', 'Total pagado USD', 'Bitcoin (BTC)', 'Precio por BTC USD', 'Valor hoy USD', 'Ganancia USD', 'Ganancia %'],
      ['', 'CEDEAR', '100', '5,04', '504,00', '0,0056', '90000,00', '294,00', '-210,00', '-41,67'],
      ['', 'BTC', '0,01', '60000', '600,00', '0,01', '60000,00', '600,00', '0,00', '0,00'],
      ['Total', '', '', '', '1104,00', '0,0156', '70769,23', '894,00', '-210,00', '-19,02'],
    ]);
    expect(cost()).toBe('70.769,23');
    // Without the report the CEDEAR cannot be added, and the total says so.
    expect(lines(saved()!, null).at(-1)).toEqual(['Total (sin sumar: 1)', '', '', '', '600,00', '0,01', '60000,00', '600,00', '0,00', '0,00']);
    // A price alone has an average but no amounts; an unfinished purchase has neither.
    const only = { type: 'btc' as const, name: '', quantity: '', price: '60000', paid: '' };
    expect(lines([only]).at(-1)).toEqual(['Total', '', '', '', '', '', '60000,00', '', '', '0,00']);
    expect(lines([{ ...only, price: '', quantity: '1' }])).toHaveLength(2);
  });

  it('downloads the list with the loaded report', async () => {
    await boot();
    fill(0, 'cedear', '100', '5,04');
    let file: Blob | undefined; let download = '';
    vi.stubGlobal('URL', { createObjectURL: (blob: Blob) => { file = blob; return 'blob:x'; }, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { download = this.download; });
    vi.setSystemTime(new Date(2026, 9, 8, 23, 30));
    click('holdings-export');
    vi.useRealTimers();
    const text = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(file!); });
    expect(text).toContain('"Total";"";"";"";"504,00";"0,0056";"90000,00";"5000,00";"4496,00";"892,06"');
    expect(download).toBe('compras-bitcoin-2026-10-08.csv');
  });

  it('escapes names and uses the column delimiter each spreadsheet expects', () => {
    const list: Holding[] = [{ type: 'cedear', name: 'Mi "broker"; viejo', quantity: '100', price: '5,04', paid: '' }];
    expect(holdingsCsv(list, 'ar', null).split('\r\n')[1]).toBe('"Mi ""broker""; viejo";"CEDEAR";"100";"5,04";"504,00";"";"";"";"";""');
    expect(holdingsCsv([{ ...list[0], type: 'ibit', price: '', paid: '4368.50' }], 'global', null)).toContain('"IBIT","100","43.69","4368.50"');
  });
});

describe('importing the downloaded CSV', () => {
  const purchase = (quantity: string, price: string, more: Partial<Holding> = {}): Holding => ({ type: 'cedear', name: '', quantity, price, paid: '', ...more });
  const message = () => byId('holdings-undo-text').textContent;
  const numbers = () => saved()?.map(({ quantity, price }) => [quantity, price]);
  async function choose(content: string, name = 'compras-bitcoin-2026-12-29.csv') {
    const input = byId<HTMLInputElement>('holdings-file');
    const file = { name, size: content.length, lastModified: Date.now(), arrayBuffer: async () => new TextEncoder().encode(content).buffer };
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change'));
    await vi.advanceTimersByTimeAsync(0);
  }
  const csv = (list: Holding[], market: Market = 'ar') => holdingsCsv(list, market, null);

  it('fills an empty list and can be undone', async () => {
    await boot();
    const open = vi.spyOn(byId('holdings-file'), 'click').mockImplementation(() => {});
    click('holdings-import'); expect(open).toHaveBeenCalledOnce();
    await choose(csv([purchase('100', '2,8'), purchase('50', '3', { name: 'Otro' })]));
    expect(rows()).toHaveLength(2); expect(field(1, 'name').value).toBe('Otro');
    expect(message()).toBe('Se agregaron 2 compras del archivo.');
    expect(cost()).not.toBe('—');
    expect(numbers()).toEqual([['100', '2,8'], ['50', '3']]);
    click('holdings-undo');
    expect(rows()).toHaveLength(1); expect(saved()).toBeNull();
  });

  it('adds only what is missing, counting purchases that are really repeated', async () => {
    localStorage.setItem(holdingsKey('ar'), JSON.stringify([purchase('100', '2,8'), purchase('7', '4')]));
    await boot();
    const file = csv([purchase('100', '2,8'), purchase('100', '2,8'), purchase('50', '3')]);
    await choose(file);
    expect(numbers()).toEqual([['100', '2,8'], ['7', '4'], ['100', '2,8'], ['50', '3']]);
    expect(message()).toBe('Se agregaron 2 compras del archivo. Ya estaban en tu lista: 1.');
    await choose(file);
    expect(rows()).toHaveLength(4); expect(message()).toBe('Ya estaban en tu lista: 3.');
    expect(byId('holdings-undo').hidden).toBe(true);
  });

  it('says what it could not add', async () => {
    await boot();
    await choose('hola'); expect(message()).toContain('No es un CSV descargado de esta página.');
    await choose(csv([])); expect(message()).toBe('El archivo no tiene compras.');
    expect(saved()).toBeNull();
    await choose(csv(Array.from({ length: MAX_HOLDINGS + 2 }, (_, index) => purchase(String(index + 1), '3'))) + ';CEDEAR;1;1.000,50;\r\n');
    expect(rows()).toHaveLength(MAX_HOLDINGS);
    expect(message()).toBe(`Se agregaron 50 compras del archivo. No entraron: 2, porque el máximo es 50. No se pudieron leer: 1. Revisá sus números en el archivo.`);
  });

  it('works internationally', async () => {
    await boot('global');
    await choose(csv([purchase('1.5', '43.68', { type: 'ibit' })], 'global'));
    expect(message()).toBe('1 purchase added from the file.');
    expect(field(0, 'quantity').value).toBe('1.5');
  });
});

it('opens the same page in the other version', async () => {
  await boot();
  const version = byId<HTMLSelectElement>('version-select');
  version.value = 'global'; version.dispatchEvent(new Event('change', { bubbles: true }));
  expect(location.assign).toHaveBeenCalledWith('/average-cost/');
  expect(version.value).toBe('ar');
  expect([...document.querySelectorAll('.site-nav a')].map(link => [link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([['/ar/', null], ['/ar/precio-promedio/', 'page'], ['/ar/precio-objetivo/', null]]);
});

it('measures a user calculation once, without amounts, names or restored lists', async () => {
  const track = vi.fn(); vi.stubGlobal('umami', { track });
  localStorage.setItem(holdingsKey('ar'), JSON.stringify([{ type: 'btc', name: 'Privado', quantity: '0.0123', price: '61234' }]));
  await boot('ar', true);
  byId('ibit-analytics').dispatchEvent(new Event('load'));
  click('refresh'); await vi.advanceTimersByTimeAsync(0);
  expect(track).not.toHaveBeenCalled();
  enter(field(0, 'price'), '61235');
  click('holding-add'); fill(1, 'cedear', '100', '5'); enter(field(1, 'price'), '6');
  expect(track.mock.calls).toEqual([
    ['average_cost_used', { project: 'ibit-to-btc', market: 'ar' }],
    ['average_cost_combined', { project: 'ibit-to-btc', market: 'ar' }],
  ]);
});
