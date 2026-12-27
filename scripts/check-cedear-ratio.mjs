import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { manualCedearRatio } from '../server/cedear-ratio.ts';
import { cedearRatioAt, splitsOf } from '../src/splits.ts';
import { issuesClient, ownIssues } from './github-issues.mjs';

/**
 * CEDEARs per IBIT share from the latest official closes: IBIT in dollars, converted to pesos with the exchange
 * rate implied by GGAL (its ADR represents 10 local shares), divided by the CEDEAR in pesos.
 * It uses a single day to report a change on the day it happens, at the cost of a possible false alarm.
 */
export const SYMBOLS = ['IBIT', 'IBIT.BA', 'GGAL', 'GGAL.BA'];
const GGAL_SHARES_PER_ADR = 10;
const MAX_AGE_DAYS = 7;
/** Each market can start trading in the new units on a different day because of a holiday. */
const SPLIT_DATE_MARGIN_DAYS = 7;

export const TITLES = {
  mismatch: 'Puede haber cambiado el ratio del CEDEAR de IBIT',
  unavailable: 'No se pudo controlar el ratio del CEDEAR de IBIT',
};
export const SPLIT_TITLE = 'Falta cargar un split del';

const date = seconds => new Date(seconds * 1000).toISOString().slice(0, 10);

/** Splits that Yahoo reports for a symbol. For a CEDEAR they include the changes of its ratio. */
export function reportedSplits(chart) {
  return Object.values(chart.chart.result[0].events?.splits ?? {}).map(split => ({ date: date(split.date), to: split.numerator, from: split.denominator }));
}

/** One alert for each date with splits that the list does not have, or has with another factor. */
export function splitAlerts(reported) {
  const missing = new Map();
  for (const [unit, name] of [['ibit', 'IBIT'], ['cedear', 'su CEDEAR']]) {
    // The ones loaded before their date count too.
    const loaded = splitsOf(unit, Infinity);
    for (const split of reported[unit]) {
      const isLoaded = loaded.some(({ date, to, from }) => to * split.from === from * split.to
        && Math.abs(Date.parse(date) - Date.parse(split.date)) <= SPLIT_DATE_MARGIN_DAYS * 86400_000);
      if (!isLoaded) missing.set(split.date, [...missing.get(split.date) ?? [], `${split.to}:${split.from} de ${name}`]);
    }
  }
  return [...missing].map(([day, splits]) => ({
    title: `${SPLIT_TITLE} ${day}`,
    message: `Yahoo Finance informa este split del ${day}: ${splits.join(' y ')}. No está cargado así en src/split-events.ts, y las compras guardadas pueden mostrar una pérdida o una ganancia falsa. Confirmalo en iShares y en Comafi y agregalo (docs/gateway-deployment.md). Si es un error de Yahoo, dejá este aviso abierto para que no se repita.`,
  }));
}

/**
 * Closing price by date, leaving out a session that has not finished. Yahoo sometimes leaves the latest close
 * empty for hours; the last price of that same session replaces it, so a change is still reported that day.
 */
export function closes(chart, now = Date.now()) {
  const { meta, timestamp, indicators } = chart.chart.result[0];
  const session = meta.currentTradingPeriod.regular;
  return new Map(timestamp.flatMap((seconds, index) => {
    const open = seconds >= session.start && now < session.end * 1000;
    const isLatest = meta.regularMarketTime > 0 && date(meta.regularMarketTime) === date(seconds);
    const price = indicators.quote[0].close[index] ?? (isLatest ? meta.regularMarketPrice : null);
    return price > 0 && !open ? [[date(seconds), price]] : [];
  }));
}

/** Uses the last day on which both markets closed, so a holiday in one of them does not mix dates. */
export function ratioFromCloses([ibit, cedear, adr, local], now = Date.now()) {
  const day = [...ibit.keys()].filter(date => cedear.has(date) && adr.has(date) && local.has(date)).sort().at(-1);
  if (!day || now - Date.parse(day) > MAX_AGE_DAYS * 86400_000) throw new Error('No hay un cierre reciente en común.');
  return { value: ibit.get(day) * (local.get(day) * GGAL_SHARES_PER_ADR / adr.get(day)) / cedear.get(day), day };
}

/** Compares with the ratio of the day of those closes, which can be the one before a change. */
export function evaluateRatio({ value, day }, loaded = cedearRatioAt(Date.parse(`${day}T12:00:00Z`))) {
  const { cedearRatio, cedearsPerShare } = manualCedearRatio(loaded);
  const detail = `Los cierres del ${day} dan ${value.toFixed(2)} CEDEAR por cuota`;
  if (Math.round(value) === Number(cedearsPerShare)) return { status: 'match', message: `${detail}: coincide con el ratio cargado, ${cedearRatio}.` };
  return { status: 'mismatch', message: `${detail} y está cargado ${cedearRatio}. El ratio nuevo parece ser ${Math.round(value)}:1. Puede ser una falsa alarma: confirmalo en Comafi y, si cambió, agregalo en src/split-events.ts (docs/gateway-deployment.md).` };
}

/** One open issue per problem. */
export function planIssues(status, openIssues) {
  const own = ownIssues(openIssues);
  const titled = title => own.filter(issue => issue.title === title).map(issue => issue.number);
  return {
    create: TITLES[status] && !titled(TITLES[status]).length ? TITLES[status] : null,
    // Any reading ends an outage, but only a matching ratio ends a mismatch.
    close: [...status === 'unavailable' ? [] : titled(TITLES.unavailable), ...status === 'match' ? titled(TITLES.mismatch) : []],
  };
}

export function planSplitIssues(alerts, openIssues) {
  const own = ownIssues(openIssues).filter(issue => issue.title.startsWith(SPLIT_TITLE));
  return {
    create: alerts.filter(({ title }) => !own.some(issue => issue.title === title)),
    close: own.filter(issue => !alerts.some(({ title }) => title === issue.title)).map(issue => issue.number),
  };
}

/** Without a reading of the splits, their issues are left as they are. */
async function reportIssues({ status, message }, alerts, env) {
  const issues = issuesClient(env);
  const openIssues = await issues.list();
  if (alerts) {
    const plan = planSplitIssues(alerts, openIssues);
    for (const alert of plan.create) await issues.open(alert.title, alert.message);
    for (const number of plan.close) await issues.close(number, 'Este split ya no falta en la lista.');
  }
  const plan = planIssues(status, openIssues);
  if (plan.create) await issues.open(plan.create, message);
  for (const number of plan.close) await issues.close(number, message);
}

/** A year, so that a split that was not loaded is still reported after some time. */
async function readChart(symbol) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`https://query${attempt % 2 + 1}.finance.yahoo.com/v8/finance/chart/${symbol}?range=1y&interval=1d&events=split`,
        { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`Yahoo Finance respondió HTTP ${response.status} para ${symbol}.`);
      const chart = await response.json();
      return { closes: closes(chart), splits: reportedSplits(chart) };
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise(done => setTimeout(done, attempt * 5_000));
    }
  }
}

async function main() {
  let result, alerts;
  try {
    const charts = await Promise.all(SYMBOLS.map(readChart));
    alerts = splitAlerts({ ibit: charts[0].splits, cedear: charts[1].splits });
    result = evaluateRatio(ratioFromCloses(charts.map(chart => chart.closes)));
  }
  catch (error) { result = { status: 'unavailable', message: `No se pudo controlar el ratio: ${error.message}` }; }
  const splitMessages = !alerts ? [] : alerts.length ? alerts.map(({ message }) => message) : ['No hay splits de IBIT ni de su CEDEAR sin cargar.'];
  const summary = [result.message, ...splitMessages].join('\n\n');
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  // With an issue as the alert the run stays green; it only fails when the alert itself cannot be sent.
  if (process.env.GITHUB_TOKEN) await reportIssues(result, alerts, process.env);
  else if (result.status !== 'match' || alerts.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
