import { afterEach, describe, expect, it } from 'vitest';
import Decimal from 'decimal.js';
import { fixture } from '../shared/test-fixtures';
import { FIRST_CEDEAR_RATIO, SPLITS } from './split-events';
import type { SplitEvent } from './split-events';
import { cedearRatioAt, inCurrentUnits, parseRatio, possibleSplitBefore, splitFactor, splitsOf } from './splits';

const published = [...SPLITS];
afterEach(() => { SPLITS.splice(0, SPLITS.length, ...published); });

const at = (time: string) => Date.parse(time);
const event = (date: string, ibit: string, cedearRatio: string, cedear: [string, string] = ['2.23', '7.13'], share: [string, string] = ['22.3', '71.3']): SplitEvent =>
  ({ date, ibit, cedearRatio, priceBefore: { cedear, ibit: share } });
const given = (...events: SplitEvent[]) => { SPLITS.splice(0, SPLITS.length, ...events); };
const later = at('2030-01-01T12:00:00Z');
const factors = () => (['ibit', 'cedear'] as const).map(unit => splitFactor(splitsOf(unit, later)).toFixed());

describe('published list', () => {
  it('is in order and has valid ratios, prices and dates', () => {
    expect(() => parseRatio(FIRST_CEDEAR_RATIO)).not.toThrow();
    let ratio = FIRST_CEDEAR_RATIO;
    SPLITS.forEach(({ date, ibit, cedearRatio, priceBefore }, index) => {
      expect(new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(date);
      if (index) expect(date > SPLITS[index - 1].date).toBe(true);
      expect(() => [parseRatio(ibit), parseRatio(cedearRatio)]).not.toThrow();
      expect(ibit !== '1:1' || cedearRatio !== ratio).toBe(true);
      for (const [lowest, highest] of Object.values(priceBefore)) expect(new Decimal(lowest).gt(0) && new Decimal(lowest).lte(highest)).toBe(true);
      ratio = cedearRatio;
    });
  });
});

describe('units held after a split', () => {
  it.each([
    ['only the ratio', '1:1', '20:1', ['1', '2']],
    ['the share, with the same ratio', '2:1', '10:1', ['2', '2']],
    ['the share, compensated by the ratio', '2:1', '5:1', ['2', '1']],
    ['both on the same day', '2:1', '20:1', ['2', '4']],
    ['three for two', '3:2', '10:1', ['1.5', '1.5']],
    ['a reverse split', '1:10', '10:1', ['0.1', '0.1']],
  ])('%s', (_name, ibit, ratio, expected) => {
    given(event('2027-03-15', ibit, ratio));
    expect(factors()).toEqual(expected);
  });

  it('adds up events of different days, and only for who they change', () => {
    given(event('2027-03-15', '2:1', '5:1'), event('2027-03-18', '1:1', '10:1'), event('2028-09-10', '3:1', '10:1'));
    expect(factors()).toEqual(['6', '6']);
    expect(splitsOf('ibit', later).map(({ date }) => date)).toEqual(['2027-03-15', '2028-09-10']);
    expect(splitsOf('cedear', later).map(({ date, from, to }) => [date, from, to])).toEqual([['2027-03-18', 1, 2], ['2028-09-10', 1, 3]]);
  });

  it('starts at midnight in Argentina', () => {
    given(event('2027-03-15', '1:1', '20:1'));
    expect([splitsOf('cedear', at('2027-03-15T02:59:59Z')).length, cedearRatioAt(at('2027-03-15T02:59:59Z'))]).toEqual([0, '10:1']);
    expect([splitsOf('cedear', at('2027-03-15T03:00:00Z')).length, cedearRatioAt(at('2027-03-15T03:00:00Z'))]).toEqual([1, '20:1']);
  });
});

describe('prices that may come from before a split', () => {
  const possible = (price: string, unit: 'cedear' | 'ibit' = 'cedear') => possibleSplitBefore(new Decimal(price), splitsOf(unit, later));

  it('leaves out those that nobody could have paid', () => {
    expect(possible('3')).toBe(-1);
    given(event('2027-03-15', '1:1', '20:1'));
    expect(['1.5', '2.22', '2.23', '3', '9'].map(price => possible(price))).toEqual([-1, -1, 0, 0, 0]);
    expect(possible('30', 'ibit')).toBe(-1);
  });

  it('is the opposite in a reverse split', () => {
    given(event('2027-03-15', '1:10', '10:1'));
    expect(['3', '7.13', '7.14', '30'].map(price => possible(price))).toEqual([0, 0, -1, -1]);
  });

  it('considers what was bought before the previous split, at its adjusted price', () => {
    // After the first one, nothing traded under 1.80, but an older purchase adjusted to it can be as low as 1.115.
    given(event('2027-03-15', '1:1', '20:1'), event('2028-09-10', '1:1', '40:1', ['1.80', '4']));
    expect(['1.11', '1.12', '2', '2.5'].map(price => possible(price))).toEqual([-1, 1, 1, 1]);
  });
});

describe('stored data around a split', () => {
  const ar = (changes = {}) => ({ ...fixture().ar!, ...changes });

  it('is left as it is without splits', () => {
    const rates = ar();
    expect(inCurrentUnits(rates)).toBe(rates);
  });

  it('uses the units of the moment even if the report changes them earlier or later', () => {
    given(event('2027-03-15', '2:1', '10:1'));
    const before = at('2027-03-14T18:00:00Z'), after = at('2027-03-15T18:00:00Z');
    for (const reported of ['0.00056', '0.00028']) {
      expect(inCurrentUnits(ar({ btcPerShare: reported }), before).btcPerShare).toBe('0.00056');
      expect(inCurrentUnits(ar({ btcPerShare: reported }), after).btcPerShare).toBe('0.00028');
    }
    const global = { ...fixture().global!, ibitUsd: { ...fixture().global!.ibitUsd!, price: '28' } };
    expect(inCurrentUnits(global, after)).toMatchObject({ btcPerShare: '0.00028', ibitUsd: { price: '14' } });
  });

  it('changes the ratio and waits for the first trade to show a CEDEAR price', () => {
    given(event('2027-03-15', '1:1', '20:1'));
    const quote = (quotedAt?: string) => ({ price: '2.9', fetchedAt: '2027-03-15T14:30:00Z', ...quotedAt && { quotedAt } });
    const rates = ar({ cedearUsd: quote('2027-03-12T20:00:00Z'), cedearUsdCcl: quote('2027-03-15T14:15:00Z'), cedearArs: quote() });
    const now = at('2027-03-15T14:31:00Z');
    expect(inCurrentUnits(rates, now)).toMatchObject({ cedearRatio: '20:1', cedearsPerShare: '20', btcPerShare: '0.00056', cedearUsd: null, cedearUsdCcl: { price: '2.9' }, cedearArs: { price: '2.9' } });
    expect(inCurrentUnits(rates, at('2027-03-14T18:00:00Z'))).toMatchObject({ cedearRatio: '10:1', cedearUsd: { price: '2.9' } });
  });

  it('keeps the CEDEAR price when the ratio compensates the split', () => {
    given(event('2027-03-15', '2:1', '5:1'));
    expect(inCurrentUnits(ar(), at('2027-03-15T04:00:00Z'))).toMatchObject({ btcPerShare: '0.00028', cedearRatio: '5:1', cedearUsd: { price: '50' } });
  });
});
