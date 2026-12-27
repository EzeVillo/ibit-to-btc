import { afterEach, describe, expect, it } from 'vitest';
import { SPLITS } from '../src/split-events.ts';
import { SPLIT_TITLE, TITLES, closes, evaluateRatio, planIssues, planSplitIssues, ratioFromCloses, reportedSplits, splitAlerts } from './check-cedear-ratio.mjs';

const days = ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23'];
const now = Date.parse('2026-12-23T22:15:00Z');
const series = (...prices) => new Map(prices.map((price, index) => [days[index], price]));
/** GGAL at 50 dollars and 7500 pesos implies 1500 pesos per dollar. */
const adr = series(50, 50, 50, 50);
const local = series(7500, 7500, 7500, 7500);
const ibit = series(30, 30, 30, 30);

describe('closing prices', () => {
  const chart = (...prices) => ({ chart: { result: [{
    meta: { currentTradingPeriod: { regular: { start: Date.parse('2026-12-23T14:30:00Z') / 1000, end: Date.parse('2026-12-23T21:00:00Z') / 1000 } } },
    timestamp: days.map(day => Date.parse(`${day}T14:30:00Z`) / 1000), indicators: { quote: [{ close: prices }] },
  }] } });
  it('includes the last session only once it has closed, and skips missing prices', () => {
    expect([...closes(chart(1, null, 3, 4), now)]).toEqual([[days[0], 1], [days[2], 3], [days[3], 4]]);
    expect([...closes(chart(1, 2, 3, 4), Date.parse('2026-12-23T20:30:00Z')).keys()]).toEqual(days.slice(0, 3));
  });
  it('fills an empty latest close with the last price of that session', () => {
    const data = chart(1, null, 3, null);
    Object.assign(data.chart.result[0].meta, { regularMarketPrice: 5, regularMarketTime: Date.parse('2026-12-23T20:59:00Z') / 1000 });
    expect([...closes(data, now)]).toEqual([[days[0], 1], [days[2], 3], [days[3], 5]]);
    expect([...closes(data, Date.parse('2026-12-23T20:30:00Z')).keys()]).toEqual([days[0], days[2]]);
  });
});

describe('ratio from closes', () => {
  it('detects a change on its first close', () => {
    expect(ratioFromCloses([ibit, series(4500, 4500, 4500, 4500), adr, local], now)).toEqual({ value: 10, day: '2026-12-23' });
    expect(ratioFromCloses([ibit, series(4500, 4500, 4500, 2250), adr, local], now).value).toBe(20);
  });
  it('uses the previous day when one of the markets did not open', () => {
    const holiday = series(4500, 4500, 4500);
    expect(ratioFromCloses([series(30, 30, 30, 60), holiday, adr, local], now)).toEqual({ value: 10, day: '2026-12-22' });
  });
  it('does not answer without a recent common close', () => {
    expect(() => ratioFromCloses([ibit, new Map(), adr, local], now)).toThrow('cierre reciente');
    expect(() => ratioFromCloses([ibit, series(4500, 4500, 4500, 4500), adr, local], now + 8 * 86400_000)).toThrow('cierre reciente');
  });
});

describe('ratio check result', () => {
  it.each([[9.51, '10:1', 'match'], [10.44, '10:1', 'match'], [12.1, '10:1', 'mismatch'], [20.3, '10:1', 'mismatch'], [19.7, '20:1', 'match']])('compares %s with the loaded %s', (value, loaded, status) => {
    expect(evaluateRatio({ value, day: '2026-12-23' }, loaded).status).toBe(status);
  });
  it('suggests the new ratio', () => {
    expect(evaluateRatio({ value: 20.3, day: '2026-12-23' }, '10:1').message).toContain('parece ser 20:1');
  });
});

describe('splits', () => {
  const published = [...SPLITS];
  afterEach(() => { SPLITS.splice(0, SPLITS.length, ...published); });
  const load = (...events) => { SPLITS.splice(0, SPLITS.length, ...events.map(([date, ibit, cedearRatio]) => ({ date, ibit, cedearRatio, priceBefore: { cedear: ['2', '7'], ibit: ['20', '70'] } }))); };
  const split = (to, from = 1, date = '2027-03-15') => ({ date, to, from });
  const titles = (ibit, cedear) => splitAlerts({ ibit, cedear }).map(({ title }) => title);

  it('reads the ones reported by Yahoo', () => {
    // Real answer for XLK, whose CEDEAR notice from Comafi has the same date.
    const events = { splits: { 1764945000: { date: 1764945000, numerator: 2, denominator: 1, splitRatio: '2:1' } } };
    expect(reportedSplits({ chart: { result: [{ events }] } })).toEqual([split(2, 1, '2025-12-05')]);
    expect(reportedSplits({ chart: { result: [{}] } })).toEqual([]);
  });
  it('reports once per date the ones that are not loaded', () => {
    load();
    expect(splitAlerts({ ibit: [], cedear: [] })).toEqual([]);
    const [alert, ...others] = splitAlerts({ ibit: [split(2)], cedear: [split(2)] });
    expect(others).toEqual([]);
    expect(alert.title).toBe(`${SPLIT_TITLE} 2027-03-15`);
    expect(alert.message).toContain('2:1 de IBIT y 2:1 de su CEDEAR');
    expect(titles([split(2)], [split(4, 1, '2027-06-01')])).toEqual([`${SPLIT_TITLE} 2027-03-15`, `${SPLIT_TITLE} 2027-06-01`]);
  });
  it('accepts the loaded ones, also before their date or a few days apart', () => {
    load(['2027-03-15', '2:1', '10:1'], ['2098-06-01', '1:1', '20:1']);
    expect(titles([split(2)], [split(2, 1, '2027-03-17'), split(2, 1, '2098-06-01')])).toEqual([]);
  });
  it('reports a loaded one with another factor or only for the other unit', () => {
    load(['2027-03-15', '2:1', '5:1']);
    expect(titles([split(2)], [])).toEqual([]);
    expect(titles([split(2)], [split(2)])).toHaveLength(1);
    expect(titles([split(3)], [])).toHaveLength(1);
  });
  it('keeps one issue per split and closes it when it is no longer missing', () => {
    const issue = (number, title, login = 'github-actions[bot]') => ({ number, title, user: { login } });
    const alerts = [{ title: `${SPLIT_TITLE} 2027-03-15`, message: '' }];
    const open = [issue(1, alerts[0].title), issue(2, TITLES.mismatch), issue(3, `${SPLIT_TITLE} 2027-01-01`, 'someone')];
    expect(planSplitIssues(alerts, [])).toEqual({ create: alerts, close: [] });
    expect(planSplitIssues(alerts, open)).toEqual({ create: [], close: [] });
    expect(planSplitIssues([], open)).toEqual({ create: [], close: [1] });
    expect(planIssues('match', open)).toEqual({ create: null, close: [2] });
  });
});

describe('alert issues', () => {
  const issue = (number, title, login = 'github-actions[bot]') => ({ number, title, user: { login } });
  const mismatch = issue(1, TITLES.mismatch), unavailable = issue(2, TITLES.unavailable);
  it('opens one issue per problem and does not repeat it', () => {
    expect(planIssues('mismatch', [])).toEqual({ create: TITLES.mismatch, close: [] });
    expect(planIssues('mismatch', [mismatch])).toEqual({ create: null, close: [] });
    expect(planIssues('unavailable', [mismatch])).toEqual({ create: TITLES.unavailable, close: [] });
  });
  it('closes only what the new reading resolves', () => {
    expect(planIssues('match', [])).toEqual({ create: null, close: [] });
    expect(planIssues('match', [mismatch, unavailable])).toEqual({ create: null, close: [2, 1] });
    expect(planIssues('mismatch', [mismatch, unavailable])).toEqual({ create: null, close: [2] });
  });
  it('ignores issues written by other people', () => {
    expect(planIssues('mismatch', [issue(3, TITLES.mismatch, 'someone')])).toEqual({ create: TITLES.mismatch, close: [] });
    expect(planIssues('match', [issue(3, TITLES.mismatch, 'someone'), issue(4, 'Other')])).toEqual({ create: null, close: [] });
  });
});
