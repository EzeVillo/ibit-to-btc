import Decimal from 'decimal.js';
import { formatChange } from './average-cost-ui';
import { formatAmount, getAmountInputRules, inputAmount, MAX_AMOUNT, parseAmount } from './conversion';
import { translator } from './i18n';
import type { Market } from './market';
import type { MarketPrices } from './market-prices';
import { bindNumericInput } from './numeric-input';
import { examplePrice, REFERENCE_PRICES, targetRatios } from './price-target';
import type { TargetRatios } from './price-target';
import type { AnyRates } from './rates';
import { createTransientFeedback } from './transient-feedback';

const ANNOUNCEMENT_DELAY_MS = 450;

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
      ${market === 'ar' ? `<div id="target-compare" class="target-compare" hidden>
        <h3 id="target-compare-title">${t('targetCompareTitle')}</h3>
        <table class="target-table" aria-labelledby="target-compare-title"><thead><tr><td></td><th scope="col">${t('targetCompareToday')}</th><th scope="col">${t('targetCompareTarget')}</th></tr></thead><tbody id="target-compare-rows"></tbody></table>
      </div>` : ''}
      <p class="cost-help">${t(market === 'ar' ? 'targetNoteAr' : 'targetNoteGlobal')}</p>${market === 'ar' ? `
      <p class="cost-help">${t('targetBreakEven')}</p>` : ''}
      <div id="target-announcement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
    </section>
    <section class="average-cost-result" aria-labelledby="target-table-title">
      <h2 id="target-table-title">${t('targetTableTitle')}</h2>
      <table class="target-table"><thead><tr><th scope="col">Bitcoin</th>${market === 'ar' ? '<th scope="col">CEDEAR (MEP)</th>' : ''}<th scope="col">IBIT</th></tr></thead><tbody id="target-table"></tbody></table>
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
  let example = '';
  let announcementTimer: ReturnType<typeof setTimeout> | undefined;

  function sourceValue(): Decimal | null {
    // An unfinished number counts as missing while it is being typed.
    try { const value = parseAmount(inputs[source].value, 'usd', market); return value?.gt(0) ? value : null; } catch { return null; }
  }

  function resultText(prices: Record<Field, Decimal>): string {
    const result = t(market === 'ar' ? 'targetResultAr' : 'targetResultGlobal', { bitcoin: usd(prices.bitcoin), unit: usd(prices.unit) });
    if (!ratios?.today) return result;
    const change = prices.unit.div(ratios.today).minus(1);
    // At today's price there is no change to report.
    if (change.abs().lt('0.0001')) return result;
    return `${result} ${t('targetChange', { change: formatChange(change, market), today: usd(ratios.today) })}`;
  }

  /** What the CEDEAR costs next to the Bitcoin it represents, today and at the target. */
  function renderComparison(price: Decimal | null): void {
    if (market !== 'ar') return;
    const { today, represented } = ratios ?? {};
    element('target-compare').hidden = !today || !represented;
    if (!today || !represented) return;
    // The difference is assumed to stay, so both columns grow in the same proportion.
    const growth = price?.div(today);
    const difference = formatChange(today.div(represented).minus(1), market);
    const rows = [
      [t('targetComparePrice'), usd(today), price ? usd(price) : '—'],
      [t('targetCompareValue'), usd(represented), growth ? usd(represented.mul(growth)) : '—'],
      [t('targetCompareDifference'), difference, growth ? difference : '—'],
    ];
    element('target-compare-rows').innerHTML = rows.map(([label, ...values]) => `<tr><th scope="row">${label}</th>${values.map(value => `<td>${value}</td>`).join('')}</tr>`).join('');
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
    renderComparison(value && other && (source === 'bitcoin' ? other : value));
    element('target-result').textContent = result || t(!ratios ? 'targetWait' : ratio ? 'targetEnter' : 'targetUnavailable');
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
        cell.textContent = !ratio ? '—' : index ? usd(ratio.mul(price)) : formatAmount(new Decimal(price), 'cedear', market).text;
        return cell;
      }));
      return row;
    }));
  }

  function updateExample({ bitcoin }: MarketPrices): void {
    // Leave the field alone once it has been typed in, even if that number is not accepted yet.
    if (edited || inputs.bitcoin.value !== example) return;
    // Without a Bitcoin price, keep the current example, or wait for one if nothing can be calculated yet.
    if (!bitcoin && (example || !ratios?.unit)) return;
    const next = String(examplePrice(bitcoin?.usd ?? null));
    if (next === example) return;
    inputs.bitcoin.value = example = next;
    guards.bitcoin.sync();
  }

  const bind = (field: Field) => bindNumericInput(inputs[field], {
    rules: () => getAmountInputRules('usd', market),
    onReject: feedback.show,
    onAccept: () => { source = field; edited = true; feedback.hide(); render(); },
  });
  const guards: Record<Field, ReturnType<typeof bindNumericInput>> = { bitcoin: bind('bitcoin'), unit: bind('unit') };
  render();
  return { update(rates: AnyRates, prices: MarketPrices) { ratios = targetRatios(rates, prices); updateExample(prices); render(); renderTable(); } };
}
