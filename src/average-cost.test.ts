import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { calculateAverageCost, defaultHoldingType, formatCost, holdingTypesFor, parseAverageCost, redundantNumber } from './average-cost';
import type { Holding, HoldingType } from './average-cost';
import { fixture } from '../shared/test-fixtures';

const rates = fixture().ar!;
const globalRates = fixture().global!;
const holding = (type: HoldingType, quantity: string, price: string, name = '', paid = ''): Holding => ({ type, name, quantity, price, paid });
const withPaid = (type: HoldingType, quantity: string, price: string, paid: string) => holding(type, quantity, price, '', paid);

describe('precio promedio de varias compras', () => {
  it('divide el total pagado por el total de BTC en vez de promediar los precios', () => {
    const view = calculateAverageCost([holding('btc', '0.01', '60000'), holding('btc', '0.005', '70000')], rates, 'ar');
    expect(view.btc!.eq('0.015')).toBe(true);
    expect(view.paid!.eq('950')).toBe(true);
    expect(formatCost(view.costPerBtc!)).toEqual({ text: '63.333,33', approximate: true });
    expect(view).toMatchObject({ omitted: 0, waiting: false, usesReport: false });
  });
  it.each([
    ['btc', '0.0056', '78000'], ['sats', '560000', '78000'], ['ibit', '10', '43,68'], ['cedear', '100', '4,36'],
  ] as const)('pasa %s a BTC y a dólares', (type, quantity, price) => {
    const [row] = calculateAverageCost([holding(type, quantity, price)], rates, 'ar').rows;
    expect(row.status).toBe('complete');
    expect(row.btc!.eq('0.0056')).toBe(true);
    const expected = type === 'cedear' ? '436' : '436.8';
    expect(row.paid!.eq(expected)).toBe(true);
    expect(row.costPerBtc!.eq(new Decimal(expected).div('0.0056'))).toBe(true);
  });
  it('mezcla tipos, incluso repetidos', () => {
    const view = calculateAverageCost([
      holding('btc', '0.01', '60000', 'Binance'), holding('btc', '0.005', '70000', 'Sin KYC'), holding('cedear', '100', '5,04'),
    ], rates, 'ar');
    // 100 CEDEAR = 0,0056 BTC, pagados USD 504.
    expect(view.btc!.eq('0.0206')).toBe(true);
    expect(view.paid!.eq('1454')).toBe(true);
    expect(view.costPerBtc!.eq(new Decimal(1454).div('0.0206'))).toBe(true);
    expect(view.usesReport).toBe(true);
  });
  it('usa punto decimal y cuotas fraccionarias en la versión internacional', () => {
    const view = calculateAverageCost([holding('ibit', '2.5', '43.68'), holding('sats', '140000', '78000')], globalRates, 'global');
    expect(view.btc!.eq('0.0028')).toBe(true);
    expect(view.costPerBtc!.eq(78000)).toBe(true);
  });
  it('ofrece CEDEAR solo en Argentina y empieza por el instrumento de cada versión', () => {
    expect(holdingTypesFor('ar')).toEqual(['btc', 'sats', 'cedear', 'ibit']);
    expect(holdingTypesFor('global')).toEqual(['btc', 'sats', 'ibit']);
    expect([defaultHoldingType('ar'), defaultHoldingType('global')]).toEqual(['cedear', 'ibit']);
  });
});

describe('total pagado', () => {
  it.each([
    ['btc', '0.008', '', '500', 'price', '62500'], ['btc', '0.008', '62500', '', 'paid', '500'], ['btc', '', '62500', '500', 'quantity', '0.008'],
    ['sats', '800000', '', '500', 'price', '62500'], ['sats', '', '62500', '500', 'quantity', '800000'],
    ['cedear', '100', '', '448', 'price', '4.48'], ['ibit', '', '44,80', '448', 'quantity', '10'],
  ] as const)('%s: con «%s», «%s» y «%s» calcula %s', (type, quantity, price, paid, field, value) => {
    const [row] = calculateAverageCost([withPaid(type, quantity, price, paid)], rates, 'ar').rows;
    expect(row.status).toBe('complete');
    expect(row.calculated!.field).toBe(field);
    expect(row.calculated!.value.eq(value)).toBe(true);
    expect(row.costPerBtc!.eq(type === 'cedear' || type === 'ibit' ? 80000 : 62500)).toBe(true);
    expect(row.paid!.eq(type === 'cedear' || type === 'ibit' ? 448 : 500)).toBe(true);
  });
  it('suma lo pagado sin arrastrar el redondeo del precio calculado', () => {
    const view = calculateAverageCost([withPaid('btc', '0.003', '', '100'), holding('btc', '0.01', '60000')], rates, 'ar');
    expect(view.paid!.eq(700)).toBe(true);
    expect(view.costPerBtc!.eq(new Decimal(700).div('0.013'))).toBe(true);
  });
  it('pide otro dato cuando solo está el total', () => {
    const view = calculateAverageCost([withPaid('btc', '', '', '500')], rates, 'ar');
    expect(view).toMatchObject({ costPerBtc: null, omitted: 1 });
    expect(view.rows[0].status).toBe('missingUnits');
    expect(calculateAverageCost([withPaid('cedear', '', '', '500')], null, 'ar').waiting).toBe(false);
  });
  it('calcula el dato que falta aunque todavía no haya informe', () => {
    const view = calculateAverageCost([withPaid('cedear', '100', '', '448')], null, 'ar');
    expect(view).toMatchObject({ costPerBtc: null, waiting: true });
    expect(view.rows[0].calculated!.value.eq('4.48')).toBe(true);
  });
  it('descarta el precio o el total que sobra, nunca la cantidad', () => {
    const full = withPaid('btc', '1', '2', '3');
    expect([redundantNumber(full, 'paid'), redundantNumber(full, 'price'), redundantNumber(full, 'quantity')]).toEqual(['price', 'paid', 'price']);
    expect(redundantNumber(withPaid('btc', '1', '', '3'), 'paid')).toBeNull();
  });
});

describe('datos incompletos', () => {
  it('con una sola compra alcanza el precio, aunque haya filas vacías', () => {
    const view = calculateAverageCost([holding('cedear', '', '4,48'), holding('btc', '', '')], rates, 'ar');
    expect(view.costPerBtc!.eq(80000)).toBe(true);
    expect(view.btc).toBeNull(); expect(view.paid).toBeNull();
    expect(view.omitted).toBe(0);
  });
  it('con varias, suma solo las completas e informa cuántas faltan', () => {
    const view = calculateAverageCost([holding('btc', '0.01', '60000'), holding('cedear', '', '4,48'), holding('btc', '1', '')], rates, 'ar');
    expect(view.costPerBtc!.eq(60000)).toBe(true);
    expect(view.omitted).toBe(2);
    expect(view.rows.map(row => row.status)).toEqual(['complete', 'missingQuantity', 'missingPrice']);
    const none = calculateAverageCost([holding('btc', '', '60000'), holding('cedear', '', '4,48')], rates, 'ar');
    expect(none).toMatchObject({ costPerBtc: null, omitted: 2 });
  });
  it.each(['', '0', '0,', ',', '0,00'])('trata «%s» como un precio sin completar, sin error', price => {
    const view = calculateAverageCost([holding('cedear', '10', price)], rates, 'ar');
    expect(view.costPerBtc).toBeNull();
    expect(view.rows[0].status).toBe('missingPrice');
  });
  it('no divide por cero si la cantidad es cero', () => {
    const view = calculateAverageCost([holding('btc', '0', '60000'), holding('btc', '0.0', '70000')], rates, 'ar');
    expect(view).toMatchObject({ costPerBtc: null, omitted: 2 });
  });
  it('sin el informe calcula las compras en BTC y espera solo por CEDEAR e IBIT', () => {
    const own = calculateAverageCost([holding('btc', '0.01', '60000'), holding('sats', '1000000', '80000')], null, 'ar');
    expect(own.costPerBtc!.eq(70000)).toBe(true); expect(own.waiting).toBe(false);
    const mixed = calculateAverageCost([holding('btc', '0.01', '60000'), holding('cedear', '100', '5')], null, 'ar');
    expect(mixed).toMatchObject({ omitted: 1, waiting: true });
    expect(mixed.rows[1].status).toBe('waiting');
    expect(calculateAverageCost([holding('cedear', '', '5')], null, 'ar')).toMatchObject({ costPerBtc: null, waiting: true });
  });
  it('recalcula con un informe nuevo sin cambiar lo pagado', () => {
    const holdings = [holding('ibit', '10', '43,68')];
    const before = calculateAverageCost(holdings, rates, 'ar');
    const after = calculateAverageCost(holdings, { ...rates, holdingsBtc: '28' }, 'ar');
    expect(after.paid!.eq(before.paid!)).toBe(true);
    expect(after.costPerBtc!.eq(156000)).toBe(true);
  });
});

describe('entrada y presentación del promedio', () => {
  it('admite coma y hasta dos decimales', () => {
    expect(parseAverageCost(' 4,37 ')!.eq('4.37')).toBe(true);
    expect(parseAverageCost(',5')!.eq('0.5')).toBe(true);
    expect(parseAverageCost('78000,')!.eq(78000)).toBe(true);
    expect(parseAverageCost('')).toBeNull();
    expect(parseAverageCost('  ')).toBeNull();
    expect(() => parseAverageCost(',')).toThrow('Completá el número');
  });
  it.each(['0', '-1', '-0', '+1', '4.368', '1.000,50', '1,000,50', '1e3', 'NaN', 'Infinity', '4,368', '1,000', '1,000000000', '1'.repeat(49), '1000000000000000000000000000001'])('rechaza costos inválidos: %s', raw => {
    expect(() => parseAverageCost(raw)).toThrow();
  });
  it('distingue aproximaciones y evita ocultar precios positivos pequeños', () => {
    expect(formatCost(new Decimal('78000'))).toEqual({ text: '78.000,00', approximate: false });
    expect(formatCost(new Decimal('4.368'))).toEqual({ text: '4,37', approximate: true });
    expect(formatCost(new Decimal('0.0000000001'))).toEqual({ text: '< 0,01', approximate: true });
  });
});
