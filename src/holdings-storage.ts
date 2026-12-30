import { acceptsBitcoinRate, getCostInputRules, holdingTypesFor, isEmptyHolding, redundantNumber } from './average-cost';
import type { Holding, HoldingNumber, HoldingType, PesoRate } from './average-cost';
import { getAmountInputRules } from './conversion';
import type { Market } from './market';
import { numericInputError } from './numeric-input';
import { isSplitUnit } from './splits';

export const MAX_HOLDINGS = 50;
export const MAX_NAME_LENGTH = 40;

/** Each version keeps its own list: number formats and available types differ. */
export function holdingsKey(market: Market): string {
  return `ibit-to-btc-holdings-${market}`;
}

/** Undefined for a purchase in dollars, null when the stored rate is damaged. */
function restorePesos(value: unknown, type: HoldingType, market: Market): PesoRate | undefined | null {
  if (value === undefined) return undefined;
  if (market !== 'ar' || !value || typeof value !== 'object') return null;
  const { dollar, bitcoin } = value as Record<string, unknown>;
  if (typeof dollar !== 'string' || typeof bitcoin !== 'string'
    || [dollar, bitcoin].some(rate => numericInputError(rate, getCostInputRules(market), true))) return null;
  return { dollar, bitcoin: dollar || !acceptsBitcoinRate(type) ? '' : bitcoin };
}

/** The three numbers if all of them could have been typed. */
function restoreNumbers(value: Record<string, unknown>, type: HoldingType, market: Market): Record<HoldingNumber, string> | null {
  // Lists saved before the total existed do not include it.
  const { quantity, price, paid = '' } = value;
  if (typeof quantity !== 'string' || typeof price !== 'string' || typeof paid !== 'string') return null;
  if (numericInputError(quantity, getAmountInputRules(type, market), true) || [price, paid].some(cost => numericInputError(cost, getCostInputRules(market), true))) return null;
  return { quantity, price, paid };
}

export function restoreHolding(value: unknown, market: Market): Holding | null {
  if (!value || typeof value !== 'object') return null;
  const { type, name, pesos: storedPesos, ccl, editedAt, splitChecked, beforeSplit } = value as Record<string, unknown>;
  const known = holdingTypesFor(market).find(candidate => candidate === type);
  if (!known || typeof name !== 'string') return null;
  const numbers = restoreNumbers(value as Record<string, unknown>, known, market);
  if (!numbers) return null;
  // Reading pesos as dollars would be worse than losing the row.
  const pesos = restorePesos(storedPesos, known, market);
  if (pesos === null) return null;
  const checked = splitChecked === true && isSplitUnit(known);
  const typed = checked && beforeSplit && typeof beforeSplit === 'object' ? restoreNumbers(beforeSplit as Record<string, unknown>, known, market) : null;
  const holding: Holding = { type: known, name: name.slice(0, MAX_NAME_LENGTH), ...numbers, ...pesos && { pesos },
    ...ccl === true && market === 'ar' && known === 'cedear' && !pesos && { ccl },
    ...typeof editedAt === 'string' && Number.isFinite(Date.parse(editedAt)) && { editedAt },
    ...checked && { splitChecked: true }, ...typed && { beforeSplit: typed } };
  const redundant = redundantNumber(holding, 'price');
  return redundant ? { ...holding, [redundant]: '' } : holding;
}

/** Stored data can be edited or come from another release, so only valid rows are restored. */
export function loadHoldings(market: Market): Holding[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(holdingsKey(market)) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.slice(0, MAX_HOLDINGS).flatMap(value => restoreHolding(value, market) ?? []);
  } catch { return []; }
}

/** Returns false when the browser does not allow saving. */
export function saveHoldings(market: Market, holdings: Holding[]): boolean {
  try {
    if (holdings.some(holding => holding.name || !isEmptyHolding(holding))) localStorage.setItem(holdingsKey(market), JSON.stringify(holdings));
    else localStorage.removeItem(holdingsKey(market));
    return true;
  } catch { return false; }
}
