import { appPath } from './app-path.ts';
import { translator } from './i18n.ts';
import type { Market } from './market.ts';
import { html, methodologyMarkup } from './view.ts';

export function introMarkup(market: Market): string {
  const t = translator(market);
  return `<section class="intro" aria-labelledby="page-title"><span class="eyebrow">${t('eyebrow')}</span><h1 id="page-title">${t(market === 'ar' ? 'headingAr' : 'headingGlobal')}</h1><p>${t(market === 'ar' ? 'introAr' : 'introGlobal')}</p></section>`;
}

export function faqMarkup(market: Market): string {
  const t = translator(market);
  return `<section class="faq" aria-labelledby="faq-title"><h2 id="faq-title">${t('faqTitle')}</h2>
    <details><summary>${t(market === 'ar' ? 'faqAmountQuestionAr' : 'faqAmountQuestionGlobal')}</summary><p>${t(market === 'ar' ? 'faqAmountAnswerAr' : 'faqAmountAnswerGlobal')}</p></details>
    <details><summary>${t(market === 'ar' ? 'faqReverseQuestionAr' : 'faqReverseQuestionGlobal')}</summary><p>${t(market === 'ar' ? 'faqReverseAnswerAr' : 'faqReverseAnswerGlobal')}</p></details>
    <details><summary>${t('faqCostQuestion')}</summary><p>${t(market === 'ar' ? 'faqCostAnswerAr' : 'faqCostAnswerGlobal')}</p></details>
    <details><summary>${t('faqWithdrawalQuestion')}</summary><p>${t('faqWithdrawalAnswer')}</p></details>
  </section>`;
}

export function footerMarkup(market: Market, basePath: string): string {
  const t = translator(market);
  return `<details class="privacy-details"><summary>${t('privacyTitle')}</summary><p>${t('privacyCalculations')}</p><p>${t('privacyAnalytics')}</p><p><a href="https://umami.is/privacy" target="_blank" rel="noopener noreferrer">${t('privacyProvider')}</a></p></details>
    <footer class="footer"><span>${t('privacy')}</span><a href="https://ezevillo.com/">${t('author')}</a></footer>
    <nav class="locale-links" aria-label="${t('version')}"><a href="${appPath(basePath)}" lang="en"${market === 'global' ? ' aria-current="page"' : ''}>${t('versionGlobal')}</a><a href="${appPath(basePath, 'ar/')}" lang="es-AR"${market === 'ar' ? ' aria-current="page"' : ''}>${t('versionAr')}</a></nav>`;
}

/** Educational content stays available before JavaScript and when quotes are unavailable. */
export function staticPageMarkup(market: Market, basePath: string): string {
  const t = translator(market);
  return `<header class="site-header"><a class="brand" href="${appPath(basePath, market === 'ar' ? 'ar/' : '')}">IBIT to BTC</a></header>
    <main id="main" class="main">${introMarkup(market)}<p class="static-prompt">${html(t('staticPrompt'))}</p>
    ${faqMarkup(market)}<details class="methodology"><summary>${t('methodTitle')}</summary>${methodologyMarkup(market)}</details>
    ${footerMarkup(market, basePath)}</main>`;
}
