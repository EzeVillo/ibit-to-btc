// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assetsFor, getAmountInputRules } from './conversion';
import type { Asset } from './conversion';
import type { Market } from './market';
import { fixture } from '../shared/test-fixtures';

const { requestRates, registerTool } = vi.hoisted(() => ({ requestRates: vi.fn(), registerTool: vi.fn() }));
vi.mock('./rates-client', async importOriginal => ({ ...await importOriginal<object>(), requestRates }));
vi.mock('./webmcp', () => ({ registerConversionTool: registerTool }));

const field = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const amount = () => field<HTMLInputElement>('amount');

function enter(input: HTMLInputElement, value: string, inputType = 'insertReplacementText') {
  input.value = value;
  input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType }));
}

function type(input: HTMLInputElement, text: string) {
  const before = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: text });
  input.dispatchEvent(before);
  if (!before.defaultPrevented) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);
    input.setSelectionRange(start + text.length, start + text.length);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  }
}

function selectSource(asset: Asset, mobile: boolean) {
  if (mobile) {
    const select = field<HTMLSelectElement>('source-select');
    select.focus(); select.value = asset; select.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    const radio = document.querySelector<HTMLInputElement>(`input[name="source"][value="${asset}"]`)!;
    radio.focus(); radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

async function boot(market: Market, mobile = false, analytics = false) {
  vi.resetModules();
  vi.stubEnv('BASE_URL', '/');
  vi.stubGlobal('location', { hostname: analytics ? 'ibit.ezevillo.com' : 'localhost', pathname: `/${market === 'ar' ? 'ar/' : ''}`, assign: vi.fn() });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: mobile, addEventListener: vi.fn() })));
  document.head.innerHTML = '<meta name="description" content="">';
  document.body.innerHTML = '<div id="app"></div>';
  requestRates.mockReset(); requestRates.mockResolvedValue(fixture()[market]);
  registerTool.mockReset();
  await import('./main');
  expect(requestRates).toHaveBeenCalledWith(market);
  expect(document.querySelector('[data-result="btc"] output')!.textContent).toBe('0.00000000');
}

let documentListeners: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers();
  documentListeners = vi.spyOn(document, 'addEventListener');
});
afterEach(() => {
  delete window.ibitBeforeSend;
  for (const [type, listener, options] of documentListeners.mock.calls) {
    document.removeEventListener(type, listener, options);
  }
  vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe('meaningful calculator usage', () => {
  it.each(['ar', 'global'] as const)('counts successful user input once in %s, excluding defaults, invalid input, zero and automatic refreshes', async market => {
    const track = vi.fn(); vi.stubGlobal('umami', { track });
    await boot(market, false, true);
    field('ibit-analytics').dispatchEvent(new Event('load'));
    enter(amount(), '0');
    enter(amount(), 'invalid');
    field<HTMLButtonElement>('refresh').click();
    await Promise.resolve();
    expect(track).not.toHaveBeenCalled();
    enter(amount(), '17'); enter(amount(), '18');
    field<HTMLButtonElement>('refresh').click();
    await Promise.resolve();
    expect(track.mock.calls).toEqual([
      ['calculator_used', { project: 'ibit-to-btc', market, source: market === 'ar' ? 'cedear' : 'ibit' }],
    ]);
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/"17"|"18"/);
  });
});

for (const market of ['ar', 'global'] as const) {
  for (const mobile of [false, true]) {
    describe(`${market}, ${mobile ? 'mobile' : 'desktop'}: converter`, () => {
      it('clears the amount and its feedback', async () => {
        await boot(market, mobile);
        enter(amount(), '12'); type(amount(), 'x');
        expect(amount().value).toBe('12');
        expect(field('input-format-feedback').hidden).toBe(false);
        field<HTMLButtonElement>('clear').click();
        expect(amount().value).toBe('');
        expect(field('input-format-feedback').hidden).toBe(true);
        expect(document.activeElement).toBe(amount());
      });

      it('sets the keyboard and separator of each source through all transitions', async () => {
        await boot(market, mobile);
        // Visit every ordered pair, including numeric -> decimal -> numeric.
        for (const first of assetsFor(market)) {
          for (const next of assetsFor(market)) {
            selectSource(first, mobile); enter(amount(), '12');
            selectSource(next, mobile);
            amount().focus(); enter(amount(), '12');
            const rules = getAmountInputRules(next, market);
            expect(amount().inputMode).toBe(rules.separator ? 'decimal' : 'numeric');
            expect(amount().lang).toBe(rules.separator === '.' || market === 'global' ? 'en-US' : 'es-AR');
            type(amount(), rules.separator === '.' ? ',' : '.');
            if (rules.separator) {
              type(amount(), '5');
              expect(amount().value).toBe(`12${rules.separator}5`);
            } else expect(amount().value).toBe('12');
          }
        }
      });

      it('focuses the amount with its new format when using a result', async () => {
        await boot(market, mobile);
        enter(amount(), '12');
        document.querySelector<HTMLButtonElement>('button[data-source="btc"]')!.click();
        expect(document.activeElement).toBe(amount());
        expect(amount().inputMode).toBe('decimal'); expect(amount().lang).toBe('en-US');
      });

      it('links to the average-cost page instead of including it', async () => {
        await boot(market, mobile);
        const href = market === 'ar' ? '/ar/precio-promedio/' : '/average-cost/';
        expect(document.querySelector('.average-link a')!.getAttribute('href')).toBe(href);
        expect(document.querySelector('.average-cost')).toBeNull();
        expect(document.querySelector('.site-nav [aria-current="page"]')!.getAttribute('href')).toBe(market === 'ar' ? '/ar/' : '/');
      });

      it('leaves the version selector matching its page before navigation or a history return', async () => {
        await boot(market, mobile);
        const select = field<HTMLSelectElement>('version-select');
        select.value = market === 'ar' ? 'global' : 'ar';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        expect(location.assign).toHaveBeenCalledWith(`/${market === 'ar' ? '' : 'ar/'}`);
        expect(select.value).toBe(market);
      });
    });
  }
}

it('converts fractional IBIT shares and USD amounts in the international version without a rounding notice', async () => {
  await boot('global');
  const result = (asset: Asset) => document.querySelector(`[data-result="${asset}"] output`)!.textContent;
  enter(amount(), '12.5');
  expect([result('btc'), result('sats'), result('usd')]).toEqual(['0.00700000', '700000', '625.00']);
  expect(field('result-note').textContent).toContain('supports fractions');
  selectSource('usd', false); enter(amount(), '10');
  expect([result('ibit'), result('btc')]).toEqual(['0.2', '0.00011200']);
  expect(field('rounding-notice').hidden).toBe(true);
  selectSource('ibit', false);
  expect(amount().value).toBe('0.2'); expect(field('rounding-notice').hidden).toBe(true);
  const execute = registerTool.mock.calls[0][0] as (input: unknown) => unknown;
  expect(execute({ asset: 'usd', amount: '10' })).toMatchObject({ equivalents: { ibit: '0.2' }, rounding: null });
});

it('still rounds Argentine currency amounts to whole CEDEARs and shows the ratio without a date', async () => {
  requestRates.mockReset();
  await boot('ar');
  selectSource('ars', false); enter(amount(), '80');
  expect(document.querySelector('[data-result="cedear"] output')!.textContent).toBe('2');
  expect(field('rounding-notice').hidden).toBe(false);
  expect(field('rounding-notice').textContent).toContain('2 CEDEAR');
  expect(field('cedear-method').textContent).toBe('10 CEDEAR = 1 IBIT, según el programa de CEDEAR de Comafi. Lo cargamos a mano y, de lunes a viernes, lo comparamos con el que resulta de los precios de cierre.');
});

it('shows when the Argentine quotes were checked and when each one last moved', async () => {
  await boot('ar');
  expect(field('market-detail').textContent).toMatch(/IBIT: ARS 50,00\. Última consulta a Data912: 8 .+ 14:00 UTC-3\./);
  expect(field('market-detail').textContent).not.toContain('último movimiento:');
  const rates = fixture().ar!;
  requestRates.mockResolvedValue({ ...rates, cedearArs: { ...rates.cedearArs, quotedAt: '2026-10-08T16:45:00Z' } });
  field('refresh').click(); await vi.advanceTimersByTimeAsync(0);
  expect(field('market-detail').textContent).toMatch(/IBIT: ARS 50,00 \(último movimiento: 8 .+ 13:45 UTC-3\)\./);
});

it('shows the same two times in the international version', async () => {
  requestRates.mockReset();
  await boot('global');
  expect(field('market-detail').textContent).toMatch(/USD 50\.00 \(Bitcoin price: Oct 8, 2026, 17:00 UTC\)\. alternative\.me last checked: Oct 8, 2026, 17:00 UTC\./);
});

it('starts a fresh market state after international -> Argentina -> international navigation', async () => {
  for (const market of ['global', 'ar', 'global', 'ar'] as const) {
    await boot(market, true);
    expect(amount().value).toBe('0');
    expect([...field<HTMLSelectElement>('source-select').options].map(option => option.value)).toEqual(assetsFor(market));
    enter(amount(), '12');
  }
});

it.each([['global', 'https://alternative.me/crypto/'], ['ar', undefined]] as const)('credits the Bitcoin price next to the USD note only where it is used: %s', async (market, href) => {
  await boot(market);
  expect(document.querySelector<HTMLAnchorElement>('.currency-note a')?.href).toBe(href);
});
