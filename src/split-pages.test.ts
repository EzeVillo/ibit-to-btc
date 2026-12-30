// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Holding } from './average-cost';
import { holdingsCsv } from './holdings-csv';
import { holdingsKey } from './holdings-storage';
import type { Market } from './market';
import type { SplitEvent } from './split-events';
import { fixture } from '../shared/test-fixtures';

const { requestRates, events } = vi.hoisted(() => ({ requestRates: vi.fn(), events: [] as SplitEvent[] }));
vi.mock('./rates-client', async importOriginal => ({ ...await importOriginal<object>(), requestRates }));
vi.mock('./split-events', () => ({ FIRST_CEDEAR_RATIO: '10:1', SPLITS: events }));

const priceBefore: SplitEvent['priceBefore'] = { cedear: ['2.23', '7.13'], ibit: ['22.3', '71.3'] };
const ratioChange: SplitEvent = { date: '2027-03-15', ibit: '1:1', cedearRatio: '20:1', priceBefore };
const shareSplit: SplitEvent = { date: '2027-03-15', ibit: '2:1', cedearRatio: '10:1', priceBefore };
const second: SplitEvent = { date: '2028-09-10', ibit: '1:1', cedearRatio: '40:1', priceBefore: { cedear: ['1.20', '3.50'], ibit: ['22.3', '71.3'] } };
const BEFORE = '2027-01-10T15:00:00Z', AFTER = '2027-06-01T15:00:00Z', AFTER_SECOND = '2028-12-01T15:00:00Z';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const rows = () => [...document.querySelectorAll<HTMLElement>('.holding')];
const field = <T extends HTMLElement = HTMLInputElement>(row: number, name: string) => rows()[row].querySelector<T>(`[data-field="${name}"]`)!;
const box = (row = 0) => rows()[row].querySelector<HTMLElement>('.holding-split')!;
const choices = (row = 0) => [...box(row).querySelectorAll<HTMLElement>('.split-choice')].map(choice => choice.firstElementChild!.textContent);
const choose = (choice: string, row = 0) => box(row).querySelector<HTMLButtonElement>(`[data-choice="${choice}"]`)!.click();
/** The three numbers as the page shows them, typed or calculated. */
const numbers = (row = 0) => ['quantity', 'price', 'paid'].map(name => field(row, name).value || field(row, name).placeholder);
const gain = () => byId('gain').hidden ? null : byId('gain-value').textContent;
const saved = (market: Market = 'ar'): Holding[] => JSON.parse(localStorage.getItem(holdingsKey(market)) ?? '[]') as Holding[];
const save = (market: Market, ...list: Array<Partial<Holding>>) => localStorage.setItem(holdingsKey(market), JSON.stringify(list.map(item => ({ name: '', quantity: '', price: '', paid: '', ...item }))));
const select = (input: HTMLSelectElement, value: string) => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); };
function enter(input: HTMLInputElement, value: string) {
  input.value = value; input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
}
function type(numbers: Partial<Record<'quantity' | 'price' | 'paid', string>>, row = 0) {
  for (const [name, value] of Object.entries(numbers)) enter(field(row, name), value);
}
/** The CEDEAR at USD 1.50 and Bitcoin at USD 50000, in the units after one split. */
function rates(market: Market) {
  const { ar, global } = fixture();
  const quote = { price: '1.5', fetchedAt: new Date().toISOString() };
  return market === 'ar' ? { ...ar!, cedearRatio: '20:1', cedearsPerShare: '20', cedearUsd: quote, cedearUsdCcl: quote } : { ...global!, ibitUsd: { ...global!.ibitUsd!, price: '28' } };
}
async function boot(market: Market = 'ar', page: 'average' | 'target' = 'average') {
  vi.resetModules();
  const paths = { average: { ar: '/ar/precio-promedio/', global: '/average-cost/' }, target: { ar: '/ar/precio-objetivo/', global: '/price-target/' } };
  vi.stubGlobal('location', { hostname: 'localhost', pathname: paths[page][market], assign: vi.fn() });
  document.head.innerHTML = '<meta name="description" content="">';
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main');
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  localStorage.clear(); events.splice(0, events.length, ratioChange);
  vi.useFakeTimers(); vi.setSystemTime(AFTER);
  requestRates.mockReset(); requestRates.mockImplementation(async (market: Market) => rates(market));
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('a purchase typed after a split', () => {
  it('shows nothing new without splits, or before their day', async () => {
    events.length = 0;
    await boot(); type({ quantity: '200', price: '3' });
    expect(box().hidden).toBe(true); expect(gain()).not.toBeNull();
    events.push(ratioChange); vi.setSystemTime(BEFORE);
    await boot(); type({ quantity: '200', price: '3' });
    expect(box().hidden).toBe(true); expect(gain()).not.toBeNull();
  });

  it('does not ask who has a price that did not exist before', async () => {
    await boot(); type({ quantity: '200', price: '1,50' });
    expect(choices()).toEqual([]); expect(gain()).toBe('USD 0,00 (0,00\u00a0%)');
    expect(box().textContent).toBe('¿Tus datos son de antes de un split?');
  });

  it('asks how much was paid when the price may be old, and shows no gain until then', async () => {
    await boot(); type({ quantity: '200', price: '3' });
    expect(box().textContent).toContain('El 15 de mar de 2027 cada CEDEAR pasó a ser 2.');
    expect(choices()).toEqual(['Tengo 200 CEDEAR y pagué USD 600,00 en total', 'Tengo 200 CEDEAR y pagué USD 300,00 en total', 'Tengo 400 CEDEAR y pagué USD 600,00 en total']);
    expect([gain(), byId('cost-per-btc').textContent, byId('cost-result-note').textContent]).toEqual([null, '—', '']);
    expect(rows()[0].querySelector('.holding-note')!.textContent).toBe('Elegí tu caso para sumar esta compra.');
    expect(byId('cost-omitted').textContent).toContain('1 compra todavía no está sumada');
    vi.advanceTimersByTime(450); expect(byId('cost-announcement').textContent).toContain('todavía no está sumada');
  });

  it.each([
    ['current', ['200', '3', '= 600,00'], '−USD 300,00 (−50,00\u00a0%)'],
    ['price', ['200', '1,5', '= 300,00'], 'USD 0,00 (0,00\u00a0%)'],
    ['all', ['400', '1,5', '= 600,00'], 'USD 0,00 (0,00\u00a0%)'],
  ])('applies the answer "%s", remembers it and can undo it', async (choice, expected, result) => {
    await boot(); type({ quantity: '200', price: '3' });
    choose(choice);
    expect(numbers()).toEqual(expected); expect(gain()).toBe(result); expect(choices()).toEqual([]);
    expect(box().textContent).toBe('Revisada por el split. Cambiar');
    expect(document.activeElement).toBe(box().querySelector('button'));
    await boot();
    expect(numbers()).toEqual(expected); expect(choices()).toEqual([]);
    type({ quantity: '200', price: '3' }); choose(choice);
    byId('holdings-undo').click();
    expect(numbers()).toEqual(['200', '3', '= 600,00']); expect(choices()).toHaveLength(3);
  });

  it('can be answered again later from what was typed, without adjusting twice', async () => {
    await boot(); type({ quantity: '200', price: '3' });
    const typed = choices();
    choose('all'); await boot();
    for (const [choice, expected] of [['price', ['200', '1,5', '= 300,00']], ['all', ['400', '1,5', '= 600,00']], ['current', ['200', '3', '= 600,00']]] as const) {
      box().querySelector<HTMLButtonElement>('[data-open]')!.click();
      expect(choices()).toEqual(typed);
      choose(choice); expect(numbers()).toEqual(expected);
    }
    expect(saved()[0]).not.toHaveProperty('beforeSplit');
  });

  it('asks again if the numbers change, but not for a name', async () => {
    await boot(); type({ quantity: '200', price: '3' }); choose('current');
    enter(field(0, 'name'), 'Broker'); expect(choices()).toEqual([]);
    select(field<HTMLSelectElement>(0, 'currency'), 'usd_ccl'); expect(choices()).toEqual([]);
    type({ quantity: '250' }); expect(choices()).toHaveLength(3);
  });

  it('also works with the total, with the price alone and in pesos', async () => {
    await boot(); type({ quantity: '200', paid: '600' });
    expect(choices()[1]).toBe('Tengo 200 CEDEAR y pagué USD 300,00 en total');
    choose('price'); expect(numbers()).toEqual(['200', '= 1,50', '300']);
    byId('holdings-clear').click(); type({ price: '3' });
    expect(choices()).toEqual(['Pagué USD 3,00 por CEDEAR', 'Pagué USD 1,50 por CEDEAR']);
    choose('price'); expect(field(0, 'price').value).toBe('1,5');
    byId('holdings-clear').click(); select(field<HTMLSelectElement>(0, 'currency'), 'ars'); type({ quantity: '200', price: '4500' });
    expect(choices()).toEqual([]); // Without the exchange rate, its price in dollars is not known yet.
    enter(field(0, 'dollar'), '1500');
    expect(choices()[1]).toBe('Tengo 200 CEDEAR y pagué $450.000,00 en total');
    choose('price'); expect(numbers()).toEqual(['200', '2250', '= 450.000,00']); expect(field(0, 'dollar').value).toBe('1500');
  });

  it('lets the person open the options although the page has no doubt', async () => {
    await boot(); type({ quantity: '100', price: '2' });
    expect(gain()).not.toBeNull();
    box().querySelector<HTMLButtonElement>('[data-open]')!.click();
    expect(choices()).toHaveLength(3); expect(document.activeElement).toBe(box().querySelector('.split-choice'));
    expect(gain()).not.toBeNull();
    choose('all'); expect(numbers()).toEqual(['200', '1', '= 200,00']);
  });

  it('only asks about what the split changed', async () => {
    await boot(); select(field<HTMLSelectElement>(0, 'type'), 'ibit'); type({ quantity: '10', price: '30' });
    expect(box().hidden).toBe(true);
    select(field<HTMLSelectElement>(0, 'type'), 'btc'); expect(box().hidden).toBe(true);
    // The ratio compensates the split of the share: the CEDEAR does not change.
    events.splice(0, 1, { ...shareSplit, cedearRatio: '5:1' });
    await boot('ar'); byId('holdings-clear').click(); type({ quantity: '200', price: '3' });
    expect(box().hidden).toBe(true);
    select(field<HTMLSelectElement>(0, 'type'), 'ibit'); type({ quantity: '10', price: '30' });
    expect(choices()[1]).toBe('Tengo 10 cuotas de IBIT y pagué USD 150,00 en total');
  });

  it('works internationally', async () => {
    events.splice(0, 1, shareSplit);
    await boot('global'); type({ quantity: '2.5', price: '43.68' });
    expect(box().textContent).toContain('each IBIT share became 2.');
    expect(choices()).toEqual(['I have 2.5 IBIT shares and paid USD 109.20 in total', 'I have 2.5 IBIT shares and paid USD 54.60 in total', 'I have 5 IBIT shares and paid USD 109.20 in total']);
    choose('price'); expect(numbers()).toEqual(['2.5', '21.84', '= 54.60']);
  });

  it('with more than one split, asks which one, latest first', async () => {
    events.push(second); vi.setSystemTime(AFTER_SECOND);
    await boot(); type({ quantity: '400', price: '3' });
    const which = () => box().querySelector('select')!;
    expect([...which().options].map(option => option.textContent)).toEqual(['10 de sept de 2028', '15 de mar de 2027']);
    expect(choices()[1]).toBe('Tengo 400 CEDEAR y pagué USD 600,00 en total');
    select(which(), '2027-03-15');
    expect(document.activeElement).toBe(which());
    expect(box().textContent).toContain('El 15 de mar de 2027 cada CEDEAR pasó a ser 2. El 10 de sept de 2028 cada CEDEAR pasó a ser 2.');
    expect(choices()).toEqual(['Tengo 400 CEDEAR y pagué USD 1.200,00 en total', 'Tengo 400 CEDEAR y pagué USD 300,00 en total', 'Tengo 1.600 CEDEAR y pagué USD 1.200,00 en total']);
    choose('price'); expect(numbers()).toEqual(['400', '0,75', '= 300,00']);
  });

  it('is left out of the total until it is answered', async () => {
    await boot(); type({ quantity: '200', price: '3' }); byId('holding-add').click(); type({ quantity: '0.01', price: '50000' }, 1);
    expect(byId('total-paid').textContent).toBe('USD 500,00'); expect(choices(0)).toHaveLength(3); expect(box(1).hidden).toBe(true);
    choose('price'); expect(byId('total-paid').textContent).toBe('USD 800,00');
  });
});

describe('purchases saved before a split', () => {
  const old = { type: 'cedear' as const, quantity: '100', price: '3', editedAt: BEFORE };
  const notice = () => document.querySelector<HTMLElement>('.split-notice')!;

  it('are converted once, saying so', async () => {
    save('ar', old); await boot();
    expect(numbers()).toEqual(['200', '1,5', '= 300,00']); expect(choices()).toEqual([]);
    expect(byId('split-notice-text').textContent).toBe('Actualizamos tu compra por el split del 15 de mar de 2027. Antes: 100 CEDEAR a USD 3,00. Ahora: 200 CEDEAR a USD 1,50. Lo que pagaste no cambió.');
    await boot();
    expect(numbers()).toEqual(['200', '1,5', '= 300,00']); expect(notice().hidden).toBe(true);
    expect(box().textContent).toBe('Revisada por el split. Cambiar');
    box().querySelector<HTMLButtonElement>('[data-open]')!.click();
    expect(choices()).toEqual(['Tengo 100 CEDEAR y pagué USD 300,00 en total', 'Tengo 100 CEDEAR y pagué USD 150,00 en total', 'Tengo 200 CEDEAR y pagué USD 300,00 en total']);
  });

  it('can be put back, and then are neither converted nor asked about again', async () => {
    save('ar', old, { ...old, quantity: '50' }, { type: 'btc', quantity: '0.01', price: '50000', editedAt: BEFORE }); await boot();
    expect(byId('split-notice-text').textContent).toContain('Actualizamos 2 compras'); expect(field(2, 'quantity').value).toBe('0.01');
    byId('split-undo').click();
    expect([numbers(0)[0], numbers(1)[0]]).toEqual(['100', '50']); expect(notice().hidden).toBe(true);
    await boot(); expect([numbers(0)[0], numbers(1)[0]]).toEqual(['100', '50']); expect(choices()).toEqual([]);
  });

  it('name every split that was applied', async () => {
    events.push(second); vi.setSystemTime(AFTER_SECOND);
    save('ar', old); await boot();
    expect(numbers()).toEqual(['400', '0,75', '= 300,00']);
    expect(byId('split-notice-text').textContent).toContain('por los splits del 15 de mar de 2027 y 10 de sept de 2028.');
  });

  it('are converted in a page left open since before', async () => {
    vi.setSystemTime(BEFORE); await boot(); type({ quantity: '100', price: '3' });
    vi.setSystemTime(AFTER); byId('refresh').click(); await vi.advanceTimersByTimeAsync(0);
    expect(numbers()[0]).toBe('200'); expect(notice().hidden).toBe(false); expect(saved()[0].quantity).toBe('200');
  });

  it('keep the open question and its focus when prices are refreshed', async () => {
    await boot(); type({ quantity: '200', price: '3' });
    const choice = box().querySelector<HTMLButtonElement>('[data-choice="price"]')!; choice.focus();
    byId('refresh').click(); await vi.advanceTimersByTimeAsync(0);
    expect(document.activeElement).toBe(choice);
  });
});

describe('a file downloaded before a split', () => {
  async function choose(quantity: string, price: string) {
    const content = `${holdingsCsv([{ type: 'cedear', name: '', quantity, price, paid: '' }], 'ar', null)}`;
    const file = { name: 'compras-bitcoin-2027-01-10.csv', size: content.length, lastModified: Date.now(), arrayBuffer: async () => new TextEncoder().encode(content).buffer };
    Object.defineProperty(byId('holdings-file'), 'files', { configurable: true, value: [file] });
    byId('holdings-file').dispatchEvent(new Event('change'));
    await vi.advanceTimersByTimeAsync(0);
  }

  it('is converted, saying so, and matches the purchase already converted here', async () => {
    await boot(); await choose('100', '3');
    expect(numbers()).toEqual(['200', '1,5', '= 300,00']);
    expect(document.querySelector<HTMLElement>('.split-notice')!.hidden).toBe(false);
    expect(byId('holdings-undo-text').textContent).toBe('Se agregó 1 compra del archivo.');
    expect(saved()[0].quantity).toBe('200');
    await choose('100', '3');
    expect(rows()).toHaveLength(1); expect(byId('holdings-undo-text').textContent).toBe('Ya estaban en tu lista: 1.');
  });
});

describe('price target after a split', () => {
  it('uses the purchases in today’s units without saving them, so that the other page can say it', async () => {
    save('ar', { type: 'cedear', quantity: '100', price: '3', editedAt: BEFORE }); await boot('ar', 'target');
    enter(byId<HTMLInputElement>('target-bitcoin'), '100000');
    expect(byId('target-holdings-value').textContent).toBe('USD 600,00'); expect(byId('target-holdings-gain').textContent).toContain('+100,00');
    expect(saved()[0].quantity).toBe('100');
    await boot(); expect(document.querySelector<HTMLElement>('.split-notice')!.hidden).toBe(false);
  });

  it('says when a purchase has to be checked', async () => {
    save('ar', { type: 'cedear', quantity: '200', price: '3', editedAt: AFTER }); await boot('ar', 'target');
    expect(byId('target-holdings').hidden).toBe(true); expect(byId('target-holdings-check').hidden).toBe(false);
    expect(byId('target-holdings-check').querySelector('a')!.getAttribute('href')).toBe('/ar/precio-promedio/');
    save('ar', { type: 'cedear', quantity: '200', price: '3', editedAt: AFTER, splitChecked: true }); await boot('ar', 'target');
    expect(byId('target-holdings').hidden).toBe(false); expect(byId('target-holdings-check').hidden).toBe(true);
    save('ar', { type: 'cedear', quantity: '200', price: '3', editedAt: AFTER }, { type: 'btc', quantity: '0.01', price: '50000' }, { type: 'btc', quantity: '0.02' }); await boot('ar', 'target');
    expect(byId('target-holdings').hidden).toBe(false); expect(byId('target-holdings-check').hidden).toBe(false);
    expect(byId('target-holdings-check-link').hidden).toBe(true); expect(byId('target-holdings-note').textContent).toContain('no se cuentan: 1.');
  });
});
