import Decimal from 'decimal.js';
import { formatChange } from './average-cost-ui';
import { formatAmount, getAmountInputRules, inputAmount, MAX_AMOUNT, parseAmount } from './conversion';
import { translator } from './i18n';
import type { Market } from './market';
import type { MarketPrices } from './market-prices';
import { bindNumericInput } from './numeric-input';
import { REFERENCE_PRICES, targetRatios } from './price-target';
import type { TargetRatios } from './price-target';
import type { AnyRates } from './rates';
import { createTransientFeedback } from './transient-feedback';

const ANNOUNCEMENT_DELAY_MS = 450;
const INITIAL_BITCOIN_PRICE = '100000';

type Field = 'bitcoin' | 'unit';

export function priceTargetMarkup(market: Market): string {
  const t = translator(market);
  const field = (name: Field, label: string) => `<div class="cost-field"><label for="target-${name}">${label}</label><input id="target-${name}" class="number-input" type="text" autocomplete="off" spellcheck="false" aria-describedby="target-help target-feedback" /></div>`;
  return `<div class="average-cost">
    <section class="target-panel" aria-labelledby="target-title">
      <h2 id="target-title">${t('targetTitle')}</h2>
      <p id="target-help" class="cost-help">${t('targetHelp')}</p>
      <div class="target-fields">${field('bitcoin', t('targetBitcoin'))}${field('unit', t(market === 'ar' ? 'targetUnitAr' : 'targetUnitGlobal'))}</div>
      <p id="target-feedback" class="input-format-feedback" role="status" hidden></p>
      <p id="target-result" class="target-result"></p>
      <p class="cost-help">${t(market === 'ar' ? 'targetNoteAr' : 'targetNoteGlobal')}</p>${market === 'ar' ? `
      <p id="target-market" class="cost-help"></p>` : ''}
      <div id="target-announcement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
    </section>
    <section class="average-cost-result" aria-labelledby="target-table-title">
      <h2 id="target-table-title">${t('targetTableTitle')}</h2>
      <table class="target-table"><thead><tr><th scope="col">Bitcoin</th>${market === 'ar' ? '<th scope="col">CEDEAR</th>' : ''}<th scope="col">IBIT</th></tr></thead><tbody id="target-table"></tbody></table>
      <p class="cost-result-unit">${t('targetTableUnit')}</p>
    </section>
  </div>`;
}

export function createPriceTargetUI(root: HTMLElement, market: Market, onCalculate?: () => void) {
  const t = translator(market);
  const element = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const inputs: Record<Field, HTMLInputElement> = { bitcoin: element('target-bitcoin'), unit: element('target-unit') };
  const feedback = createTransientFeedback(element('target-feedback'));
  const usd = (value: Decimal) => formatAmount(value, 'usd', market).text;
  /** The field typed last; the other one follows from it. */
  let source: Field = 'bitcoin';
  let ratios: TargetRatios | null = null;
  let edited = false;
  let announcementTimer: ReturnType<typeof setTimeout> | undefined;

  function sourceValue(): Decimal | null {
    // An unfinished number counts as missing while it is being typed.
    try { const value = parseAmount(inputs[source].value, 'usd', market); return value?.gt(0) ? value : null; } catch { return null; }
  }

  function resultText(prices: Record<Field, Decimal>): string {
    const result = t(market === 'ar' ? 'targetResultAr' : 'targetResultGlobal', { bitcoin: usd(prices.bitcoin), unit: usd(prices.unit) });
    if (!ratios?.bitcoin) return result;
    const change = formatChange(prices.bitcoin.div(ratios.bitcoin).minus(1), market);
    // The CEDEAR has its own market price, so the change refers to Bitcoin.
    const today = market === 'ar' ? t('targetChangeAr', { change, today: usd(ratios.bitcoin) }) : t('targetChange', { change, today: usd(ratios.bitcoin.mul(ratios.unit)) });
    return `${result} ${today}`;
  }

  function renderMarketPrice(): void {
    if (market !== 'ar') return;
    element('target-market').textContent = ratios?.bitcoin && ratios.cedear ? t('targetMarketAr', { price: usd(ratios.cedear), value: usd(ratios.bitcoin.mul(ratios.unit)) }) : '';
  }

  function render(): void {
    const target: Field = source === 'bitcoin' ? 'unit' : 'bitcoin';
    const value = sourceValue();
    const ratio = ratios?.unit;
    const other = value && ratio ? (source === 'bitcoin' ? value.mul(ratio) : value.div(ratio)) : null;
    // A longer number could not be edited, because it would exceed what the field accepts.
    inputs[target].value = other?.lte(MAX_AMOUNT) ? inputAmount(other, 'usd', market) : '';
    inputs[target].classList.add('calculated'); inputs[source].classList.remove('calculated');
    guards[target].sync();
    const result = value && other ? resultText(source === 'bitcoin' ? { bitcoin: value, unit: other } : { bitcoin: other, unit: value }) : '';
    element('target-result').textContent = result || t(ratios ? 'targetEnter' : 'targetWait');
    clearTimeout(announcementTimer);
    announcementTimer = setTimeout(() => { element('target-announcement').textContent = edited ? result : ''; }, ANNOUNCEMENT_DELAY_MS);
    // The initial example and automatic refreshes are not a use.
    if (edited && result) onCalculate?.();
  }

  function renderTable(): void {
    if (!ratios) return;
    const columns = [new Decimal(1), ...market === 'ar' ? [ratios.unit] : [], ratios.ibit];
    element('target-table').replaceChildren(...REFERENCE_PRICES.map(price => {
      const row = document.createElement('tr');
      row.append(...columns.map((ratio, index) => {
        const cell = document.createElement(index ? 'td' : 'th');
        if (cell instanceof HTMLTableCellElement && !index) cell.scope = 'row';
        // Whole reference prices do not need cents.
        cell.textContent = index ? usd(ratio.mul(price)) : formatAmount(new Decimal(price), 'cedear', market).text;
        return cell;
      }));
      return row;
    }));
  }

  const bind = (field: Field) => bindNumericInput(inputs[field], {
    rules: () => getAmountInputRules('usd', market),
    onReject: feedback.show,
    onAccept: () => { source = field; edited = true; feedback.hide(); render(); },
  });
  inputs.bitcoin.value = INITIAL_BITCOIN_PRICE;
  const guards: Record<Field, ReturnType<typeof bindNumericInput>> = { bitcoin: bind('bitcoin'), unit: bind('unit') };
  render();
  return { update(rates: AnyRates, prices: MarketPrices) { ratios = targetRatios(rates, prices); render(); renderMarketPrice(); renderTable(); } };
}
