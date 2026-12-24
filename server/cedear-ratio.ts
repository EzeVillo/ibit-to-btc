import Decimal from 'decimal.js';
import type { Rates } from '../src/rates.ts';

/**
 * IBIT CEDEAR ratio (CEDEARs:shares), kept by hand: Comafi's site answers automated requests with a CAPTCHA.
 * Edit it only when it changes (scripts/check-cedear-ratio.mjs compares it with closing prices on weekdays), then deploy the refresh Worker (docs/gateway-deployment.md).
 */
export const CEDEAR_RATIO = '10:1';

export function manualCedearRatio(ratio = CEDEAR_RATIO): Pick<Rates, 'cedearRatio' | 'cedearsPerShare'> {
  const match = /^([1-9]\d*):([1-9]\d*)$/.exec(ratio);
  if (!match) throw new Error('El ratio del CEDEAR no es válido.');
  return { cedearRatio: ratio, cedearsPerShare: new Decimal(match[1]).div(match[2]).toFixed() };
}
