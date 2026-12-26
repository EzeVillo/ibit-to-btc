import { afterEach, describe, expect, it, vi } from 'vitest';
import { ratesWarnings, sourceQuoteWarning, ratesFailureMessage } from './rates-feedback';
import { RatesLoadError } from './rates-client';
import { GLOBAL_SOURCES, SOURCES } from './rates';
import type { GlobalRates, Rates } from './rates';

const ar: Rates = { asOf: '2026-10-05', fetchedAt: '2026-10-06T17:00:00Z', holdingsBtc: '56', sharesOutstanding: '100000',
  cedearsPerShare: '10', cedearRatio: '10:1', cedearArs: null, cedearUsd: null, cedearUsdCcl: null, sources: SOURCES };
const global: GlobalRates = { ...ar, market: 'global', ibitUsd: null, quoteStatus: 'unavailable', sources: GLOBAL_SOURCES };
afterEach(() => vi.useRealTimers());

describe('actionable rates feedback', () => {
  it('warns about retained quotes even when the fund was refreshed successfully', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-06T18:00:00Z'));
    const data = { ...ar, fetchedAt: '2026-10-06T18:00:00Z', cedearUsd: { price: '50', fetchedAt: ar.fetchedAt } };
    const warnings = ratesWarnings(data, 'ar').join(' ');
    expect(warnings).toContain('CEDEAR IBITD en USD MEP');
    expect(warnings).toContain('Data912');
    expect(warnings).toContain('USD MEP 50,00');
    expect(warnings).toContain('UTC');
    expect(warnings).not.toContain('ratio de Comafi');
    expect(warnings).not.toContain('informe de iShares');
    expect(ratesWarnings({ ...data, cedearUsd: { price: '50', fetchedAt: data.fetchedAt } }, 'ar').join(' ')).not.toContain('volver a verificar');
  });
  it('never warns about the age of the ratio, including failures stored while it was fetched automatically', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2028-10-06T18:00:00Z'));
    const fresh = '2028-10-06T18:00:00Z';
    const quote = { price: '50', fetchedAt: fresh };
    const stored = { ...ar, asOf: fresh.slice(0, 10), fetchedAt: ar.fetchedAt, holdingsFetchedAt: fresh, ratioFetchedAt: ar.fetchedAt,
      refreshFailures: ['cedearRatio' as const], cedearArs: quote, cedearUsd: quote, cedearUsdCcl: quote };
    expect(ratesWarnings(stored, 'ar')).toEqual([]);
  });
  it('uses the original report check when prices were assembled more recently', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-06T18:00:00Z'));
    const quote = { price: '50', fetchedAt: '2026-10-06T18:00:00Z' };
    const warnings = ratesWarnings({ ...ar, fetchedAt: quote.fetchedAt, holdingsFetchedAt: ar.fetchedAt,
      cedearArs: quote, cedearUsd: quote, cedearUsdCcl: quote }, 'ar');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('informe de iShares');
    expect(warnings[0]).toContain('0.00056000 BTC por IBIT');
    expect(warnings[0]).toContain('14:00 UTC-3');
  });
  it('distinguishes a recently retrieved report from an old report date', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
    const warnings = ratesWarnings({ ...global, fetchedAt: new Date().toISOString() }, 'global').join(' ');
    expect(warnings).toContain('more than 7 days');
    expect(warnings).not.toContain('could not recheck');
  });
  it('identifies the missing Argentine currencies', () => {
    const warnings = ratesWarnings({ ...ar, cedearArs: { price: '5000', fetchedAt: ar.fetchedAt } }, 'ar');
    expect(warnings.join(' ')).toContain('USD MEP, USD CCL');
    expect(warnings.join(' ')).toContain('Podés seguir');
  });
  it('explains how to continue when the selected currency loses its quote', () => {
    expect(sourceQuoteWarning(ar, 'usd', 'ar')).toContain('USD MEP');
    expect(sourceQuoteWarning(ar, 'usd', 'ar')).toContain('otro origen');
    expect(sourceQuoteWarning(ar, 'usd', 'ar')).toContain('Actualizar');
    expect(sourceQuoteWarning(ar, 'usd', 'ar')).toContain('importe');
    expect(sourceQuoteWarning(global, 'usd', 'global')).toContain('another available source');
  });
  it('clears the source warning on recovery or when choosing an available asset', () => {
    expect(sourceQuoteWarning({ ...ar, cedearUsd: { price: '5', fetchedAt: ar.fetchedAt } }, 'usd', 'ar')).toBe('');
    expect(sourceQuoteWarning(ar, 'btc', 'ar')).toBe('');
    expect(sourceQuoteWarning(null, 'usd', 'global')).toBe('');
  });
  it('preserves old-report and missing-quote warnings alongside a refresh error', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
    const warnings = ratesWarnings(ar, 'ar', new RatesLoadError('backend'));
    expect(warnings.join(' ')).toContain('servidor');
    expect(warnings.join(' ')).toContain('seguir');
    expect(warnings.join(' ')).toContain('más de 7 días');
    expect(warnings.join(' ')).toContain('USD CCL');
  });
  it('warns about a retained estimate, and about an old Bitcoin price even if the provider responded', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
    const rates = { ...global, quoteStatus: 'available' as const, ibitUsd: { price: '50', fetchedAt: global.fetchedAt, quotedAt: global.fetchedAt } };
    const retained = ratesWarnings(rates, 'global', new RatesLoadError('network')).join(' ');
    expect(retained).toContain('could not refresh the Bitcoin price from alternative.me'); expect(retained).toContain('USD 50.00');
    expect(retained).not.toContain('responded later');
    const fetchedAt = new Date().toISOString();
    const at = (quotedAt: string) => ratesWarnings({ ...rates, fetchedAt, ibitUsd: { price: '50', fetchedAt, quotedAt } }, 'global').join(' ');
    expect(at('2026-10-20T10:59:00Z')).toContain('responded later');
    expect(at('2026-10-20T11:50:00Z')).not.toContain('Bitcoin');
  });
  it('warns about an Argentine quote that stopped moving even if the provider responded', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-06T17:05:00Z'));
    const at = (quotedAt: string, idleChecks = 5) => ratesWarnings({ ...ar, cedearArs: { price: '5000', fetchedAt: ar.fetchedAt, quotedAt, idleChecks } }, 'ar').join(' ');
    expect(at('2026-10-06T15:30:00Z')).toMatch(/CEDEAR IBIT en ARS no se mueve desde el 6 .+ 12:30 UTC-3/);
    expect(at('2026-10-06T15:30:00Z')).toContain('ARS 5.000,00');
    expect(at('2026-10-06T15:30:00Z', 4)).not.toContain('no se mueve');
    vi.setSystemTime(new Date('2026-10-06T18:00:00Z'));
    expect(at('2026-10-06T15:30:00Z')).toContain('volver a verificar');
    expect(at('2026-10-06T15:30:00Z')).not.toContain('no se mueve');
  });
  it('explains that entering values is allowed but results need source data', () => {
    expect(ratesWarnings(null, 'ar', new RatesLoadError('offline')).join(' ')).toContain('Podés ingresar');
    expect(ratesWarnings(null, 'global', new RatesLoadError('offline')).join(' ')).toContain('enter amounts');
  });
  it('uses a distinct localized message for every failure type', () => {
    const kinds = ['offline', 'network', 'timeout', 'backend', 'sources', 'invalid'] as const;
    for (const market of ['ar', 'global'] as const) expect(new Set(kinds.map(kind => ratesFailureMessage(new RatesLoadError(kind), market))).size).toBe(kinds.length);
  });
});
