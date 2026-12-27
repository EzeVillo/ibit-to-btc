import Decimal from 'decimal.js';
import { COST_DECIMAL_PLACES, dollarPrice, getCostInputRules, holdingNumbers, isEmptyHolding } from './average-cost';
import type { Holding, HoldingNumber } from './average-cost';
import { getAmountInputRules, inputAmount, inputDecimalPlaces } from './conversion';
import type { Market } from './market';
import { numericInputError } from './numeric-input';
import { isSplitUnit, possibleSplitBefore, splitFactor, splitsOf } from './splits';
import type { UnitSplit } from './splits';

/**
 * What is still in the units of before a split. A broker can update the quantity and not the average price, which then
 * also gives a wrong total. When both are old, their total is right.
 */
export type OldNumbers = 'price' | 'all';

/** The number as it would be typed, or nothing if its field would not accept it. */
function written(field: HoldingNumber, value: Decimal, { type }: Holding, market: Market): string {
  // Fractions of a CEDEAR are paid in cash.
  const text = field === 'quantity' ? inputAmount(value.toDecimalPlaces(inputDecimalPlaces(type, market), Decimal.ROUND_DOWN), type, market) : inputAmount(value, 'usd', market);
  const rules = field === 'quantity' ? getAmountInputRules(type, market) : getCostInputRules(market);
  return Number(text.replace(',', '.')) > 0 && !numericInputError(text, rules, true) ? text : '';
}

/** Moves the old numbers to today's units, where each unit became `factor`. */
export function updateNumbers(holding: Holding, market: Market, factor: Decimal, old: OldNumbers): Holding {
  const { units, price, paid } = holdingNumbers(holding, market);
  const next: Record<HoldingNumber, Decimal | null> = {
    quantity: units && (old === 'all' ? units.mul(factor) : units), price: price && price.div(factor), paid: paid && (old === 'all' ? paid : paid.div(factor)),
  };
  let fields = (['quantity', 'price', 'paid'] as const).filter(field => holding[field]);
  // A price with more decimals than its field accepts would lose precision, while the total paid says the same without it.
  if (holding.price && next.price && next.price.decimalPlaces() > COST_DECIMAL_PLACES && next.paid
    && next.quantity && (holding.quantity || next.quantity.decimalPlaces() <= inputDecimalPlaces(holding.type, market))) fields = ['quantity', 'paid'];
  const text = (field: HoldingNumber) => fields.includes(field) && next[field] ? written(field, next[field], holding, market) : '';
  return { ...holding, quantity: text('quantity'), price: text('price'), paid: text('paid') };
}

/** The purchase as it was typed. What was known about a split no longer applies to those numbers. */
export function asTyped({ splitChecked: _checked, beforeSplit, ...holding }: Holding): Holding {
  return { ...holding, ...beforeSplit };
}

/** Accepts the numbers of `next`, remembering the typed ones if they are others. */
export function checkedHolding(typed: Holding, next: Holding, time = Date.now()): Holding {
  const { quantity, price, paid } = typed;
  const changed = quantity !== next.quantity || price !== next.price || paid !== next.paid;
  return { ...next, editedAt: new Date(time).toISOString(), splitChecked: true, ...changed && { beforeSplit: { quantity, price, paid } } };
}

export interface UpdatedHolding { index: number; before: Holding; after: Holding; splits: UnitSplit[] }

/** Purchases typed before a split, moved to today's units. Those typed later are not touched: they may be right. */
export function updateHoldings(holdings: Holding[], market: Market, time = Date.now()): { holdings: Holding[]; updated: UpdatedHolding[] } {
  const updated = holdings.flatMap((holding, index): UpdatedHolding[] => {
    const { beforeSplit: _typed, splitChecked, ...before } = holding;
    if (!isSplitUnit(before.type) || !before.editedAt || isEmptyHolding(before)) return [];
    const typedAt = Date.parse(before.editedAt);
    const splits = splitsOf(before.type, time).filter(({ startsAt }) => startsAt > typedAt);
    if (!splits.length) return [];
    // If it was still waiting for an answer about an earlier split, it needs it all the same.
    const price = dollarPrice(before, market);
    const doubtful = !splitChecked && price && possibleSplitBefore(price, splitsOf(before.type, typedAt)) >= 0;
    const numbers = updateNumbers(before, market, splitFactor(splits), 'all');
    const after = doubtful ? { ...numbers, editedAt: new Date(time).toISOString() } : checkedHolding(before, numbers, time);
    return [{ index, before, after, splits }];
  });
  return { updated, holdings: updated.length ? holdings.map((holding, index) => updated.find(item => item.index === index)?.after ?? holding) : holdings };
}
