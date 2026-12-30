import Decimal from 'decimal.js';
import { acceptsBitcoinRate, calculateAverageCost, COST_DECIMAL_PLACES, dollarPrice, holdingNumbers, holdingTypesFor, isEmptyHolding } from './average-cost';
import type { Holding, HoldingNumber, HoldingType, HoldingView } from './average-cost';
import { AMOUNT_DECIMAL_PLACES, inputAmount, inputDecimalPlaces } from './conversion';
import { restoreHolding } from './holdings-storage';
import { translator } from './i18n';
import { decimalSeparator } from './market';
import type { Market } from './market';
import { NO_PRICES } from './market-prices';
import type { MarketPrices } from './market-prices';
import type { AnyRates } from './rates';

/** A missing value, or one too small for the format, is left out instead of being exported as zero. */
function roundedCell(value: Decimal | null, places: number, market: Market, fixed = false): string {
  const result = value?.toDecimalPlaces(places);
  return !result || result.isZero() ? '' : (fixed ? result.toFixed(places) : result.toFixed()).replace('.', decimalSeparator(market));
}

const costCell = (value: Decimal | null, market: Market) => roundedCell(value, COST_DECIMAL_PLACES, market, true);

function calculatedCell({ field, value }: NonNullable<HoldingView['calculated']>, type: HoldingType, market: Market): string {
  if (field !== 'quantity') return costCell(value, market);
  return roundedCell(value, type === 'cedear' ? AMOUNT_DECIMAL_PLACES : inputDecimalPlaces(type, market), market);
}

const typeCell = ({ type, ccl }: Pick<Holding, 'type' | 'ccl'>) => ccl ? 'CEDEAR (CCL)' : type.toUpperCase();

/**
 * One row per purchase and a last one with the average that the page shows.
 * Numbers use the decimal separator of the version, also for BTC: an Argentine spreadsheet reads 0.015 as 15.
 */
export function holdingsCsv(holdings: Holding[], market: Market, rates: AnyRates | null, prices: MarketPrices = NO_PRICES): string {
  const t = translator(market);
  const view = calculateAverageCost(holdings, rates, market, prices);
  const localized = (value: string) => value.replace('.', decimalSeparator(market));
  const usd = (value: Decimal | null) => costCell(value, market);
  const btc = (value: Decimal | null) => roundedCell(value, inputDecimalPlaces('btc', market), market);
  // Unlike the other numbers, no change is a result and not a missing value.
  const signed = (value: Decimal | null | undefined) => {
    if (!value) return '';
    const result = value.toDecimalPlaces(COST_DECIMAL_PLACES);
    return localized((result.isZero() ? result.abs() : result).toFixed(COST_DECIMAL_PLACES));
  };
  const today = ({ value, paid, change }: Pick<HoldingView, 'value' | 'paid' | 'change'>) => [usd(value), signed(paid && value?.minus(paid)), signed(change?.mul(100))];
  const numberCell = (holding: Holding, { calculated, usd: converted }: HoldingView, field: HoldingNumber) => {
    if (holding.pesos && field !== 'quantity') return usd(converted?.[field] ?? null);
    return calculated?.field === field ? calculatedCell(calculated, holding.type, market) : localized(holding[field]);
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
    return [holding.name, typeCell(holding), ...(['quantity', 'price', 'paid'] as const).map(field => numberCell(holding, row, field)), btc(row.btc), usd(row.costPerBtc), ...today(row), ...withPesos ? pesoCells(holding, row) : []];
  });
  const currencies = view.currencies.map(group => [t(group.currency === 'ars' ? 'csvTotalPesos' : 'csvTotalDollars'), '', '', '', usd(group.paid), btc(group.btc), usd(group.costPerBtc), ...today(group), '', usd(group.pesos?.paid ?? null), usd(group.pesos?.costPerBtc ?? null), '']);
  const totalName = view.omitted ? t('csvTotalOmitted', { count: view.omitted }) : t('csvTotal');
  const total = view.costPerBtc ? [[totalName, '', '', '', usd(view.paid), btc(view.btc), usd(view.costPerBtc), ...today(view), ...withPesos ? ['', '', '', ''] : []]] : [];
  // Spreadsheets using a decimal comma expect semicolons between columns.
  const delimiter = market === 'ar' ? ';' : ',';
  const cell = (value: string) => `"${value.replaceAll('"', '""')}"`;
  return [header, ...purchases, ...currencies, ...total].map(cells => cells.map(cell).join(delimiter)).join('\r\n') + '\r\n';
}

/** Quoted cells can contain delimiters, line breaks and doubled quotes. */
function parseCells(text: string, delimiter: string): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (text[index + 1] === '"') { cell += '"'; index++; }
      else quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === delimiter) { line.push(cell); cell = ''; }
    else if (character === '\n') { lines.push([...line, cell]); line = []; cell = ''; }
    else if (character !== '\r') cell += character;
  }
  return cell || line.length ? [...lines, [...line, cell]] : lines;
}

type Numbers = Record<HoldingNumber, string>;
const NUMBERS: HoldingNumber[] = ['quantity', 'price', 'paid'];

/**
 * The file has the three numbers and at most two were typed. The typed ones give back the text of the other one, and at least
 * its value if a spreadsheet saved the file again. If no pair does, the numbers contradict each other.
 */
function typedNumbers(cells: Numbers, restore: (numbers: Numbers) => Holding | null, market: Market): Holding | null {
  if (NUMBERS.some(field => !cells[field])) return restore(cells);
  const candidates = [...NUMBERS].reverse().flatMap(field => {
    const holding = restore({ ...cells, [field]: '' });
    const { calculated } = holding ? holdingNumbers(holding, market) : { calculated: null };
    return holding && calculated ? [{ holding, cell: cells[field], result: calculatedCell(calculated, holding.type, market) }] : [];
  });
  const decimal = (cell: string) => new Decimal(cell.replace(',', '.') || 0);
  return (candidates.find(({ cell, result }) => cell === result) ?? candidates.find(({ cell, result }) => decimal(cell).eq(decimal(result))))?.holding ?? null;
}

/**
 * Reads the purchases of an exported file, also after a spreadsheet saved it. Everything else in it is calculated again.
 * Returns null if it is another file. `editedAt` is when it was exported: its numbers are in the units of that moment.
 */
export function parseHoldingsCsv(text: string, market: Market, editedAt: string): { holdings: Holding[]; unreadable: number } | null {
  const t = translator(market);
  const separator = decimalSeparator(market);
  const required = [t('holdingType'), t('holdingQuantity'), t('csvPrice'), t('csvPaid')];
  const [header, ...lines] = [';', ','].map(delimiter => parseCells(text.replace(/^\uFEFF/, ''), delimiter)).find(([first]) => required.every(name => first?.includes(name))) ?? [];
  if (!header) return null;
  const types = holdingTypesFor(market).flatMap(type => [{ type }, ...type === 'cedear' ? [{ type, ccl: true as const }] : []]);

  function readLine(cell: (name: string) => string): Holding | null {
    const type = types.find(candidate => typeCell(candidate) === cell(t('holdingType')));
    const dollar = cell(t('csvDollar'));
    const inPesos = [cell(t('csvPricePesos')), cell(t('csvPaidPesos')), dollar].some(Boolean);
    const dollars = cell(t('csvPrice'));
    const cells: Numbers = { quantity: cell(t('holdingQuantity')), price: inPesos ? cell(t('csvPricePesos')) : dollars, paid: cell(t(inPesos ? 'csvPaidPesos' : 'csvPaid')) };
    // Thousands separators and scientific notation are not exported, and guessing could change an amount.
    const plain = (value: string) => /^[\d.,]*$/.test(value) && value.split(separator).length <= 2 && !value.includes(separator === ',' ? '.' : ',');
    if (!type || ![...Object.values(cells), dollar, dollars].every(plain)) return null;
    const restore = (numbers: Numbers, pesos = inPesos ? { dollar, bitcoin: '' } : undefined) => restoreHolding({
      ...type, name: cell(t('csvName')), ...numbers, editedAt, pesos,
      // The page takes BTC with a point in both versions.
      quantity: type.type === 'btc' ? numbers.quantity.replace(',', '.') : numbers.quantity,
    }, market);
    const holding = typedNumbers(cells, restore, market);
    if (!holding?.pesos || !dollars || !acceptsBitcoinRate(holding.type) || costCell(dollarPrice(holding, market), market) === costCell(new Decimal(dollars.replace(',', '.')), market)) return holding;
    // That dollar does not give the price in USD, so it was calculated from the typed Bitcoin price.
    return restoreHolding({ ...holding, pesos: { dollar: '', bitcoin: inputAmount(new Decimal(dollars.replace(',', '.')), 'usd', market) } }, market);
  }

  // The rows with totals have no type.
  const purchases = lines.map(cells => (name: string) => cells[header.indexOf(name)]?.trim() ?? '').filter(cell => cell(t('holdingType')));
  const read = purchases.map(readLine);
  return { holdings: read.flatMap(holding => holding && (holding.name || !isEmptyHolding(holding)) ? [holding] : []), unreadable: read.filter(holding => !holding).length };
}

/** When the file was downloaded. Saving it again later changes its date, but not the one in its name. */
export function exportedAt({ name, lastModified }: Pick<File, 'name' | 'lastModified'>, now = Date.now()): string {
  const day = /\d{4}-\d{2}-\d{2}/.exec(name)?.[0];
  const endOfDay = day ? Date.parse(`${day}T23:59:59`) : NaN;
  return new Date(Math.min(now, lastModified, Number.isNaN(endOfDay) ? now : endOfDay)).toISOString();
}

/** Spreadsheets on Windows can save a CSV in the system's encoding instead of UTF-8. */
export function decodeCsv(bytes: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** The same for two purchases that say the same, whichever of their numbers were typed. */
export function purchaseKey(holding: Holding, market: Market): string {
  const { units, price, paid } = holdingNumbers(holding, market);
  return JSON.stringify([holding.type, !!holding.ccl, !!holding.pesos, holding.name.trim(), units?.toFixed(8), price?.toFixed(COST_DECIMAL_PLACES), paid?.toFixed(COST_DECIMAL_PLACES), dollarPrice(holding, market)?.toFixed(COST_DECIMAL_PLACES)]);
}
