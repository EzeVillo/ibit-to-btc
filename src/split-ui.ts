import type Decimal from 'decimal.js';
import { approximately, dollarPrice, formatCost, holdingNumbers } from './average-cost';
import type { Holding } from './average-cost';
import { formatAmount } from './conversion';
import { asTyped, checkedHolding, updateNumbers } from './holding-splits';
import type { OldNumbers, UpdatedHolding } from './holding-splits';
import { translator } from './i18n';
import type { MessageKey } from './i18n';
import { localeFor } from './market';
import type { Market } from './market';
import { reportDateLabel } from './rates-feedback';
import { isSplitUnit, possibleSplitBefore, splitFactor, splitsOf } from './splits';
import type { SplitUnit, UnitSplit } from './splits';

function unitName(unit: SplitUnit, count: Decimal | number, market: Market): string {
  const one = Number(count) === 1;
  return translator(market)(unit === 'cedear' ? (one ? 'splitCedear' : 'splitCedears') : one ? 'splitShare' : 'splitShares');
}

function money(value: Decimal, { pesos }: Holding, market: Market): string {
  const cost = formatCost(value, market);
  return approximately(`${pesos ? '$' : 'USD '}${cost.text}`, cost);
}

/** "200 CEDEAR a USD 1,50", or only the price if the quantity was not typed. */
function describeNumbers(holding: Holding, market: Market): string {
  const t = translator(market);
  const { units, price, paid } = holdingNumbers(holding, market);
  const unit = holding.type as SplitUnit;
  const quantity = units && `${formatAmount(units, unit, market).text} ${unitName(unit, units, market)}`;
  if (price) return quantity ? t('splitQuantityPrice', { quantity, price: money(price, holding, market) }) : t('splitUnitPrice', { price: money(price, holding, market), unit: unitName(unit, 1, market) });
  return quantity ?? (paid ? money(paid, holding, market) : '');
}

export function updatedMessage(updated: UpdatedHolding[], market: Market): string {
  const t = translator(market);
  const dates = [...new Set(updated.flatMap(({ splits }) => splits.map(split => split.date)))].sort().map(date => reportDateLabel(date, market));
  const split = t(dates.length > 1 ? 'splitDates' : 'splitDate', { date: new Intl.ListFormat(localeFor(market)).format(dates) });
  if (updated.length > 1) return t('splitUpdatedMany', { count: updated.length, split });
  const [{ before, after }] = updated;
  return t('splitUpdatedOne', { split, before: describeNumbers(before, market), after: describeNumbers(after, market) });
}

/**
 * Asks how much was paid instead of whether the broker adjusted the average price: most people know the first and not the
 * second. It opens on its own when the price may be old, and from a link when only the person can know.
 */
export function createSplitPanel(box: HTMLElement, id: string, market: Market, onChoose: (next: Holding) => void) {
  const t = translator(market);
  let opened = false;
  /** Date of the split that the old numbers come from; until one is chosen, the last possible one. */
  let chosenDate = '';
  /** As it was typed: choosing again must not adjust it twice. */
  let holding: Holding | null = null;
  let splits: UnitSplit[] = [];
  let asked = false;
  let checked = false;
  let markup = '';

  function selectedSplit(current: Holding): number {
    const chosen = splits.findIndex(({ date }) => date === chosenDate);
    if (chosen >= 0) return chosen;
    const price = dollarPrice(current, market);
    const possible = price ? possibleSplitBefore(price, splits) : -1;
    return possible >= 0 ? possible : splits.length - 1;
  }

  const candidate = (current: Holding, old: OldNumbers | null): Holding =>
    old ? updateNumbers(current, market, splitFactor(splits.slice(selectedSplit(current))), old) : current;

  function choiceMarkup(current: Holding, old: OldNumbers | null): string {
    const { units, price, paid } = holdingNumbers(candidate(current, old), market);
    if (!price) return '';
    const unit = current.type as SplitUnit;
    const text = units && paid ? t('splitChoice', { quantity: formatAmount(units, unit, market).text, unit: unitName(unit, units, market), paid: money(paid, current, market) })
      : t('splitChoicePrice', { price: money(price, current, market), unit: unitName(unit, 1, market) });
    return `<button type="button" class="split-choice" data-choice="${old ?? 'current'}"><span>${text}</span><small>${t(!old ? 'splitCurrent' : old === 'price' ? 'splitOldPrice' : 'splitOldAll')}</small></button>`;
  }

  function questionMarkup(current: Holding): string {
    const selected = selectedSplit(current);
    const unit = current.type as SplitUnit;
    // Numbers from before one split miss the later ones too.
    const happened = splits.slice(selected).map(({ date, from, to }) =>
      t(from === 1 ? 'splitHappenedEach' : 'splitHappened', { date: reportDateLabel(date, market), from, to, unit: unitName(unit, from, market) })).join(' ');
    const which = splits.length > 1 ? `<div class="cost-field"><label for="${id}-split">${t('splitWhich')}</label><select id="${id}-split" data-field="split">${splits.map((split, index) => `<option value="${split.date}"${index === selected ? ' selected' : ''}>${reportDateLabel(split.date, market)}</option>`).reverse().join('')}</select></div>` : '';
    // Without a quantity there is no total to tell the two old cases apart.
    const choices: Array<OldNumbers | null> = holdingNumbers(current, market).units ? [null, 'price', 'all'] : [null, 'price'];
    return `<div role="group" aria-labelledby="${id}-split-title"><p id="${id}-split-title" class="split-title">${t('splitTitle')}</p><p class="cost-help">${happened} ${t('splitBrokers')}</p>${which}${choices.map(old => choiceMarkup(current, old)).join('')}</div>`;
  }

  function render(next: Holding, asking: boolean): void {
    holding = asTyped(next); asked = asking; checked = !!next.splitChecked;
    splits = isSplitUnit(next.type) ? splitsOf(next.type) : [];
    box.hidden = !splits.length || !holdingNumbers(next, market).price;
    show();
  }

  function show(): void {
    const open = (label: MessageKey) => `<button type="button" class="link-button" data-open>${t(label)}</button>`;
    const content = box.hidden || !holding ? '' : asked || opened ? questionMarkup(holding)
      : checked ? `<p class="cost-help">${t('splitChecked')} ${open('splitChange')}</p>` : open('splitOpen');
    // An automatic refresh must not take the focus away.
    if (content === markup) return;
    box.innerHTML = markup = content;
  }

  box.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button || !holding) return;
    if ('open' in button.dataset) { opened = true; show(); box.querySelector<HTMLElement>('select, .split-choice')!.focus(); return; }
    const old = button.dataset.choice === 'price' || button.dataset.choice === 'all' ? button.dataset.choice : null;
    onChoose(checkedHolding(holding, candidate(holding, old)));
  });
  box.addEventListener('change', event => {
    if (!holding) return;
    chosenDate = (event.target as HTMLSelectElement).value;
    show(); box.querySelector('select')!.focus();
  });
  return { render, focus: () => box.querySelector<HTMLElement>('button')?.focus() };
}
