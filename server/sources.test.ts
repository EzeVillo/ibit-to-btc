import { describe, expect, it } from 'vitest';
import { manualCedearRatio } from './cedear-ratio';
import { parseHoldings, parseQuotes } from './sources';
import { fundFacts } from '../shared/test-fixtures';

describe('fuentes oficiales', () => {
  it('obtiene los BTC por cuota de la canasta oficial, con su fecha', () => {
    // iShares, 2026-12-24.
    const facts = fundFacts({ btc: 22.62797244998686, asOfDate: 20261224 });
    expect(parseHoldings(facts)).toEqual({ asOf: '2026-12-24', btcPerShare: '0.000565699311249672' });
  });
  it.each([null, [], {}, { error: 'BAD_REQUEST' }, fundFacts({ btc: 0 }), fundFacts({ btc: 40_000 }), fundFacts({ asOfDate: 20260231 }), fundFacts({ asOfDate: 0 })])('rechaza una ficha incompleta o inválida: %j', value => {
    expect(() => parseHoldings(value)).toThrow();
  });
  it.each([[80_000, 44.8], [120_000, 67.2], [400_000, 224], [20_000, 11.2], [4_000, 2.24]])('usa el tamaño de la canasta si cambia por un split (%s cuotas)', (sharesPerBasket, btc) => {
    expect(parseHoldings(fundFacts({ btc, sharesPerBasket })).btcPerShare).toBe('0.00056');
  });

  it('sigue un split que mantiene la canasta en 40.000 cuotas', () => {
    expect(parseHoldings(fundFacts({ btc: 11.2 })).btcPerShare).toBe('0.00028');
  });

  it('rechaza un tamaño que no sale de un split y los datos de días distintos', () => {
    expect(() => parseHoldings(fundFacts({ sharesPerBasket: 50_000 }))).toThrow('cuotas por canasta');
    const mixed = fundFacts();
    mixed.componentsByNameMap.keyFundFacts.containersByNameMap.default.dataPointsByNameMap.sharesOutstanding.asOfDate = 20261007;
    expect(() => parseHoldings(mixed)).toThrow('fechas distintas');
  });
  describe('con el informe nuevo publicado por partes', () => {
    const mixed = (dates: Record<string, number>, asOfDate = 20261231) => {
      const facts = fundFacts({ btc: 11.2, asOfDate });
      const points = facts.componentsByNameMap.keyFundFacts.containersByNameMap.default.dataPointsByNameMap;
      for (const [name, date] of Object.entries(dates)) points[name].asOfDate = date;
      return facts;
    };
    const report = { asOf: '2026-12-30', btcPerShare: '0.00056' };
    /** Hora argentina. La última respuesta válida fue 15 minutos antes, como en cada ciclo. */
    const at = (time: string, answeredMinutesAgo = 15) => {
      const now = Date.parse(`${time}:00-03:00`);
      return [{ ...report, holdingsFetchedAt: new Date(now - answeredMinutesAgo * 60_000).toISOString() }, now] as const;
    };
    it.each([
      ['las cuotas en circulación', { sharesOutstanding: 20261230 }],
      ['el patrimonio', { totalNetAssetsFundLevel: 20261230 }],
      ['todo menos la canasta', { sharesOutstanding: 20261230, totalNetAssetsFundLevel: 20261230, BasketBitcoinAmount: 20261230 }],
    ])('conserva el último completo si falta actualizar %s', (_, dates) => {
      expect(parseHoldings(mixed(dates), ...at('2026-12-31T22:30'))).toEqual(report);
    });
    it('espera hasta las 3 de la mañana siguiente, hora argentina', () => {
      const facts = mixed({ sharesOutstanding: 20261230 });
      expect(parseHoldings(facts, ...at('2027-01-01T02:59'))).toEqual(report);
      expect(() => parseHoldings(facts, ...at('2027-01-01T03:00'))).toThrow('fechas distintas');
    });
    it('no importa cuántos días pasaron desde el informe anterior', () => {
      expect(parseHoldings(mixed({ sharesOutstanding: 20261230 }, 20270104), ...at('2027-01-04T22:30'))).toEqual(report);
    });
    it('lo rechaza si no tenemos el último completo, sea más nuevo o más viejo', () => {
      for (const asOf of ['2026-12-29', '2026-12-31']) {
        const [previous, now] = at('2026-12-31T22:30');
        expect(() => parseHoldings(mixed({ sharesOutstanding: 20261230 }), { ...previous, asOf }, now)).toThrow('fechas distintas');
      }
    });
    it('sigue rechazándolo la noche siguiente si ya venía fallando', () => {
      expect(() => parseHoldings(mixed({ sharesOutstanding: 20261230 }, 20270104), ...at('2027-01-04T22:30', 19 * 60))).toThrow('fechas distintas');
    });
    it('usa el nuevo apenas está completo', () => {
      expect(parseHoldings(mixed({}), ...at('2026-12-31T23:00'))).toEqual({ asOf: '2026-12-31', btcPerShare: '0.00028' });
    });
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
