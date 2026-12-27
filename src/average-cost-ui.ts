import type Decimal from 'decimal.js';
import { acceptsBitcoinRate, approximately, calculateAverageCost, COST_DECIMAL_PLACES, defaultHoldingType, formatCost, getCostInputRules, holdingTypesFor, isEmptyHolding, redundantNumber } from './average-cost';
import type { AverageCostView, Holding, HoldingNumber, HoldingType, HoldingView, PesoRate, RateNumber } from './average-cost';
import { AMOUNT_DECIMAL_PLACES, formatAmount, getAmountInputRules, inputDecimalPlaces } from './conversion';
import { updateHoldings } from './holding-splits';
import { holdingsKey, loadHoldings, MAX_HOLDINGS, MAX_NAME_LENGTH, saveHoldings } from './holdings-storage';
import { translator } from './i18n';
import { icon } from './icons';
import { decimalSeparator } from './market';
import type { Market } from './market';
import { bindNumericInput, numericInputError } from './numeric-input';
import type { NumericInputRules } from './numeric-input';
import { bitcoinMove, NO_PRICES, pricesAt } from './market-prices';
import type { MarketPrices } from './market-prices';
import type { AnyRates } from './rates';
import { reportDateLabel, timestampLabel } from './rates-feedback';
import { createSplitPanel, updatedMessage } from './split-ui';
import { createTransientFeedback } from './transient-feedback';

const ANNOUNCEMENT_DELAY_MS = 450;
/** With the stock market open, Bitcoin rarely gets this far from the last price of the CEDEAR. */
const NOTABLE_BITCOIN_MOVE = '0.01';

export function averageCostMarkup(market: Market): string {
  const t = translator(market);
  return `<div class="average-cost">
    <section class="holdings-panel" aria-labelledby="holdings-title">
      <div class="average-cost-title-row"><h2 id="holdings-title">${t('holdingsTitle')}</h2><button id="holdings-clear" class="text-button" type="button">${t('holdingsClear')}</button></div>
      <p class="cost-help">${t(market === 'ar' ? 'holdingsHelpAr' : 'holdingsHelpGlobal')}</p>${market === 'ar' ? `
      <p class="cost-help">${t('holdingsDollars')}</p>` : ''}
      <div class="split-notice" hidden><p id="split-notice-text" class="cost-help" role="status"></p><button id="split-undo" class="link-button" type="button">${t('undo')}</button></div>
      <div id="holdings"></div>
      <div class="undo-notice"><span id="holdings-undo-text" role="status"></span><button id="holdings-undo" class="link-button" type="button" hidden>${t('undo')}</button></div>
      <button id="holding-add" class="add-holding" type="button">${icon('plus')}<span>${t('holdingAdd')}</span></button>
      <div class="holdings-storage"><p id="holdings-saved" class="cost-help">${t('holdingsSaved')}</p><button id="holdings-export" class="link-button" type="button">${t('holdingsExport')}</button></div>
    </section>
    <section class="average-cost-result" aria-labelledby="cost-result-title">
      <h2 id="cost-result-title">${t('averageResultTitle')}</h2>
      <div class="average-cost-value"><span id="cost-approximation" class="approximation" aria-label="${t('approximately')}" hidden>≈</span><output id="cost-per-btc">—</output></div>
      <p class="cost-result-unit">${t('costResultUnit', { currency: 'USD' })}</p>${market === 'ar' ? `
      <div id="cost-today" class="cost-today" hidden><p id="cost-today-value"></p><p class="cost-help">${t('costTodayHelp')}</p></div>` : ''}
      <dl id="cost-totals" class="cost-totals" hidden><div><dt>${t('totalBtc')}</dt><dd id="total-btc"></dd></div><div><dt>${t('totalPaid')}</dt><dd id="total-paid"></dd></div></dl>
      <div id="cost-currencies" class="cost-currencies" hidden><h3>${t('currenciesTitle')}</h3><dl id="cost-currencies-list" class="cost-totals"></dl></div>
      <div id="gain" class="gain" hidden>
        <dl class="cost-totals"><div id="value-row"><dt>${t('valueToday')}</dt><dd id="value-today"></dd></div><div class="gain-row"><dt id="gain-label"></dt><dd id="gain-value"></dd></div></dl>
        <p id="gain-note" class="cost-help"></p>
        <p id="gain-moved" class="gain-moved" hidden></p>
      </div>
      <p id="cost-omitted" class="cost-omitted" hidden></p>
      <p id="cost-result-note" class="cost-help"></p>
      <div id="cost-announcement" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>
    </section>
  </div>`;
}

/** The day in the visitor's own time zone, as YYYY-MM-DD: the exported values are only valid that day. */
function localDate(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

/** Keep a typed number when it also fits the new format; only its separator may change. */
function adaptNumber(value: string, rules: NumericInputRules): string {
  const adapted = rules.separator ? value.replace(/[.,]/, rules.separator) : value;
  return numericInputError(adapted, rules, true) ? '' : adapted;
}

/**
 * One row per purchase and a last one with the average that the page shows.
 * Numbers use the decimal separator of the version, also for BTC: an Argentine spreadsheet reads 0.015 as 15.
 */
export function holdingsCsv(holdings: Holding[], market: Market, rates: AnyRates | null, prices: MarketPrices = NO_PRICES): string {
  const t = translator(market);
  const view = calculateAverageCost(holdings, rates, market, prices);
  const localized = (value: string) => value.replace('.', decimalSeparator(market));
  // A missing value, or one too small for the format, is left out instead of being exported as zero.
  const rounded = (value: Decimal | null, places: number, fixed = false) => {
    const result = value?.toDecimalPlaces(places);
    return !result || result.isZero() ? '' : localized(fixed ? result.toFixed(places) : result.toFixed());
  };
  const usd = (value: Decimal | null) => rounded(value, COST_DECIMAL_PLACES, true);
  const btc = (value: Decimal | null) => rounded(value, inputDecimalPlaces('btc', market));
  // Unlike the other numbers, no change is a result and not a missing value.
  const signed = (value: Decimal | null | undefined) => {
    if (!value) return '';
    const result = value.toDecimalPlaces(COST_DECIMAL_PLACES);
    return localized((result.isZero() ? result.abs() : result).toFixed(COST_DECIMAL_PLACES));
  };
  const today = ({ value, paid, change }: Pick<HoldingView, 'value' | 'paid' | 'change'>) => [usd(value), signed(paid && value?.minus(paid)), signed(change?.mul(100))];
  const numberCell = (holding: Holding, { calculated, usd: converted }: HoldingView, field: HoldingNumber) => {
    if (holding.pesos && field !== 'quantity') return usd(converted?.[field] ?? null);
    if (calculated?.field !== field) return localized(holding[field]);
    if (field !== 'quantity') return usd(calculated.value);
    return rounded(calculated.value, holding.type === 'cedear' ? AMOUNT_DECIMAL_PLACES : inputDecimalPlaces(holding.type, market));
  };
  const header = [t('csvName'), t('holdingType'), t('holdingQuantity'), t('csvPrice'), t('csvPaid'), t('csvBtc'), t('csvCostPerBtc'), t('csvValue'), t('csvGain'), t('csvGainPercent')];
  // What was typed in pesos goes in its own columns, so that each column has a single currency.
  const withPesos = holdings.some(({ pesos }) => pesos);
  if (withPesos) header.push(t('csvPricePesos'), t('csvPaidPesos'), t('csvCostPerBtcPesos'), t('csvDollar'));
  const pesoCells = ({ pesos, price, paid }: Holding, { calculated, calculatedRate, paidPesos, btc: units }: HoldingView) => !pesos ? ['', '', '', ''] : [
    calculated?.field === 'price' ? usd(calculated.value) : localized(price),
    calculated?.field === 'paid' ? usd(calculated.value) : localized(paid),
    usd(units && paidPesos && paidPesos.div(units)),
    calculatedRate?.field === 'dollar' ? usd(calculatedRate.value) : localized(pesos.dollar),
  ];
  const purchases = holdings.map((holding, index) => {
    const row = view.rows[index];
    return [holding.name, holding.ccl ? 'CEDEAR (CCL)' : holding.type.toUpperCase(), ...(['quantity', 'price', 'paid'] as const).map(field => numberCell(holding, row, field)), btc(row.btc), usd(row.costPerBtc), ...today(row), ...withPesos ? pesoCells(holding, row) : []];
  });
  const currencies = view.currencies.map(group => [t(group.currency === 'ars' ? 'csvTotalPesos' : 'csvTotalDollars'), '', '', '', usd(group.paid), btc(group.btc), usd(group.costPerBtc), ...today(group), '', usd(group.pesos?.paid ?? null), usd(group.pesos?.costPerBtc ?? null), '']);
  const totalName = view.omitted ? t('csvTotalOmitted', { count: view.omitted }) : t('csvTotal');
  const total = view.costPerBtc ? [[totalName, '', '', '', usd(view.paid), btc(view.btc), usd(view.costPerBtc), ...today(view), ...withPesos ? ['', '', '', ''] : []]] : [];
  // Spreadsheets using a decimal comma expect semicolons between columns.
  const delimiter = market === 'ar' ? ';' : ',';
  const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return [header, ...purchases, ...currencies, ...total].map(cells => cells.map(cell).join(delimiter)).join('\r\n') + '\r\n';
}

/** "+12,5 %" with an explicit sign, so that gains and losses do not depend on color. */
export function formatChange(change: Decimal, market: Market): string {
  const { text } = formatCost(change.abs().mul(100), market);
  return `${signOf(change, text)}${text}${market === 'ar' ? '\u00a0' : ''}%`;
}

function signOf(value: Decimal, text: string): string {
  return value.isZero() || text.startsWith('<') ? '' : value.isNegative() ? '−' : '+';
}

type FormattedValue = ReturnType<typeof formatAmount>;

/** "Ganancia" or "Pérdida" with its amount, when the quantity is known, and its percentage. */
export function describeGain({ value, paid, change }: Pick<AverageCostView, 'value' | 'paid' | 'change'>, market: Market): { label: string; text: string; className: string } | null {
  if (!change) return null;
  const percentage = formatChange(change, market);
  const gain = value && paid && value.minus(paid);
  const amount = gain && formatCost(gain.abs(), market).text;
  return { label: translator(market)(change.isNegative() ? 'loss' : 'gain'), text: gain && amount ? `${signOf(gain, amount)}USD ${amount} (${percentage})` : percentage,
    className: change.isNegative() ? 'loss-value' : 'gain-value' };
}

interface Row { holding: Holding; element: HTMLFieldSetElement; focusSplit: () => void; render: (index: number, view: HoldingView, only: boolean) => void }
interface AverageCostEvents {
  onCalculate?: () => void;
  onCombine?: () => void;
  /** A purchase in CCL dollars was added or removed, so its quote started or stopped being needed. */
  onCclChange?: () => void;
}

export function createAverageCostUI(root: HTMLElement, market: Market, events: AverageCostEvents = {}) {
  const t = translator(market);
  const element = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const list = element<HTMLDivElement>('holdings');
  const addButton = element<HTMLButtonElement>('holding-add');
  const undoButton = element<HTMLButtonElement>('holdings-undo');
  const undoText = element('holdings-undo-text');
  const typeNames: Record<HoldingType, string> = { btc: 'BTC', sats: 'Satoshis', cedear: t('holdingCedear'), ibit: t('holdingIbit') };
  const priceUnits: Record<HoldingType, string> = { btc: 'BTC', sats: 'BTC', cedear: 'CEDEAR', ibit: t('ibitUnit') };
  let rows: Row[] = [];
  let nextId = 1;
  let rates: AnyRates | null = null;
  let prices = NO_PRICES;
  let undo: (() => void) | null = null;
  let undoUpdate: (() => void) | null = null;
  let edited = false;
  let usedCcl = false;
  let announcementTimer: ReturnType<typeof setTimeout> | undefined;

  const emptyHolding = (type: HoldingType): Holding => ({ type, name: '', quantity: '', price: '', paid: '' });
  const holdings = () => rows.map(row => row.holding);
  const usesCcl = () => rows.some(({ holding }) => holding.ccl);

  function createRow(holding: Holding): Row {
    const id = `holding-${nextId++}`;
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'holding';
    fieldset.innerHTML = `<legend></legend>
      <button class="text-button holding-remove" type="button">${t('holdingRemove')}</button>
      <div class="holding-fields">
        <div class="cost-field"><label for="${id}-type">${t('holdingType')}</label><select id="${id}-type" data-field="type">${holdingTypesFor(market).map(type => `<option value="${type}">${typeNames[type]}</option>`).join('')}</select></div>
        ${market === 'ar' ? `<div class="cost-field"><label for="${id}-currency">${t('holdingCurrency')}</label><select id="${id}-currency" data-field="currency"></select></div>` : ''}
        <div class="cost-field"><label for="${id}-name">${t('holdingName')}</label><input id="${id}-name" data-field="name" type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" placeholder="${t('holdingNameExample')}" /></div>
        ${(['quantity', 'price', 'paid'] as const).map(field => `<div class="cost-field"><label for="${id}-${field}" data-label="${field}"></label><input id="${id}-${field}" class="number-input" data-field="${field}" type="text" autocomplete="off" spellcheck="false" aria-describedby="${id}-feedback ${id}-note" /></div>`).join('')}
      </div>
      ${market === 'ar' ? `<div class="holding-rate" hidden>
        <p id="${id}-rate-help" class="cost-help"></p>
        <div class="rate-fields">${(['dollar', 'bitcoin'] as const).map(field => `<div class="cost-field"><label for="${id}-${field}">${t(field === 'dollar' ? 'rateDollar' : 'rateBitcoin')}</label><input id="${id}-${field}" class="number-input" data-field="${field}" type="text" autocomplete="off" spellcheck="false" aria-describedby="${id}-rate-help ${id}-feedback ${id}-note" /></div>`).join('')}</div>
      </div>` : ''}
      <p id="${id}-feedback" class="input-format-feedback" role="status" hidden></p>
      <p id="${id}-note" class="holding-note"></p>
      <div class="holding-split" hidden></div>`;
    const part = <T extends HTMLElement>(selector: string) => fieldset.querySelector<T>(selector)!;
    const type = part<HTMLSelectElement>('[data-field="type"]');
    const name = part<HTMLInputElement>('[data-field="name"]');
    const numberInput = (field: HoldingNumber | RateNumber) => part<HTMLInputElement>(`[data-field="${field}"]`);
    const numbers: Record<HoldingNumber, HTMLInputElement> = { quantity: numberInput('quantity'), price: numberInput('price'), paid: numberInput('paid') };
    const fields = Object.keys(numbers) as HoldingNumber[];
    const currency = fieldset.querySelector<HTMLSelectElement>('[data-field="currency"]');
    const rates = currency && { dollar: numberInput('dollar'), bitcoin: numberInput('bitcoin') };
    const remove = part<HTMLButtonElement>('.holding-remove');
    const note = part('.holding-note');
    const feedback = createTransientFeedback(part('.input-format-feedback'));
    const quantityRules = () => getAmountInputRules(holding.type, market);
    // User text is assigned as a value, never as HTML.
    type.value = holding.type; name.value = holding.name;
    for (const field of fields) numbers[field].value = holding[field];
    /** Only the CEDEAR has a price in each dollar; for the rest, a dollar is a dollar. */
    function renderCurrencies(selected: string): void {
      if (!currency) return;
      const options = holding.type === 'cedear' ? { usd: 'currencyMep', usd_ccl: 'currencyCcl', ars: 'currencyPesos' } as const
        : { usd: 'currencyDollars', ars: 'currencyPesos' } as const;
      currency.innerHTML = Object.entries(options).map(([value, label]) => `<option value="${value}">${t(label)}</option>`).join('');
      currency.value = selected in options ? selected : 'usd';
    }
    renderCurrencies(holding.pesos ? 'ars' : holding.ccl ? 'usd_ccl' : 'usd');
    if (rates && holding.pesos) { rates.dollar.value = holding.pesos.dollar; rates.bitcoin.value = holding.pesos.bitcoin; }

    /** The field stays empty, so typing in it simply replaces the calculated number. */
    function showCalculated(input: HTMLInputElement, label: string, example: string, result: string | null): void {
      input.placeholder = result ?? example;
      input.classList.toggle('calculated', result !== null);
      if (result === null) input.removeAttribute('aria-label');
      else input.setAttribute('aria-label', t('holdingCalculated', { label, value: result }));
    }

    const splitPanel = createSplitPanel(part('.holding-split'), id, market, next => {
      const previous = { ...holding };
      const answered = replaceRow(row, next);
      setUndo(t(next.beforeSplit ? 'splitChanged' : 'splitKept'), () => replaceRow(answered, previous).focusSplit());
      answered.focusSplit();
    });

    const row: Row = {
      holding, element: fieldset, focusSplit: splitPanel.focus,
      render(index, view, only) {
        part('legend').textContent = t('holdingGroup', { number: index + 1 });
        const labels: Record<HoldingNumber, string> = {
          quantity: t(rows.length === 1 && !holding.paid ? 'holdingQuantityOptional' : 'holdingQuantity'),
          price: t(holding.pesos ? 'holdingPricePesos' : 'holdingPrice', { unit: priceUnits[holding.type] }),
          paid: t(holding.pesos ? 'holdingPaidPesos' : 'holdingPaid'),
        };
        const examples: Record<HoldingNumber, string> = {
          quantity: '', price: t('costExample', { value: examplePrice(holding) }), paid: t('costExample', { value: holding.pesos ? '50000' : '500' }),
        };
        for (const field of fields) {
          const input = numbers[field];
          const result = view.calculated?.field === field ? calculatedText(view.calculated, holding.type) : null;
          part(`[data-label="${field}"]`).textContent = labels[field];
          showCalculated(input, labels[field], examples[field], result);
        }
        if (rates) {
          const either = acceptsBitcoinRate(holding.type);
          part('.holding-rate').hidden = !holding.pesos;
          part('.holding-rate .cost-help').textContent = t(either ? 'rateHelpBitcoin' : 'rateHelpOther');
          rates.bitcoin.parentElement!.hidden = !either;
          const result = (field: RateNumber) => view.calculatedRate?.field === field ? calculatedCost(view.calculatedRate.value) : null;
          showCalculated(rates.dollar, t('rateDollar'), t('costExample', { value: '1600' }), result('dollar'));
          showCalculated(rates.bitcoin, t('rateBitcoin'), t('costExample', { value: '78000' }), result('bitcoin'));
        }
        remove.hidden = rows.length === 1;
        remove.setAttribute('aria-label', t('holdingRemoveLabel', { number: index + 1 }));
        note.textContent = noteFor(holding, view, only);
        splitPanel.render(holding, view.status === 'checkSplit');
        note.classList.toggle('holding-incomplete', view.status === 'checkSplit' || view.status === 'missingPrice' || view.status === 'missingUnits' || view.status === 'missingRate' || (view.status === 'missingQuantity' && !only));
      },
    };
    const accept = () => { feedback.hide(); change(); };
    const bind = (field: HoldingNumber) => bindNumericInput(numbers[field], {
      rules: field === 'quantity' ? quantityRules : () => getCostInputRules(market),
      onReject: feedback.show,
      onAccept: () => {
        holding[field] = numbers[field].value; markEdited();
        const redundant = redundantNumber(holding, field);
        if (redundant) { holding[redundant] = numbers[redundant].value = ''; guards[redundant].sync(); }
        accept();
      },
    });
    const guards = { quantity: bind('quantity'), price: bind('price'), paid: bind('paid') };
    if (rates) {
      const bindRate = (field: RateNumber, other: RateNumber) => bindNumericInput(rates[field], {
        rules: () => getCostInputRules(market),
        onReject: feedback.show,
        onAccept: () => {
          // Two numbers for the same rate could contradict each other: the last one typed stays.
          if (rates[field].value) { rates[other].value = ''; rateGuards[other].sync(); }
          saveCurrency(); accept();
        },
      });
      const rateGuards: Record<RateNumber, ReturnType<typeof bindNumericInput>> = { dollar: bindRate('dollar', 'bitcoin'), bitcoin: bindRate('bitcoin', 'dollar') };
      currency.addEventListener('change', () => {
        const inPesos = !!holding.pesos;
        saveCurrency();
        if (inPesos !== !!holding.pesos) markEdited();
        accept();
      });
    }
    /** What was typed now has to be checked again: it may come from another place. */
    function markEdited(): void { holding.editedAt = new Date().toISOString(); delete holding.splitChecked; delete holding.beforeSplit; }
    /** The rate stays in its fields when changing the currency or the type by mistake. */
    function saveCurrency(): void {
      if (currency?.value === 'usd_ccl') holding.ccl = true; else delete holding.ccl;
      if (!rates || currency.value !== 'ars') { delete holding.pesos; return; }
      holding.pesos = { dollar: rates.dollar.value, bitcoin: acceptsBitcoinRate(holding.type) ? rates.bitcoin.value : '' } satisfies PesoRate;
    }
    name.addEventListener('input', () => { holding.name = name.value; change(); });
    type.addEventListener('change', () => {
      holding.type = type.value as HoldingType; markEdited();
      holding.quantity = numbers.quantity.value = adaptNumber(numbers.quantity.value, quantityRules());
      guards.quantity.sync(); renderCurrencies(currency?.value ?? ''); saveCurrency(); accept();
    });
    remove.addEventListener('click', () => removeRow(row));
    return row;
  }

  function examplePrice({ type, pesos }: Holding): string {
    if (pesos) return type === 'cedear' ? '7000' : type === 'ibit' ? '70000' : '100000000';
    if (type === 'cedear') return '4,37';
    return type === 'ibit' ? (market === 'ar' ? '43,68' : '43.68') : '78000';
  }

  function calculatedText({ field, value }: NonNullable<HoldingView['calculated']>, type: HoldingType): string {
    return field === 'quantity' ? withSign(formatAmount(value, type, market)) : calculatedCost(value);
  }

  const calculatedCost = (value: Decimal) => withSign(formatCost(value, market));
  function withSign({ text, approximate }: FormattedValue): string {
    return text.startsWith('<') ? text : `${approximate ? '≈' : '='} ${text}`;
  }

  /** The quantity is only needed to combine this purchase with others. */
  function noteFor(holding: Holding, view: HoldingView, only: boolean): string {
    const note = statusNote(holding, view, only);
    if (!holding.pesos || !view.usd || view.status === 'checkSplit') return note;
    const { price, paid } = view.usd;
    const cost = formatCost(paid ?? price, market);
    // For BTC, the note already has that same price.
    const perBtc = acceptsBitcoinRate(holding.type);
    const unitPrice = t('pesosPrice', { price: formatCost(price, market).text, unit: priceUnits[holding.type] });
    if (!paid) return perBtc ? note : `${approximately(unitPrice, cost)} · ${note}`;
    return `${approximately(t('pesosPaid', { paid: cost.text }), cost)}${perBtc ? '' : ` (${unitPrice})`} · ${note}`;
  }

  function statusNote(holding: Holding, view: HoldingView, only: boolean): string {
    if (view.status === 'empty') return '';
    if (view.status === 'missingPrice') return t('holdingMissingPrice');
    if (view.status === 'missingUnits') return t('holdingMissingUnits');
    if (view.status === 'missingRate') return t(acceptsBitcoinRate(holding.type) ? 'holdingMissingRate' : 'holdingMissingDollar');
    if (view.status === 'checkSplit') return t('splitNote');
    if (view.status === 'waiting') return t('costWait');
    if (view.status === 'missingQuantity' && !only) return t('holdingMissingQuantity');
    if (!view.costPerBtc) return t('costWait');
    const cost = formatCost(view.costPerBtc, market);
    const change = view.change && formatChange(view.change, market);
    if (!view.btc) return approximately(t('holdingCost', { cost: cost.text }), cost) + (change ? ` · ${t('holdingChange', { change })}` : '');
    const btc = formatAmount(view.btc, 'btc', market);
    const today = view.value && change ? ` · ${t('holdingToday', { value: formatCost(view.value, market).text, change })}` : '';
    return approximately(t('holdingResult', { btc: btc.text, cost: cost.text }), btc, cost) + today;
  }

  /** Shows today's value and the difference with what was paid; returns the text to announce. */
  function renderGain(view: AverageCostView): string {
    const gain = describeGain(view, market);
    element('gain').hidden = !gain;
    if (!gain) return '';
    element('value-row').hidden = !view.value;
    if (view.value) {
      const value = formatCost(view.value, market);
      element('value-today').textContent = approximately(`USD ${value.text}`, value);
    }
    element('gain-label').textContent = gain.label;
    element('gain-value').textContent = gain.text;
    element('gain-value').className = gain.className;
    const used = holdings().filter((_holding, index) => view.rows[index].change);
    const priceNote = (key: 'gainBitcoinPrice' | 'gainMepPrice' | 'gainCclPrice', price: MarketPrices['bitcoin']) => price ? [t(key, { price: formatCost(price.usd, market).text, date: timestampLabel(price.at, market) })] : [];
    element('gain-note').textContent = [
      ...used.some(({ type }) => type !== 'cedear') ? priceNote('gainBitcoinPrice', prices.bitcoin) : [],
      // The last market price is not known, unlike the CEDEAR's.
      ...used.some(({ type }) => type === 'ibit') ? [t('gainIbitEstimate')] : [],
      ...used.some(({ type, ccl }) => type === 'cedear' && !ccl) ? priceNote('gainMepPrice', prices.cedear) : [],
      ...used.some(({ ccl }) => ccl) ? priceNote('gainCclPrice', prices.cedearCcl) : [],
      t('gainExcludes'),
    ].join(' ');
    const moved = estimateText(used);
    element('gain-moved').textContent = moved; element('gain-moved').hidden = !moved;
    return `${gain.label}: ${gain.text}. ${moved}`.trim();
  }

  /** What the purchases would be worth if the CEDEAR followed what Bitcoin did since its last price. */
  function estimateText(used: Holding[]): string {
    const cedears = used.filter(({ type }) => type === 'cedear');
    const moves = [...new Set(cedears.map(({ ccl }) => ccl ? prices.cedearCcl : prices.cedear))].flatMap(price => bitcoinMove(price, prices) ?? []);
    if (!prices.bitcoin || !moves.length) return '';
    const move = moves.reduce((largest, next) => next.abs().gt(largest.abs()) ? next : largest);
    if (move.abs().lt(NOTABLE_BITCOIN_MOVE)) return '';
    const { value, change } = calculateAverageCost(holdings(), rates, market, pricesAt(prices.bitcoin.usd, prices));
    if (!change) return '';
    const total = formatChange(change, market);
    return `${t(move.isNegative() ? 'gainBitcoinFell' : 'gainBitcoinRose', { change: formatChange(move.abs(), market).slice(1) })} ${value ? t('gainEstimate', { value: formatCost(value, market).text, change: total }) : t('gainEstimateChange', { change: total })}`;
  }

  /** A CEDEAR does not cost the same as the Bitcoin it represents, so the average is compared with what buying the same costs today. */
  function renderCostToday({ costPerBtc, change, rows: views }: AverageCostView): void {
    if (market !== 'ar') return;
    const shown = costPerBtc && change && holdings().some(({ type }, index) => type === 'cedear' && views[index].change);
    element('cost-today').hidden = !shown;
    if (!shown) return;
    const cost = formatCost(costPerBtc.mul(change.plus(1)), market);
    element('cost-today-value').textContent = t('costToday', { price: approximately(`USD ${cost.text}`, cost) });
  }

  function resultNote(view: AverageCostView): string {
    if (!view.costPerBtc && view.rows.some(row => row.status === 'checkSplit')) return '';
    if (!view.costPerBtc) return t(view.waiting ? 'costWait' : 'averageEnter');
    return view.usesReport && rates ? t('averageReport', { date: reportDateLabel(rates.asOf, market) }) : t('averageOwnData');
  }

  function render(): void {
    const view = calculateAverageCost(holdings(), rates, market, prices);
    const filled = view.rows.filter(row => row.status !== 'empty').length;
    rows.forEach((row, index) => row.render(index, view.rows[index], filled === 1));
    addButton.disabled = rows.length >= MAX_HOLDINGS;
    element<HTMLButtonElement>('holdings-export').disabled = filled === 0;
    const cost = view.costPerBtc && formatCost(view.costPerBtc, market);
    element('cost-per-btc').textContent = cost?.text ?? '—';
    element('cost-approximation').hidden = !cost?.approximate || cost.text.startsWith('<');
    element('cost-totals').hidden = !view.btc;
    if (view.btc && view.paid) {
      const btc = formatAmount(view.btc, 'btc', market);
      const paid = formatCost(view.paid, market);
      element('total-btc').textContent = approximately(`${btc.text} BTC`, btc);
      element('total-paid').textContent = approximately(`USD ${paid.text}`, paid);
    }
    element('cost-currencies').hidden = !view.currencies.length;
    element('cost-currencies-list').innerHTML = view.currencies.map(({ currency, costPerBtc, pesos }) => {
      const average = (symbol: string, value: Decimal) => { const cost = formatCost(value, market); return `<dd>${approximately(`${symbol}${cost.text}`, cost)}</dd>`; };
      // With every purchase in pesos, the result already is their average in dollars.
      const dollars = view.currencies.length > 1 ? average('USD ', costPerBtc) : '';
      return `<div><dt>${t(currency === 'ars' ? 'paidInPesos' : 'paidInDollars')}</dt>${pesos ? average('$', pesos.costPerBtc) : ''}${dollars}</div>`;
    }).join('');
    renderCostToday(view);
    const gain = renderGain(view);
    const omitted = view.omitted ? t(view.omitted === 1 ? 'averageOmittedOne' : 'averageOmittedMany', { count: view.omitted }) : '';
    element('cost-omitted').textContent = omitted; element('cost-omitted').hidden = !omitted;
    element('cost-result-note').textContent = resultNote(view);
    clearTimeout(announcementTimer);
    announcementTimer = setTimeout(() => {
      element('cost-announcement').textContent = cost && edited ? `${t('averageAnnouncement', { value: approximately(cost.text, cost) })} ${gain} ${omitted}`.trim() : edited && view.rows.some(row => row.status === 'checkSplit') ? omitted : '';
    }, ANNOUNCEMENT_DELAY_MS);
    // Restored purchases and automatic refreshes are not a new use.
    if (edited && view.costPerBtc) events.onCalculate?.();
    if (edited && view.rows.filter(row => row.status === 'complete').length > 1) events.onCombine?.();
  }

  function reportCcl(): void {
    if (usesCcl() === usedCcl) return;
    usedCcl = !usedCcl;
    events.onCclChange?.();
  }

  function setUndo(message: string, action: (() => void) | null): void {
    undo = action; undoText.textContent = message; undoButton.hidden = !action;
  }

  function change(): void {
    edited = true;
    setUndo('', null); hideUpdated();
    save(); render(); reportCcl();
  }

  function save(): void {
    element('holdings-saved').textContent = t(saveHoldings(market, holdings()) ? 'holdingsSaved' : 'holdingsNotSaved');
  }

  function replaceRows(next: Holding[]): void {
    rows = (next.length ? next : [emptyHolding(defaultHoldingType(market))]).map(createRow);
    list.replaceChildren(...rows.map(row => row.element));
  }

  function replaceRow(row: Row, holding: Holding): Row {
    const next = createRow(holding);
    rows[rows.indexOf(row)] = next; row.element.replaceWith(next.element); change();
    return next;
  }

  function hideUpdated(): void { root.querySelector<HTMLElement>('.split-notice')!.hidden = true; undoUpdate = null; }

  /** Shows a saved list. Purchases from before a split are converted, saying so and with the option to undo it. */
  function showHoldings(saved: Holding[]): void {
    const { holdings: current, updated } = updateHoldings(saved, market);
    replaceRows(current);
    if (!updated.length) return;
    save();
    root.querySelector<HTMLElement>('.split-notice')!.hidden = false;
    element('split-notice-text').textContent = updatedMessage(updated, market);
    undoUpdate = () => {
      const editedAt = new Date().toISOString();
      for (const { index, before } of updated) current[index] = { ...before, editedAt, splitChecked: true };
      replaceRows(current); change(); focusField(rows[0], 'type');
    };
  }

  const focusField = (row: Row, field: string) => row.element.querySelector<HTMLElement>(`[data-field="${field}"]`)!.focus();

  function removeRow(row: Row): void {
    const index = rows.indexOf(row);
    rows.splice(index, 1); row.element.remove(); change();
    setUndo(t('holdingRemoved'), () => {
      rows.splice(index, 0, row);
      list.insertBefore(row.element, rows[index + 1]?.element ?? null);
      change(); focusField(row, 'type');
    });
    undoButton.focus();
  }

  addButton.addEventListener('click', () => {
    const row = createRow(emptyHolding('btc'));
    rows.push(row); list.append(row.element); change(); focusField(row, 'type');
  });
  element('holdings-clear').addEventListener('click', () => {
    const previous = holdings();
    const hadData = previous.some(holding => holding.name || !isEmptyHolding(holding));
    replaceRows([]); change();
    if (!hadData) { focusField(rows[0], 'type'); return; }
    setUndo(t('holdingsCleared'), () => { replaceRows(previous); change(); focusField(rows[0], 'type'); });
    undoButton.focus();
  });
  undoButton.addEventListener('click', () => undo?.());
  element('split-undo').addEventListener('click', () => undoUpdate?.());
  element('holdings-export').addEventListener('click', () => {
    // The byte order mark lets spreadsheets read accents correctly.
    const url = URL.createObjectURL(new Blob([`\uFEFF${holdingsCsv(holdings(), market, rates, prices)}`], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = t('csvFilename', { date: localDate(new Date()) }); link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  // Another tab saved its list: show it instead of overwriting it with the next edit here.
  window.addEventListener('storage', event => {
    if (event.key !== holdingsKey(market) && event.key !== null) return;
    hideUpdated(); showHoldings(loadHoldings(market)); setUndo('', null); render(); reportCcl();
  });

  showHoldings(loadHoldings(market)); render(); usedCcl = usesCcl();
  return {
    usesCcl,
    update(newRates: AnyRates | null, newPrices: MarketPrices) {
      rates = newRates; prices = newPrices;
      // The page may have been open since before the split.
      if (updateHoldings(holdings(), market).updated.length) showHoldings(holdings());
      render();
    },
  };
}
