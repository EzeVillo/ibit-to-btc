import { afterEach, describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { calculateAverageCost } from './average-cost';
import type { Holding } from './average-cost';
import { updateHoldings, updateNumbers } from './holding-splits';
import type { OldNumbers } from './holding-splits';
import { SPLITS } from './split-events';
import type { SplitEvent } from './split-events';
import { fixture } from '../shared/test-fixtures';

const published = [...SPLITS];
afterEach(() => { SPLITS.splice(0, SPLITS.length, ...published); });

const event = (date: string, ibit: string, cedearRatio: string): SplitEvent => ({ date, ibit, cedearRatio, priceBefore: { cedear: ['2.23', '7.13'], ibit: ['22.3', '71.3'] } });
const given = (...events: SplitEvent[]) => { SPLITS.splice(0, SPLITS.length, ...events); };
const holding = (type: Holding['type'], numbers: Partial<Holding>): Holding => ({ type, name: '', quantity: '', price: '', paid: '', ...numbers });
const numbers = ({ quantity, price, paid }: Holding) => [quantity, price, paid];

describe('moving a purchase to the units after a split', () => {
  const cases: Array<[string, Holding['type'], 'ar' | 'global', Partial<Holding>, number, OldNumbers, string[]]> = [
    ['quantity and price', 'cedear', 'ar', { quantity: '100', price: '3' }, 2, 'all', ['200', '1,5', '']],
    ['only the price', 'cedear', 'ar', { quantity: '200', price: '3' }, 2, 'price', ['200', '1,5', '']],
    ['a price that would need more decimals', 'cedear', 'ar', { quantity: '100', price: '3,55' }, 2, 'all', ['200', '', '355']],
    ['the same with only the price old', 'cedear', 'ar', { quantity: '200', price: '3,55' }, 2, 'price', ['200', '', '355']],
    ['quantity and total', 'cedear', 'ar', { quantity: '100', paid: '300' }, 2, 'all', ['200', '', '300']],
    ['quantity and total that comes from an old price', 'cedear', 'ar', { quantity: '200', paid: '600' }, 2, 'price', ['200', '', '300']],
    ['price and total', 'cedear', 'ar', { price: '3', paid: '300' }, 2, 'all', ['', '1,5', '300']],
    ['price and total with more decimals', 'cedear', 'ar', { price: '3,55', paid: '355' }, 2, 'all', ['200', '', '355']],
    ['a price alone, rounded', 'cedear', 'ar', { price: '3,55' }, 2, 'all', ['', '1,78', '']],
    ['a quantity alone', 'cedear', 'ar', { quantity: '100' }, 3, 'all', ['300', '', '']],
    ['one into three', 'cedear', 'ar', { quantity: '100', price: '5' }, 3, 'all', ['300', '', '500']],
    ['fractional shares', 'ibit', 'global', { quantity: '2.5', price: '43.68' }, 2, 'all', ['5', '21.84', '']],
    ['a reverse split, without the fraction of a CEDEAR', 'cedear', 'ar', { quantity: '105', price: '3' }, 0.1, 'all', ['10', '30', '']],
    ['a reverse split that leaves less than one', 'cedear', 'ar', { quantity: '5', paid: '15' }, 0.1, 'all', ['', '', '15']],
    ['a quantity over the maximum', 'cedear', 'ar', { quantity: '900000000000', paid: '15' }, 2, 'all', ['', '', '15']],
  ];
  it.each(cases)('%s', (_name, type, market, typed, factor, old, expected) => {
    expect(numbers(updateNumbers(holding(type, typed), market, new Decimal(factor), old))).toEqual(expected);
  });
});

describe('purchases saved before a split', () => {
  const now = Date.parse('2028-12-01T12:00:00Z');
  const typed = (editedAt: string | undefined, changes: Partial<Holding> = {}) => holding('cedear', { quantity: '100', price: '3', ...editedAt && { editedAt }, ...changes });

  it('leaves everything alone without splits', () => {
    const list = [typed('2026-12-26T12:00:00Z')];
    expect(updateHoldings(list, 'ar', now)).toEqual({ holdings: list, updated: [] });
  });

  it('applies only the splits after each date, once, and never to Bitcoin', () => {
    given(event('2027-03-15', '1:1', '20:1'), event('2028-09-10', '1:1', '60:1'));
    const list = [typed('2026-12-26T12:00:00Z'), typed('2027-06-01T12:00:00Z'), typed('2028-10-01T12:00:00Z'), typed(undefined),
      holding('btc', { quantity: '0.1', price: '60000', editedAt: '2026-12-26T12:00:00Z' }), holding('ibit', { quantity: '10', price: '30', editedAt: '2026-12-26T12:00:00Z' })];
    const result = updateHoldings(list, 'ar', now);
    expect(result.holdings.map(numbers)).toEqual([['600', '0,5', ''], ['300', '1', ''], ...list.slice(2).map(numbers)]);
    expect(result.updated.map(({ index, splits }) => [index, splits.length])).toEqual([[0, 2], [1, 1]]);
    expect(result.holdings[0]).toMatchObject({ splitChecked: true, editedAt: '2028-12-01T12:00:00.000Z' });
    // The second one could have been a price from before the first split, so nobody has confirmed it yet.
    expect(result.holdings[1]).not.toHaveProperty('splitChecked');
    expect(result.holdings.map(({ beforeSplit }) => beforeSplit?.quantity)).toEqual(['100', ...Array(5).fill(undefined)]);
    expect(updateHoldings(result.holdings, 'ar', now).updated).toEqual([]);
  });

  it('keeps the exchange rate of a purchase in pesos', () => {
    given(event('2027-03-15', '1:1', '20:1'));
    const pesos = { dollar: '1500', bitcoin: '' };
    expect(updateHoldings([typed('2026-12-26T12:00:00Z', { price: '4500', pesos })], 'ar', now).holdings[0]).toMatchObject({ quantity: '200', price: '2250', pesos });
  });

  it('changes neither the total nor the average', () => {
    const rates = fixture().ar!;
    const list = [typed('2026-12-26T12:00:00Z', { price: '3,37' }), holding('ibit', { quantity: '7', price: '31,11', editedAt: '2026-12-26T12:00:00Z' })];
    const before = calculateAverageCost(list, rates, 'ar');
    given(event('2027-03-15', '3:1', '20:1'));
    const after = calculateAverageCost(updateHoldings(list, 'ar', now).holdings, { ...rates, btcPerShare: new Decimal(rates.btcPerShare).div(3).toFixed(), cedearRatio: '20:1', cedearsPerShare: '20' }, 'ar');
    expect(after.paid!.toFixed(2)).toBe(before.paid!.toFixed(2));
    expect(after.costPerBtc!.toFixed(2)).toBe(before.costPerBtc!.toFixed(2));
  });
});
