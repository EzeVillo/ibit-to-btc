import { errorReason } from '../shared/error-reason.ts';

/** Used by BYMA's own open data site. It knows about closures that are not national holidays, and the reverse. */
export const BYMA_SESSION_URL = 'https://open.bymadata.com.ar/vanoms-be-core/rest/api/bymadata/free/market-time';

const ARGENTINA_OFFSET_MS = 3 * 60 * 60_000;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** BYMA opens at 10:30, but CEDEARs start trading at 11:00. */
const CEDEAR_DELAY_MINUTES = 30;

export interface Session { open: boolean; source: 'byma' | 'estimated' }

function isOpen(workingDay: boolean, opening: string, closing: string, now: number): boolean {
  const local = new Date(now - ARGENTINA_OFFSET_MS);
  const time = local.getUTCHours() * 60 + local.getUTCMinutes();
  return workingDay && time >= minutes(opening) + CEDEAR_DELAY_MINUTES && time < minutes(closing);
}

export function parseSession(value: unknown, now: number): Session {
  const data = value as { isWorkingDay?: unknown; marketOpeningTime?: unknown; marketClosingTime?: unknown } | null;
  const time = /^\d{2}:\d{2}:\d{2}$/;
  if (typeof data?.isWorkingDay !== 'boolean' || typeof data.marketOpeningTime !== 'string' || !time.test(data.marketOpeningTime)
    || typeof data.marketClosingTime !== 'string' || !time.test(data.marketClosingTime)) throw new Error('Invalid BYMA session.');
  return { open: isOpen(data.isWorkingDay, data.marketOpeningTime, data.marketClosingTime, now), source: 'byma' };
}

/** Without BYMA it assumes a normal week, so a stuck quote is still detected at the cost of a false alarm on a holiday. */
export function estimatedSession(now: number): Session {
  const weekday = new Date(now - ARGENTINA_OFFSET_MS).getUTCDay();
  return { open: isOpen(weekday > 0 && weekday < 6, '10:30:00', '17:00:00', now), source: 'estimated' };
}

export async function fetchSession(): Promise<Session> {
  try {
    const response = await fetch(BYMA_SESSION_URL, { method: 'POST', body: '{}', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' } });
    if (!response.ok) throw new Error(`BYMA answered HTTP ${response.status}.`);
    return parseSession(await response.json(), Date.now());
  } catch (error) {
    console.warn('BYMA session unavailable, using the usual schedule.', errorReason(error));
    return estimatedSession(Date.now());
  }
}
