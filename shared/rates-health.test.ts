import { describe, expect, it } from 'vitest';
import { checkRates, ratesProblems } from './rates-health';
import { isCedearQuoteStuck } from './snapshot';
import type { CedearQuoteKey } from './snapshot';
import type { CedearQuote } from '../src/rates';
import { fixture } from './test-fixtures';

const at = (time: string) => Date.parse(`2026-10-08T${time}:00Z`);
/** Every source last answered at 17:00 UTC (14:00 in Argentina, a Thursday). */
function data() { const { ar, global } = fixture(); return { ar: ar!, global: global! }; }
const keys = ({ ar, global }: ReturnType<typeof data>, now: number) => ratesProblems(ar, global, now).map(problem => problem.key);

describe('CEDEAR quotes without movement', () => {
  const stuck = (key: CedearQuoteKey, idleChecks?: number, quotedAt: string | undefined = '2026-10-08T15:00:00Z') =>
    isCedearQuoteStuck(key, { price: '50', fetchedAt: '2026-10-08T17:00:00Z', quotedAt, idleChecks });
  it('needs more than an hour with the market open, or three for the least traded one', () => {
    for (const key of ['cedearArs', 'cedearUsd'] as const) expect([stuck(key, 4), stuck(key, 5)]).toEqual([false, true]);
    expect([stuck('cedearUsdCcl', 12), stuck('cedearUsdCcl', 13)]).toEqual([false, true]);
  });
  it('says nothing until a movement has been detected', () => {
    expect(stuck('cedearArs')).toBe(false);
    expect(isCedearQuoteStuck('cedearArs', { price: '50', fetchedAt: '2026-10-08T17:00:00Z', idleChecks: 9 })).toBe(false);
  });
});

describe('problems that deserve an issue', () => {
  it('tolerates one failed cycle and reports the second in a row', () => {
    const rates = data();
    rates.ar.refreshFailures = ['holdings', 'cedearArs', 'cedearUsd', 'cedearUsdCcl'];
    rates.global.refreshFailures = ['holdings', 'ibitUsd'];
    expect(keys(rates, at('17:20'))).toEqual([]);
    expect(keys(rates, at('17:35'))).toEqual(['holdings', 'bitcoin', 'cedear']);
  });
  it('reports only the source that fails, with the price in use and when it was retrieved', () => {
    const rates = data();
    for (const market of [rates.ar, rates.global]) market.holdingsFetchedAt = '2026-10-08T17:30:00Z';
    rates.global.ibitUsd = { price: '56', fetchedAt: '2026-10-08T17:30:00Z', quotedAt: '2026-10-08T17:28:00Z' };
    const problems = ratesProblems(rates.ar, rates.global, at('17:35'));
    expect(problems.map(problem => problem.key)).toEqual(['cedear']);
    expect(problems[0].message).toMatch(/^ARS: la última consulta correcta fue el 8 .+ 14:00 y la página sigue usando 50\.$/m);
  });
  it('reports providers that answer with an old price', () => {
    const rates = data();
    rates.global.ibitUsd!.quotedAt = '2026-10-08T15:30:00Z';
    rates.ar.cedearArs = { ...rates.ar.cedearArs!, quotedAt: '2026-10-08T15:30:00Z', idleChecks: 6 };
    expect(keys(rates, at('17:05'))).toEqual(['bitcoinStuck', 'cedearStuck']);
  });
  it('includes MEP and CCL, and mentions a possible holiday only when BYMA could not confirm the session', () => {
    const rates = data();
    const idle = (quote: CedearQuote | null, idleChecks: number) => ({ ...quote!, quotedAt: '2026-10-08T14:00:00Z', idleChecks });
    rates.ar.cedearUsd = idle(rates.ar.cedearUsd, 6); rates.ar.cedearUsdCcl = idle(rates.ar.cedearUsdCcl, 6);
    Object.assign(rates.ar, { sessionSource: 'estimated', sessionCheckedAt: '2026-10-08T17:00:00Z' });
    const message = () => ratesProblems(rates.ar, rates.global, at('17:05'))[0].message;
    expect(message()).toContain('USD MEP: sigue en 50'); expect(message()).not.toContain('CCL');
    expect(message()).toContain('feriado');
    rates.ar.cedearUsdCcl = idle(rates.ar.cedearUsdCcl, 13); rates.ar.sessionSource = 'byma';
    expect(message()).toContain('USD CCL: sigue en 50'); expect(message()).not.toContain('feriado');
  });
  it('reports BYMA after two failures in a row, or when it has never answered', () => {
    const rates = data();
    Object.assign(rates.ar, { sessionSource: 'estimated', sessionCheckedAt: '2026-10-08T16:45:00Z' });
    expect(keys(rates, at('17:05'))).toEqual([]);
    expect(keys(rates, at('17:20'))).toEqual(['byma']);
    delete rates.ar.sessionCheckedAt;
    expect(keys(rates, at('17:05'))).toEqual(['byma']);
    rates.ar.sessionSource = 'byma';
    expect(keys(rates, at('17:05'))).toEqual([]);
  });
  it('blames the refresh when everything is old and no failure was recorded', () => {
    expect(keys(data(), at('17:35'))).toEqual(['refresh']);
  });
  it('reports a gateway that fails or answers with invalid data', async () => {
    const { ar, global } = data();
    expect(await checkRates(async market => Response.json(market === 'ar' ? ar : global), at('17:05'))).toEqual([]);
    for (const response of [() => new Response('', { status: 503 }), () => new Response('<html>'), () => Response.json({})]) {
      expect((await checkRates(async () => response(), at('17:05'))).map(problem => problem.key)).toEqual(['gateway']);
    }
  });
});
