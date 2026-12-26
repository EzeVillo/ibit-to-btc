import { validateGlobalRates, validateRates } from '../src/rates.ts';
import type { GlobalRates, Rates } from '../src/rates.ts';
import type { Market } from '../src/market.ts';
import { BITCOIN_PRICE_MAX_AGE_MS, STALE_AFTER_MS, isCedearQuoteStuck } from './snapshot.ts';

/** Each problem has its own issue title, so a false alarm in one source cannot hide a failure in another. */
export const RATES_TITLES = {
  gateway: 'No responde el servicio de cotizaciones',
  refresh: 'No se está ejecutando la actualización de cotizaciones',
  holdings: 'Falla la consulta del informe de iShares',
  bitcoin: 'Falla la consulta del precio de Bitcoin (alternative.me)',
  bitcoinStuck: 'El precio de Bitcoin de alternative.me no se actualiza',
  cedear: 'Falla la consulta de los CEDEAR (Data912)',
  byma: 'Falla la consulta del horario de BYMA',
  cedearStuck: 'La cotización del CEDEAR de Data912 no se mueve',
};

export interface RatesProblem { key: keyof typeof RATES_TITLES; message: string }

const label = (timestamp: string) => new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires', hourCycle: 'h23',
}).format(new Date(timestamp));

/** Sources are checked every 15 minutes: more than 30 without a valid answer means at least two failures in a row. */
export function ratesProblems(ar: Rates, global: GlobalRates, now = Date.now()): RatesProblem[] {
  const outdated = (timestamp: string) => now - Date.parse(timestamp) > STALE_AFTER_MS;
  const problems: RatesProblem[] = [];
  const holdings = [ar, global].map(rates => rates.holdingsFetchedAt ?? rates.fetchedAt).sort()[0];
  if (outdated(holdings)) problems.push({ key: 'holdings', message: `La última consulta correcta del informe fue el ${label(holdings)}. La página sigue usando el informe del ${ar.asOf}.` });

  const bitcoin = global.ibitUsd;
  if (!bitcoin) problems.push({ key: 'bitcoin', message: 'No hay ningún precio guardado: la versión internacional no puede convertir a USD.' });
  else if (outdated(bitcoin.fetchedAt)) problems.push({ key: 'bitcoin', message: `La última consulta correcta fue el ${label(bitcoin.fetchedAt)}. La página sigue usando ese valor: USD ${bitcoin.price} por IBIT.` });
  else if (Date.parse(bitcoin.fetchedAt) - Date.parse(bitcoin.quotedAt) > BITCOIN_PRICE_MAX_AGE_MS) problems.push({ key: 'bitcoinStuck', message: `alternative.me responde, pero su precio es del ${label(bitcoin.quotedAt)}.` });

  const quotes = [['ARS', 'cedearArs'], ['USD MEP', 'cedearUsd'], ['USD CCL', 'cedearUsdCcl']] as const;
  const failed = quotes.filter(([, key]) => !ar[key] || outdated(ar[key].fetchedAt));
  const stuck = quotes.filter(([, key]) => ar[key] && isCedearQuoteStuck(key, ar[key]));
  if (failed.length) problems.push({ key: 'cedear', message: failed.map(([currency, key]) => ar[key]
    ? `${currency}: la última consulta correcta fue el ${label(ar[key].fetchedAt)} y la página sigue usando ${ar[key].price}.`
    : `${currency}: no hay ningún precio guardado.`).join('\n') });
  else if (stuck.length) problems.push({ key: 'cedearStuck', message: `Data912 responde, pero hay cotizaciones que no se mueven con el mercado abierto:\n${stuck
    .map(([currency, key]) => `${currency}: sigue en ${ar[key]!.price} desde el ${label(ar[key]!.quotedAt!)}.`).join('\n')}${
    ar.sessionSource === 'byma' ? '' : '\nNo se pudo consultar a BYMA si hoy hay rueda: si es feriado, es una falsa alarma.'}` });

  if (ar.sessionSource === 'estimated' && (!ar.sessionCheckedAt || outdated(ar.sessionCheckedAt))) problems.push({ key: 'byma', message: `${
    ar.sessionCheckedAt ? `La última consulta correcta fue el ${label(ar.sessionCheckedAt)}.` : 'Todavía no hubo ninguna consulta correcta.'
  } Los precios y los cálculos no cambian. Mientras tanto se supone que hay rueda de lunes a viernes, así que un feriado puede dar una falsa alarma. La consulta está en server/byma-session.ts.` });

  // A failed query is recorded in the snapshot. If everything is old and nothing was recorded, the refresh did not run.
  const sourcesDown = (['holdings', 'bitcoin', 'cedear'] as const).every(key => problems.some(problem => problem.key === key));
  if (sourcesDown && !ar.refreshFailures?.length && !global.refreshFailures?.length) {
    return [{ key: 'refresh', message: `Ninguna fuente se consulta desde el ${label(holdings)} y no quedó registrado ningún error: revisá el Worker ibit-rates-refresh en Cloudflare.` }];
  }
  return problems;
}

export async function checkRates(request: (market: Market) => Promise<Response>, now = Date.now()): Promise<RatesProblem[]> {
  const read = async (market: Market) => {
    const response = await request(market);
    if (!response.ok) throw new Error(`respondió HTTP ${response.status} para ${market}`);
    return response.json() as Promise<unknown>;
  };
  let ar: Rates;
  let global: GlobalRates;
  try {
    const [arBody, globalBody] = await Promise.all([read('ar'), read('global')]);
    ar = validateRates(arBody); global = validateGlobalRates(globalBody);
  } catch (error) {
    return [{ key: 'gateway', message: `El gateway no entregó datos válidos: ${error instanceof Error ? error.message : 'error desconocido'}. Quien abra la página ahora puede verla sin resultados.` }];
  }
  return ratesProblems(ar, global, now);
}
