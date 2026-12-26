import { afterEach, describe, expect, it, vi } from 'vitest';
import { estimatedSession, fetchSession, parseSession } from './byma-session';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
/** Argentine time, UTC-3. */
const at = (day: string, time: string) => Date.parse(`${day}T${time}:00-03:00`);
const byma = (isWorkingDay: boolean, marketClosingTime = '17:00:00') =>
  ({ isWorkingDay, marketClosingTime, timezone: 'GMT-03:00', marketOpeningTime: '10:30:00' });

describe('BYMA session', () => {
  it('counts from the first CEDEAR trades to the close', () => {
    const open = (time: string) => parseSession(byma(true), at('2026-12-23', time)).open;
    expect([open('10:45'), open('11:00'), open('16:59'), open('17:00')]).toEqual([false, true, true, false]);
  });
  it('follows BYMA on closures that are not holidays, and on an early close', () => {
    expect(parseSession(byma(false), at('2026-11-10', '12:00'))).toEqual({ open: false, source: 'byma' });
    expect(parseSession(byma(true), at('2026-12-07', '12:00')).open).toBe(true);
    expect(parseSession(byma(true, '15:00:00'), at('2026-12-24', '15:30')).open).toBe(false);
  });
  it('assumes a normal week when BYMA fails or changes its answer', async () => {
    expect(estimatedSession(at('2026-12-23', '12:00'))).toEqual({ open: true, source: 'estimated' });
    expect(estimatedSession(at('2026-12-26', '12:00')).open).toBe(false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const response of [() => new Response('', { status: 403 }), () => Response.json({ isWorkingDay: 'yes' }), () => new Response('<html>')]) {
      vi.stubGlobal('fetch', vi.fn(async () => response()));
      expect((await fetchSession()).source).toBe('estimated');
    }
  });
});
