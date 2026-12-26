import { navMarkup } from './content';
import { translator } from './i18n';
import { icon } from './icons';
import type { Market } from './market';
import { pageMeta, pagePath } from './page';
import type { Page } from './page';

export function headerMarkup(market: Market, page: Page): string {
  const t = translator(market);
  const preference = document.documentElement.dataset.themePreference ?? 'system';
  const themes = (['system', 'light', 'dark'] as const).map(theme => `<option value="${theme}" ${theme === preference ? 'selected' : ''}>${t(theme)}</option>`).join('');
  return `<header class="site-header">
    <a class="brand" href="${pagePath('converter', market)}" aria-label="${t('home')}"><span class="brand-mark">${icon('exchange')}</span><span>IBIT<span class="brand-to"> to </span>BTC</span></a>
    ${navMarkup(market, page)}
    <div class="header-actions">
      <label class="version-picker" for="version-select"><span class="sr-only">${t('version')}</span><select id="version-select"><option value="global" ${market === 'global' ? 'selected' : ''}>${t('versionGlobal')}</option><option value="ar" ${market === 'ar' ? 'selected' : ''}>${t('versionAr')}</option></select></label>
      <label class="theme-picker" for="theme-select"><span class="theme-label">${t('theme')}</span><select id="theme-select" aria-label="${t('themeLabel')}">${themes}</select></label>
    </div>
  </header>`;
}

export function dataBarMarkup(market: Market): string {
  const t = translator(market);
  return `<div class="data-bar"><span id="data-status" class="data-status">${t('loading')}</span><button id="refresh" class="refresh-button" type="button" aria-label="${t('refreshLabel')}">${icon('refresh')}<span>${t('refresh')}</span></button></div>`;
}

/** The title is only written in the HTML, because the price-target one depends on when it was published. */
export function setDocumentMeta(market: Market, page: Page): void {
  const t = translator(market);
  const { description } = pageMeta(page, market);
  document.documentElement.lang = market === 'ar' ? 'es-AR' : 'en';
  document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content = t(description);
}

/** Each version opens the same page in the other market. */
export function bindVersionPicker(market: Market, page: Page): void {
  const select = document.querySelector<HTMLSelectElement>('#version-select')!;
  select.addEventListener('change', () => {
    const version: Market = select.value === 'ar' ? 'ar' : 'global';
    // A history return can restore this document, including the select's current value.
    select.value = market;
    location.assign(pagePath(page, version));
  });
}

export function renderWarnings(list: HTMLElement, warnings: string[]): void {
  list.replaceChildren(...warnings.map(warning => {
    const item = document.createElement('li'); item.textContent = warning; return item;
  }));
  list.hidden = warnings.length === 0;
}
