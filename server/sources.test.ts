import { describe, expect, it } from 'vitest';
import { manualCedearRatio } from './cedear-ratio';
import { csvRow, parseHoldings, parseQuotes } from './sources';

const csv = `iShares Bitcoin Trust ETF
Fund Holdings as of,"Oct 05, 2026"
Shares Outstanding,"1,422,160,000.00"

Ticker,Name,Sector,Asset Class,Market Value,Weight (%),Notional Value,Quantity,Market Currency,Accrual Date
"BTC","BITCOIN","-","Alternative","68,712,220,343.18","100.00","68,712,220,343.18","806,037.57110","BTC","-"`;

describe('fuentes oficiales', () => {
  it('obtiene BTC y cuotas del mismo informe fechado, sin confundir valor de mercado con cantidad', () => {
    expect(parseHoldings(csv)).toEqual({ asOf: '2026-10-05', holdingsBtc: '806037.57110', sharesOutstanding: '1422160000.00' });
  });
  it('maneja CSV con comillas y falla si faltan campos esenciales', () => {
    expect(csvRow('"a,b","a""b",c')).toEqual(['a,b', 'a"b', 'c']);
    expect(() => parseHoldings(csv.replace('Shares Outstanding', 'Different field'))).toThrow();
    expect(() => parseHoldings(csv.replace('Oct 05, 2026', 'Feb 31, 2026'))).toThrow();
    expect(() => parseHoldings('<html>Error</html>')).toThrow();
  });
  it.each(['\n', '\r\n'])('lee notas legales con saltos de línea %j y comillas escapadas', newline => {
    const report = csv.replace(/\r?\n/g, newline);
    expect(parseHoldings(`${report}${newline}${newline}"Legal notice, with ""quotes""${newline}on multiple lines."${newline}`)).toEqual(parseHoldings(csv));
    expect(() => parseHoldings(`${report}${newline}"Unclosed${newline}notice`)).toThrow('incompleto');
  });
  it('convierte el ratio cargado a mano, y el valor vigente es válido', () => {
    expect(manualCedearRatio('20:1')).toEqual({ cedearRatio: '20:1', cedearsPerShare: '20' });
    expect(manualCedearRatio('1:2').cedearsPerShare).toBe('0.5');
    expect(() => manualCedearRatio()).not.toThrow();
  });
  it.each(['10', '0:1', '10:0', '10 : 1', '10,5:1', ''])('rechaza un error de carga del ratio: %j', ratio => {
    expect(() => manualCedearRatio(ratio)).toThrow('no es válido');
  });
  it('distingue IBIT en ARS, IBITD en MEP e IBITC en CCL', () => {
    const result = parseQuotes([{ symbol: 'IBIT', c: 7825 }, { symbol: 'IBITD', c: 5.09 }, { symbol: 'IBITC', c: 4.93 }], '2026-10-06T17:00:00Z');
    expect(result.cedearArs!.price).toBe('7825');
    expect(result.cedearUsd!.price).toBe('5.09');
    expect(result.cedearUsdCcl!.price).toBe('4.93');
  });
  it('detecta el último movimiento por precio u operaciones, aunque Data912 no informe su hora', () => {
    const read = (c: number, q_op: number | null, time: string, previous?: ReturnType<typeof parseQuotes>) =>
      parseQuotes([{ symbol: 'IBIT', c, q_op }], `2026-10-06T${time}:00Z`, previous);
    const first = read(7825, 10, '15:00');
    expect(first.cedearArs).toEqual({ price: '7825', fetchedAt: '2026-10-06T15:00:00Z', operations: 10, idleChecks: 0 });
    const same = read(7825, 10, '15:15', first);
    expect(same.cedearArs).not.toHaveProperty('quotedAt');
    const traded = read(7825, 11, '15:30', same);
    expect(traded.cedearArs!.quotedAt).toBe('2026-10-06T15:30:00Z');
    const still = read(7825, 11, '15:45', traded);
    expect(still.cedearArs).toMatchObject({ quotedAt: '2026-10-06T15:30:00Z', fetchedAt: '2026-10-06T15:45:00Z' });
    // The counter restarts with each session: that is not a movement, but its first trade is.
    const restarted = read(7825, 0, '16:00', still);
    expect(restarted.cedearArs!.quotedAt).toBe('2026-10-06T15:30:00Z');
    expect(read(7825, 1, '16:15', restarted).cedearArs!.quotedAt).toBe('2026-10-06T16:15:00Z');
    expect(read(7830, null, '16:15', restarted).cedearArs!.quotedAt).toBe('2026-10-06T16:15:00Z');
  });
  it('cuenta las consultas sin movimiento solo con el mercado abierto', () => {
    const read = (c: number, open: boolean, previous?: ReturnType<typeof parseQuotes>) => parseQuotes([{ symbol: 'IBIT', c, q_op: 5 }], '2026-10-06T15:00:00Z', previous, open);
    const idle = read(7825, true, read(7825, true, read(7825, true)));
    expect(idle.cedearArs!.idleChecks).toBe(2);
    const closed = read(7825, false, idle);
    expect(closed.cedearArs!.idleChecks).toBe(2);
    expect(read(7830, true, closed).cedearArs!.idleChecks).toBe(0);
  });
  it('no inventa CCL cuando IBITC no está disponible', () => {
    const result = parseQuotes([{ symbol: 'IBIT', c: 7825 }, { symbol: 'IBITD', c: 5.09 }], '2026-10-06T17:00:00Z');
    expect(result.cedearUsd!.price).toBe('5.09');
    expect(result.cedearUsdCcl).toBeNull();
  });
  it('marca cotizaciones faltantes o inválidas como no disponibles', () => {
    expect(parseQuotes([{ symbol: 'IBIT', c: 0 }], '2026-10-06T17:00:00Z')).toEqual({ cedearUsd: null, cedearUsdCcl: null, cedearArs: null });
    expect(() => parseQuotes({ error: 'Unreachable' }, '2026-10-06T17:00:00Z')).toThrow();
  });
});
