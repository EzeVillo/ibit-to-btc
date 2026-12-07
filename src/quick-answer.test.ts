import { describe, expect, it } from 'vitest';
import { GLOBAL_SOURCES, SOURCES } from './rates';
import type { GlobalRates, Rates } from './rates';
import { quickAnswer } from './quick-answer';

const globalRates: GlobalRates = {
  market: 'global', asOf: '2026-10-05', fetchedAt: '2026-10-06T17:00:00Z', holdingsBtc: '56', sharesOutstanding: '100000',
  ibitUsd: null, quoteStatus: 'unavailable', sources: GLOBAL_SOURCES,
};
const arRates: Rates = {
  asOf: '2026-10-05', fetchedAt: '2026-10-06T17:00:00Z',
  holdingsBtc: '56', sharesOutstanding: '100000', cedearsPerShare: '10', cedearRatio: '10:1',
  cedearUsd: null, cedearUsdCcl: null, cedearArs: null, sources: SOURCES,
};

describe('answer to the page heading', () => {
  it('states shares per Bitcoin and BTC per share from the report, without needing a USD quote', () => {
    // 56 BTC / 100,000 shares = 0.00056 BTC per share, so 1 BTC = 1,785.714... shares.
    expect(quickAnswer(globalRates, 'global', 'Oct 5, 2026')).toBe(
      'According to the iShares report of Oct 5, 2026, 1 Bitcoin equals about 1,785.71 IBIT shares, and each share represents 0.00056000 BTC.');
  });
  it('answers in CEDEARs for Argentina, applying the Comafi ratio and local number format', () => {
    // 10 CEDEARs per share: 0.000056 BTC per CEDEAR, so 1 BTC = 17,857.14... CEDEARs.
    expect(quickAnswer(arRates, 'ar', '5 oct 2026')).toBe(
      'Según el informe de iShares del 5 oct 2026 y el ratio de Comafi, 1 Bitcoin equivale a unos 17.857,14 CEDEAR de IBIT y cada CEDEAR representa 0.00005600 BTC.');
  });
  it('follows the report: fewer BTC per share means more shares per Bitcoin', () => {
    const later = { ...globalRates, holdingsBtc: '50' };
    expect(quickAnswer(later, 'global', 'Nov 5, 2026')).toContain('1 Bitcoin equals about 2,000 IBIT shares');
  });
});
