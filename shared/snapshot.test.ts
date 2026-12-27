import { describe, expect, it } from 'vitest';
import { mergeSnapshot, validateSnapshot } from './snapshot';
import { fixture } from './test-fixtures';

describe('stored rates snapshots', () => {
  it('retains failed markets and missing quotes with their original dates', () => {
    const old = fixture();
    const updated = { ...old.ar!, fetchedAt: '2026-10-08T17:15:00Z', cedearUsd: null };
    const snapshot = mergeSnapshot(old, updated, null);
    expect(snapshot.ar!.fetchedAt).toBe(updated.fetchedAt);
    expect(snapshot.ar!.cedearUsd).toEqual(old.ar!.cedearUsd);
    expect(snapshot.global).toEqual(old.global);
    const global = mergeSnapshot(old, null, { ...old.global!, ibitUsd: null, quoteStatus: 'unavailable' });
    expect(global.global!.ibitUsd).toEqual(old.global!.ibitUsd);
    expect(global.global!.quoteStatus).toBe('available');
    const finnhub = { ...old, global: { ...old.global!, sources: { ...old.global!.sources, quotes: 'https://finnhub.io/docs/api/quote' } } };
    expect(mergeSnapshot(finnhub, null, { ...old.global!, ibitUsd: null, quoteStatus: 'unavailable' }).global!.ibitUsd).toBeNull();
  });
  it('does not invent a market or quote on the first incomplete update', () => {
    const snapshot = mergeSnapshot(null, null, { ...fixture().global!, ibitUsd: null, quoteStatus: 'unavailable' });
    expect(snapshot.ar).toBeNull();
    expect(snapshot.global!.ibitUsd).toBeNull();
  });
  it('accepts legacy snapshots and validates optional source freshness metadata', () => {
    const old = fixture();
    expect(validateSnapshot(old)).toEqual(old);
    expect(() => validateSnapshot({ ...old, global: { ...old.global, holdingsFetchedAt: 'invalid' } })).toThrow();
    const quote = (extra: object) => validateSnapshot({ ...old, ar: { ...old.ar, cedearArs: { ...old.ar!.cedearArs, ...extra } } });
    expect(quote({ quotedAt: old.ar!.fetchedAt, operations: 0 }).ar!.cedearArs!.quotedAt).toBe(old.ar!.fetchedAt);
    for (const invalid of [{ quotedAt: 'invalid' }, { quotedAt: '2026-10-08T17:00:01Z' }, { operations: -1 }, { idleChecks: 0.5 }]) expect(() => quote(invalid)).toThrow();
    expect(() => validateSnapshot({ ...old, global: { ...old.global, refreshFailures: ['cedearRatio'] } })).toThrow();
  });
  it('reads a snapshot stored with the previous iShares report until the next refresh', () => {
    const current = fixture();
    const holdings = 'https://www.ishares.com/us/products/333011/ishares-bitcoin-trust-etf/latest-holdings.csv';
    const store = <T extends { btcPerShare: string; sources: object }>({ btcPerShare: _btcPerShare, ...data }: T, holdingsBtc = '56') => ({ ...data, holdingsBtc, sharesOutstanding: '100000', sources: { ...data.sources, holdings } });
    expect(validateSnapshot({ version: 1, ar: store(current.ar!), global: store(current.global!) })).toEqual(current);
    expect(() => validateSnapshot({ version: 1, ar: store(current.ar!, '0'), global: null })).toThrow();
  });
  it.each([null, {}, { version: 2, ar: null, global: null }, { version: 1, global: null },
    { ...fixture(), ar: { ...fixture().ar, btcPerShare: '0' } }])('rejects corrupted snapshots %j', value => {
    expect(() => validateSnapshot(value)).toThrow();
  });
});
