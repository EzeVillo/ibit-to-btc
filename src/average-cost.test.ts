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
    const after = calculateAverageCost(holdings, { ...rates, btcPerShare: '0.00028' }, 'ar');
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

describe('compras en pesos', () => {
  const inPesos = (type: HoldingType, quantity: string, price: string, paid: string, dollar = '', bitcoin = ''): Holding => ({ type, name: '', quantity, price, paid, pesos: { dollar, bitcoin } });
  const only = (purchase: Holding) => calculateAverageCost([purchase], rates, 'ar').rows[0];

  // Binance hourly closes (BTCARS, USDTARS and BTCUSDT); 200,000 pesos at each one.
  it.each([
    ['2025-02-14', '0.00168150', '1211,2', '98192,84'],
    ['2026-03-10', '0.00191749', '1463,7', '71346,16'],
    ['2026-08-20', '0.00176283', '1581,6', '71691,99'],
    ['2026-12-22', '0.00252816', '1755,9', '45065,7'],
  ])('%s: el dólar y el precio de Bitcoin reales dan casi el mismo costo', (_date, quantity, dollar, bitcoin) => {
    const real = new Decimal(200000).div(dollar.replace(',', '.'));
    const byDollar = only(inPesos('btc', quantity, '', '200000', dollar));
    const byBitcoin = only(inPesos('btc', quantity, '', '200000', '', bitcoin));
    expect(byDollar.paid!.eq(real)).toBe(true);
    expect(byBitcoin.paid!.div(real).minus(1).abs().lt('0.002')).toBe(true);
    expect(byDollar.calculatedRate!.field).toBe('bitcoin');
    expect(byBitcoin.calculatedRate!.field).toBe('dollar');
    expect(byBitcoin.costPerBtc!.eq(bitcoin.replace(',', '.'))).toBe(true);
  });
  it('pasa un CEDEAR en pesos a dólares, sin usar el precio de Bitcoin', () => {
    // 2026-11-12: closed at 6,775 pesos and USD 4.32 MEP.
    const row = only(inPesos('cedear', '100', '6775', '', '1573,8'));
    expect(row.usd!.price.minus('4.32').abs().lt('0.02')).toBe(true);
    expect(row.calculatedRate).toBeNull();
    expect(only(inPesos('cedear', '100', '6775', '', '', '78000')).status).toBe('missingRate');
  });
  it('suma compras en pesos y en dólares, todo en dólares', () => {
    const view = calculateAverageCost([inPesos('btc', '0.0005', '', '50000', '1600'), holding('sats', '50000', '37500')], rates, 'ar');
    expect(view.paid!.eq('50')).toBe(true);
    expect(view.costPerBtc!.eq('50000')).toBe(true);
  });
  it('no suma pesos como si fueran dólares cuando falta el dólar', () => {
    const view = calculateAverageCost([inPesos('btc', '0.0005', '', '50000'), holding('btc', '0.001', '60000')], rates, 'ar');
    expect(view.rows[0]).toMatchObject({ status: 'missingRate', paid: null, value: null });
    expect(view.omitted).toBe(1);
    expect(view.paid!.eq('60')).toBe(true);
    expect(only(inPesos('btc', '0.0005', '', '50000', '0')).status).toBe('missingRate');
  });
  it('promedia lo pagado en pesos, en las dos monedas, aparte de lo pagado en dólares', () => {
    const { currencies, paid, btc } = calculateAverageCost([
      inPesos('cedear', '100', '6400', '', '1600'), holding('cedear', '300', '5'), inPesos('btc', '0.001', '', '96000', '1600'), holding('sats', '300000', '80000'),
    ], rates, 'ar');
    // In pesos: (400 + 60) / (0.0056 + 0.001); in dollars: (1500 + 240) / (0.0168 + 0.003)
    expect(currencies.map(({ currency, costPerBtc }) => [currency, costPerBtc.toFixed(2)])).toEqual([['ars', '69696.97'], ['usd', '87878.79']]);
    // (640,000 + 96,000) pesos / 0.0066 BTC
    expect(currencies.map(({ pesos }) => pesos?.costPerBtc.toFixed(2))).toEqual(['111515151.52', undefined]);
    expect(Decimal.sum(...currencies.map(group => group.paid)).eq(paid!)).toBe(true);
    expect(Decimal.sum(...currencies.map(group => group.btc)).eq(btc!)).toBe(true);
  });
  it('separa por moneda solo si hay compras completas en pesos', () => {
    const count = (...purchases: Holding[]) => calculateAverageCost(purchases, rates, 'ar').currencies.length;
    const pesos = inPesos('btc', '0.001', '', '96000', '1600');
    expect(count(holding('cedear', '100', '5'), holding('btc', '1', '60000'))).toBe(0);
    expect(count(pesos, inPesos('cedear', '100', '6400', '', '1600'))).toBe(1);
    expect(count(pesos)).toBe(1);
    expect(count(pesos, holding('btc', '', '60000'))).toBe(1);
    expect(count(inPesos('btc', '', '96000000', '', '1600'))).toBe(0);
    expect(count(pesos, holding('btc', '1', '60000'))).toBe(2);
  });
  it('alcanza con el precio en pesos y el dólar si es la única compra', () => {
    expect(calculateAverageCost([inPesos('btc', '', '100000000', '', '1600')], rates, 'ar').costPerBtc!.eq('62500')).toBe(true);
  });
});
