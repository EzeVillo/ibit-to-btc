import Decimal from 'decimal.js';
import type { Rates } from '../src/rates.ts';
import { cedearRatioAt, parseRatio } from '../src/splits.ts';

/**
 * IBIT CEDEAR ratio (CEDEARs:shares), kept by hand in src/split-events.ts: Comafi's site answers automated requests with a CAPTCHA.
 * scripts/check-cedear-ratio.mjs compares it with closing prices on weekdays.
 */
export function manualCedearRatio(ratio = cedearRatioAt()): Pick<Rates, 'cedearRatio' | 'cedearsPerShare'> {
  const [cedears, shares] = parseRatio(ratio);
  return { cedearRatio: ratio, cedearsPerShare: new Decimal(cedears).div(shares).toFixed() };
}
