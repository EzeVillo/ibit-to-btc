import { describe, expect, it } from 'vitest';
import { RATES_TITLES } from '../shared/rates-health.ts';
import { TITLES } from './check-cedear-ratio.mjs';
import { planRatesIssues } from './check-rates.mjs';

const issue = (number, title, login = 'github-actions[bot]') => ({ number, title, user: { login } });
const problem = key => ({ key, message: 'detail' });

describe('rates issues', () => {
  it('opens one issue per problem and does not repeat it', () => {
    expect(planRatesIssues([problem('cedear'), problem('bitcoin')], [issue(1, RATES_TITLES.cedear)]))
      .toEqual({ create: [{ title: RATES_TITLES.bitcoin, message: 'detail' }], close: [] });
  });
  it('closes resolved problems and leaves the others alone', () => {
    const open = [issue(1, RATES_TITLES.cedear), issue(2, RATES_TITLES.bitcoin), issue(3, TITLES.mismatch), issue(4, RATES_TITLES.cedear, 'someone')];
    expect(planRatesIssues([problem('bitcoin')], open)).toEqual({ create: [], close: [1] });
    expect(planRatesIssues([], open)).toEqual({ create: [], close: [1, 2] });
  });
  it('does not consider a source recovered while there is no fresh data', () => {
    const open = [issue(1, RATES_TITLES.cedear), issue(2, RATES_TITLES.gateway), issue(3, RATES_TITLES.refresh)];
    expect(planRatesIssues([problem('gateway')], open).close).toEqual([]);
    expect(planRatesIssues([problem('refresh')], open).close).toEqual([2]);
  });
});
