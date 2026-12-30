import { describe, expect, it } from 'vitest';
import type { Holding } from './average-cost';
import { decodeCsv, exportedAt, holdingsCsv, parseHoldingsCsv, purchaseKey } from './holdings-csv';
import type { Market } from './market';
import { fixture } from '../shared/test-fixtures';

const editedAt = '2026-12-29T15:00:00.000Z';
const holding = (type: Holding['type'], quantity: string, price: string, paid = '', more: Partial<Holding> = {}): Holding => ({ type, name: '', quantity, price, paid, editedAt, ...more });
const parse = (text: string, market: Market = 'ar') => parseHoldingsCsv(text, market, editedAt);
const roundTrip = (list: Holding[], market: Market = 'ar') => parse(`\uFEFF${holdingsCsv(list, market, fixture()[market]!)}`, market);

describe('importing an exported CSV', () => {
  it('gives back what was typed in Argentina, not what was calculated', () => {
    const list = [
      holding('cedear', '100', '4,37', '', { name: 'Mi "broker"; viejo\nnuevo' }),
      holding('cedear', '100', '', '437,01', { ccl: true }),
      // The calculated quantity has decimals that a CEDEAR does not accept.
      holding('cedear', '', '4,37', '500'),
      holding('btc', '0.008', '', '500'),
      holding('btc', '', '78000', '500'),
      holding('btc', '0.00000012', '78000,5'),
      holding('sats', '150000', '', '100'),
      holding('ibit', '3', '43,68'),
      holding('cedear', '10', '7000', '', { pesos: { dollar: '1600', bitcoin: '' } }),
      holding('btc', '0.001', '100000000', '', { pesos: { dollar: '', bitcoin: '78000' } }),
      holding('btc', '0.001', '', '100000', { pesos: { dollar: '1283,5', bitcoin: '' } }),
      // Unfinished purchases come back as they were.
      holding('cedear', '25', ''), holding('btc', '', '', '500'), holding('ibit', '2', '70000', '', { pesos: { dollar: '', bitcoin: '' } }),
      holding('btc', '', '', '', { name: 'Total' }),
    ];
    expect(roundTrip(list)).toEqual({ holdings: list, unreadable: 0 });
  });

  it('does the same internationally', () => {
    const list = [holding('ibit', '1.234567', '43.68'), holding('ibit', '', '43.5', '1000'), holding('btc', '0.5', '100.01', '', { name: 'Cold, wallet' }), holding('sats', '21', '65000')];
    expect(roundTrip(list, 'global')).toEqual({ holdings: list, unreadable: 0 });
  });

  it('still reads the files downloaded before importing existed', () => {
    // Renaming a column would leave them out.
    const ar = '\uFEFF"Nombre";"Tipo";"Cantidad";"Precio promedio USD";"Total pagado USD";"Bitcoin (BTC)";"Precio por BTC USD";"Valor hoy USD";"Ganancia USD";"Ganancia %";"Precio promedio en pesos";"Total pagado en pesos";"Precio por BTC en pesos";"Dólar de la compra"\r\n'
      + '"Broker";"CEDEAR (CCL)";"100";"4,37";"437,00";"0,0056";"78035,71";"";"";"";"";"";"";""\r\n"";"BTC";"0,001";"78000,00";"78,00";"0,001";"78000,00";"";"";"";"100000000";"100000,00";"100000000,00";"1282,05"\r\n'
      + '"Total";"";"";"";"515,00";"0,0066";"78030,30";"";"";"";"";"";"";""\r\n';
    expect(parse(ar)).toEqual({ unreadable: 0, holdings: [holding('cedear', '100', '4,37', '', { name: 'Broker', ccl: true }), holding('btc', '0.001', '100000000', '', { pesos: { dollar: '', bitcoin: '78000' } })] });
    const global = '"Name","Type","Quantity","Average price USD","Total paid USD"\r\n"","IBIT","2","43.68","87.36"\r\n';
    expect(parse(global, 'global')).toEqual({ unreadable: 0, holdings: [holding('ibit', '2', '43.68')] });
  });

  it('reads it after a spreadsheet saved it without quotes or trailing zeros', () => {
    const text = holdingsCsv([holding('btc', '0.008', '', '500'), holding('cedear', '100', '4,50')], 'ar', null).replaceAll('"', '').replaceAll(',00;', ';').replace('4,50', '4,5');
    const { holdings, unreadable } = parse(text)!;
    expect(unreadable).toBe(0);
    expect(holdings.map(item => purchaseKey(item, 'ar'))).toEqual([holding('btc', '0.008', '', '500'), holding('cedear', '100', '4,50')].map(item => purchaseKey(item, 'ar')));
  });

  it('leaves out a purchase instead of guessing its numbers', () => {
    const text = (cells: string) => `${holdingsCsv([], 'ar', null)};${cells}\r\n;CEDEAR;1;5;5,00`;
    for (const cells of ['CEDEAR;100;1.234,50;', 'CEDEAR;100;1.234;', 'BTC;1,2E-07;78000;', 'CEDEAR;100;5;900', 'DOGE;1;1;1', 'CEDEAR;-1;5;', 'CEDEAR;1,5;5;']) {
      expect(parse(text(cells))).toEqual({ holdings: [holding('cedear', '1', '5')], unreadable: 1 });
    }
  });

  it('does not accept another file, nor the one of the other version', () => {
    for (const text of ['', 'hola', 'a;b;c\n1;2;3', holdingsCsv([holding('ibit', '1', '43.68')], 'global', null)]) expect(parse(text)).toBeNull();
  });

  it('reads the encoding that spreadsheets use on Windows', () => {
    const latin = Uint8Array.from('Dólar', character => character.charCodeAt(0));
    expect(decodeCsv(latin.buffer)).toBe('Dólar');
    expect(decodeCsv(new TextEncoder().encode('Dólar').buffer as ArrayBuffer)).toBe('Dólar');
  });

  it('dates it by its name if it was saved again later', () => {
    const now = Date.parse('2026-12-29T15:00:00Z'); const later = Date.parse('2026-12-20T15:00:00Z');
    expect(exportedAt({ name: 'compras.csv', lastModified: later }, now)).toBe('2026-12-20T15:00:00.000Z');
    expect(exportedAt({ name: 'compras-bitcoin-2026-12-10 (1).csv', lastModified: later }, now)).toBe(new Date('2026-12-10T23:59:59').toISOString());
    expect(exportedAt({ name: 'compras-bitcoin-2026-99-99.csv', lastModified: now + 5000 }, now)).toBe(new Date(now).toISOString());
  });
});
