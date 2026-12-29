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
  it('keeps the Bitcoin price through a split of IBIT while its provider is down', () => {
    const old = fixture();
    const split = (previous: ReturnType<typeof fixture>, btcPerShare: string) =>
      mergeSnapshot(previous, null, { ...old.global!, btcPerShare, ibitUsd: null, quoteStatus: 'unavailable' });
    const first = split(old, '0.00028');
    expect(first.global!.ibitUsd).toEqual({ ...old.global!.ibitUsd, price: '25' });
    expect(split(first, '0.00028').global!.ibitUsd!.price).toBe('25');
    expect(split(old, '0.0056').global!.ibitUsd!.price).toBe('500');
  });
  describe('Bitcoin price of the last CEDEAR movement', () => {
    const at = (time: string) => `2026-10-08T${time}:00Z`;
    const cycle = (previous: ReturnType<typeof fixture> | null, time: string, bitcoin: number | null, moved: string | undefined, bitcoinAt = time) => {
      const { ar, global } = fixture();
      return mergeSnapshot(previous, { ...ar!, cedearUsd: { ...ar!.cedearUsd!, fetchedAt: at(time), ...moved && { quotedAt: at(moved) } } },
        { ...global!, ...bitcoin ? { ibitUsd: { price: String(bitcoin * 0.00056), fetchedAt: at(time), quotedAt: at(bitcoinAt) } } : { ibitUsd: null, quoteStatus: 'unavailable' as const } });
    };
    const reference = (snapshot: ReturnType<typeof fixture>) => snapshot.ar!.cedearUsd!.bitcoinUsd;
    it('is saved with each movement and stays while Bitcoin goes on alone', () => {
      expect(reference(cycle(null, '17:00', 50000, undefined))).toBeUndefined();
      const traded = cycle(null, '17:00', 50000, '17:00');
      expect(reference(traded)).toBe('50000');
      const closed = cycle(traded, '20:00', 45000, '17:00');
      expect(reference(closed)).toBe('50000');
      expect(reference(cycle(closed, '20:15', 46000, '20:15'))).toBe('46000');
      expect(reference(mergeSnapshot(closed, { ...closed.ar!, cedearUsd: null }, null))).toBe('50000');
    });
    it('is not invented for a movement seen before it was saved', () => {
      const old = fixture(); old.ar!.cedearUsd!.quotedAt = at('17:00');
      expect(reference(cycle(old, '20:00', 45000, '17:00'))).toBeUndefined();
    });
    it('uses the previous price if one update fails, but never one over an hour old', () => {
      const traded = cycle(null, '17:00', 50000, '17:00');
      expect(reference(cycle(traded, '17:15', null, '17:15'))).toBe('50000');
      expect(reference(cycle(traded, '18:15', null, '18:15'))).toBeUndefined();
      expect(reference(cycle(traded, '18:15', 50000, '18:15', '17:10'))).toBeUndefined();
    });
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
    for (const invalid of [{ quotedAt: 'invalid' }, { quotedAt: '2026-10-08T17:00:01Z' }, { operations: -1 }, { bitcoinUsd: '0' }, { bitcoinUsd: 50000 }, { idleChecks: 0.5 }]) expect(() => quote(invalid)).toThrow();
    const lastTrading = (value: object) => validateSnapshot({ ...old, ar: { ...old.ar, lastTrading: value } }).ar!.lastTrading;
    expect(lastTrading({ checkedAt: old.ar!.fetchedAt })).toEqual({ checkedAt: old.ar!.fetchedAt });
    for (const invalid of [{}, { checkedAt: 'invalid' }, { checkedAt: old.ar!.fetchedAt, bitcoinUsd: '0' }]) expect(() => lastTrading(invalid)).toThrow();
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
