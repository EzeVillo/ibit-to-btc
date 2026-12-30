import Decimal from 'decimal.js';
import { approximately, calculateAverageCost, formatCost } from './average-cost';
import type { AverageCostView } from './average-cost';
import { describeGain, formatChange } from './average-cost-ui';
import { formatAmount, getAmountInputRules, inputAmount, MAX_AMOUNT, parseAmount } from './conversion';
import { updateHoldings } from './holding-splits';
import { holdingsKey, loadHoldings } from './holdings-storage';
import { translator } from './i18n';
import type { Market } from './market';
import { NO_PRICES, pricesAt } from './market-prices';
import type { MarketPrices } from './market-prices';
import { bindNumericInput } from './numeric-input';
import { pagePath } from './page';
import { breakEvenPrice, examplePrice, REFERENCE_PRICES, targetRatios } from './price-target';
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
      <div id="target-holdings" class="target-compare" hidden>
        <h3>${t('targetHoldingsTitle')}</h3>
        <dl class="cost-totals"><div id="target-holdings-value-row"><dt>${t('targetHoldingsValue')}</dt><dd id="target-holdings-value"></dd></div><div class="gain-row"><dt id="target-holdings-gain-label"></dt><dd id="target-holdings-gain"></dd></div><div><dt>${t('targetHoldingsBreakEven')}</dt><dd id="target-holdings-break-even"></dd></div></dl>
        <p class="cost-help"><span id="target-holdings-note"></span> <a href="${pagePath('average', market)}">${t('targetHoldingsLink')}</a></p>
      </div>
      <div id="target-holdings-empty" class="target-compare" hidden>
        <h3>${t('targetHoldingsTitle')}</h3>
        <p class="target-invitation"><span id="target-holdings-empty-text"></span> <a id="target-holdings-empty-link" href="${pagePath('average', market)}"></a></p>
      </div>
      <p id="target-holdings-check" class="cost-omitted" hidden>${t('targetHoldingsCheck')} <a id="target-holdings-check-link" href="${pagePath('average', market)}">${t('targetHoldingsLink')}</a></p>
      ${market === 'ar' ? `<div id="target-compare" class="target-compare" hidden>
        <h3 id="target-compare-title">${t('targetCompareTitle')}</h3>
        <table class="target-table" aria-labelledby="target-compare-title"><thead><tr><td></td><th scope="col">${t('targetCompareLast')}</th><th scope="col">${t('targetCompareTarget')}</th></tr></thead><tbody id="target-compare-rows"></tbody></table>
      </div>` : ''}
      <p class="cost-help">${t(market === 'ar' ? 'targetNoteAr' : 'targetNoteGlobal')}</p>${market === 'ar' ? `
      <p id="target-break-even" class="cost-help">${t('targetBreakEven')}</p>` : ''}
      <div id="target-announcement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
    </section>
    <section class="average-cost-result" aria-labelledby="target-table-title">
      <h2 id="target-table-title">${t('targetTableTitle')}</h2>
      <table class="target-table"><thead><tr><th scope="col">Bitcoin</th>${market === 'ar' ? '<th scope="col">CEDEAR (MEP)</th>' : ''}<th scope="col">IBIT</th></tr></thead><tbody id="target-table"></tbody></table>
      <p class="cost-result-unit">${t('targetTableUnit')}</p>
    </section>
  </div>`;
}

interface PriceTargetEvents {
  onCalculate?: () => void;
  /** The purchases changed in another tab, so other quotes may be needed. */
  onHoldingsChange?: () => void;
}

export function createPriceTargetUI(root: HTMLElement, market: Market, events: PriceTargetEvents = {}) {
  const t = translator(market);
  const element = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const inputs: Record<Field, HTMLInputElement> = { bitcoin: element('target-bitcoin'), unit: element('target-unit') };
  const feedback = createTransientFeedback(element('target-feedback'));
  const usd = (value: Decimal) => formatAmount(value, 'usd', market).text;
  /** The field typed last; the other one follows from it. */
  let source: Field = 'bitcoin';
  let ratios: TargetRatios | null = null;
  let rates: AnyRates | null = null;
  let prices = NO_PRICES;
  /** Only the average-cost page saves the conversion after a split, because it is the one that shows it. */
  const currentHoldings = () => updateHoldings(loadHoldings(market), market).holdings;
  let holdings = currentHoldings();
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
    // IBIT is estimated with the current Bitcoin price, while the CEDEAR keeps its last one.
    return `${result} ${market === 'ar' ? t('targetChangeLast', { change: formatChange(change, market), last: usd(ratios.today) }) : t('targetChange', { change: formatChange(change, market), today: usd(ratios.today) })}`;
  }

  /** What the CEDEAR costs next to the Bitcoin it represents, at its last price and at the target. */
  function renderComparison(price: Decimal | null): void {
    if (market !== 'ar') return;
    const { today, bitcoin, represented } = ratios ?? {};
    element('target-compare').hidden = !today || !bitcoin || !represented;
    if (!today || !bitcoin || !represented) return;
    // The difference is assumed to stay, so both columns grow in the same proportion.
    const growth = price?.div(today);
    const difference = formatChange(today.div(represented).minus(1), market);
    const rows = [
      ['Bitcoin', usd(bitcoin), growth ? usd(bitcoin.mul(growth)) : '—'],
      [t('targetComparePrice'), usd(today), price ? usd(price) : '—'],
      [t('targetCompareValue'), usd(represented), growth ? usd(represented.mul(growth)) : '—'],
      [t('targetCompareDifference'), difference, growth ? difference : '—'],
    ];
    element('target-compare-rows').innerHTML = rows.map(([label, ...values]) => `<tr><th scope="row">${label}</th>${values.map(value => `<td>${value}</td>`).join('')}</tr>`).join('');
  }

  /** What the purchases saved in the average-cost page would be worth. Returns the text to announce. */
  function renderHoldings(bitcoin: Decimal | null): string {
    const valueAt = (at: MarketPrices): AverageCostView => calculateAverageCost(holdings, rates, market, at);
    const today = valueAt(prices);
    const shown = Boolean(today.change && prices.bitcoin);
    element('target-holdings').hidden = !shown;
    const toCheck = today.rows.filter(row => row.status === 'checkSplit').length;
    element('target-holdings-check').hidden = !toCheck;
    // The block above already has the same link.
    element('target-holdings-check-link').hidden = shown;
    const none = today.rows.every(row => row.status === 'empty');
    // Without a quote there is no gain either, but then the purchases have nothing to complete.
    const unfinished = !none && Boolean(rates) && !today.costPerBtc && !toCheck;
    element('target-holdings-empty').hidden = !none && !unfinished;
    element('target-holdings-empty-text').textContent = t(none ? 'targetHoldingsEmpty' : 'targetHoldingsUnfinished');
    element('target-holdings-empty-link').textContent = t(none ? 'targetHoldingsAdd' : 'targetHoldingsLink');
    // The purchases already answer what that text explains how to find out.
    if (market === 'ar') element('target-break-even').hidden = shown;
    if (!today.change || !prices.bitcoin) return '';
    // Everything has to be valued with the same Bitcoin price, and the last price of the CEDEAR can be from another one.
    const current = valueAt(pricesAt(prices.bitcoin.usd, prices));
    const breakEven = formatCost(breakEvenPrice(current.change!, prices.bitcoin.usd), market);
    element('target-holdings-break-even').textContent = approximately(`USD ${breakEven.text}`, breakEven);
    element('target-holdings-note').textContent = [t('targetHoldingsNote'), ...today.omitted > toCheck ? [t('targetHoldingsOmitted', { count: today.omitted - toCheck })] : []].join(' ');
    const target = bitcoin && valueAt(pricesAt(bitcoin, prices));
    const gain = target && describeGain(target, market);
    const value = target?.value && formatCost(target.value, market);
    // A single purchase without its quantity only has a percentage.
    element('target-holdings-value-row').hidden = !today.value;
    element('target-holdings-value').textContent = value ? approximately(`USD ${value.text}`, value) : '—';
    element('target-holdings-gain-label').textContent = gain?.label ?? t('gain');
    element('target-holdings-gain').textContent = gain?.text ?? '—';
    element('target-holdings-gain').className = gain?.className ?? '';
    return gain ? ` ${t('targetHoldingsTitle')}: ${gain.label} ${gain.text}.` : '';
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
    const holdingsText = renderHoldings(source === 'bitcoin' ? value : other);
    element('target-result').textContent = result || t(!ratios ? 'targetWait' : ratio ? 'targetEnter' : 'targetUnavailable');
    clearTimeout(announcementTimer);
    announcementTimer = setTimeout(() => { element('target-announcement').textContent = edited && result ? result + holdingsText : ''; }, ANNOUNCEMENT_DELAY_MS);
    // The initial example and automatic refreshes are not a use.
    if (edited && result) events.onCalculate?.();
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
  function reloadHoldings(): void { holdings = currentHoldings(); render(); events.onHoldingsChange?.(); }
  // Purchases edited in another tab, or before coming back here with the browser's Back button.
  window.addEventListener('storage', event => { if (event.key === holdingsKey(market) || event.key === null) reloadHoldings(); });
  window.addEventListener('pageshow', event => { if (event.persisted) reloadHoldings(); });
  render();
  return {
    usesCcl: () => holdings.some(({ ccl }) => ccl),
    update(newRates: AnyRates, newPrices: MarketPrices) {
      holdings = currentHoldings();
      rates = newRates; prices = newPrices; ratios = targetRatios(rates, prices);
      updateExample(prices); render(); renderTable();
    },
  };
}
