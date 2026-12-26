import { translator } from './i18n.ts';
import type { MessageKey } from './i18n.ts';
import type { Market } from './market.ts';
import { PAGES, pageMeta, pagePath } from './page.ts';
import type { Page } from './page.ts';
import { averageMethodologyMarkup, html, methodologyMarkup, targetMethodologyMarkup } from './view.ts';

export interface FaqEntry { question: MessageKey; answer: MessageKey }
const faqs: Record<Page, Record<Market, FaqEntry[]>> = {
  converter: {
    global: [
      { question: 'faqAmountQuestionGlobal', answer: 'faqAmountAnswerGlobal' },
      { question: 'faqReverseQuestionGlobal', answer: 'faqReverseAnswerGlobal' },
      { question: 'faqWithdrawalQuestion', answer: 'faqWithdrawalAnswer' },
    ],
    ar: [
      { question: 'faqAmountQuestionAr', answer: 'faqAmountAnswerAr' },
      { question: 'faqReverseQuestionAr', answer: 'faqReverseAnswerAr' },
      { question: 'faqWithdrawalQuestion', answer: 'faqWithdrawalAnswer' },
    ],
  },
  average: {
    global: [
      { question: 'faqCombineQuestion', answer: 'faqCombineAnswer' },
      { question: 'faqCostQuestionGlobal', answer: 'faqCostAnswerGlobal' },
      { question: 'faqStorageQuestion', answer: 'faqStorageAnswer' },
    ],
    ar: [
      { question: 'faqCombineQuestion', answer: 'faqCombineAnswer' },
      { question: 'faqCostQuestionAr', answer: 'faqCostAnswerAr' },
      { question: 'faqPesosQuestion', answer: 'faqPesosAnswer' },
      { question: 'faqStorageQuestion', answer: 'faqStorageAnswer' },
    ],
  },
  target: {
    global: [
      { question: 'faqTargetQuestionGlobal', answer: 'faqTargetAnswerGlobal' },
      { question: 'faqTargetReverseQuestionGlobal', answer: 'faqTargetReverseAnswerGlobal' },
      { question: 'faqForecastQuestion', answer: 'faqForecastAnswerGlobal' },
    ],
    ar: [
      { question: 'faqTargetQuestionAr', answer: 'faqTargetAnswerAr' },
      { question: 'faqTargetReverseQuestionAr', answer: 'faqTargetReverseAnswerAr' },
      { question: 'faqTargetPesosQuestion', answer: 'faqTargetPesosAnswer' },
      { question: 'faqForecastQuestion', answer: 'faqForecastAnswerAr' },
    ],
  },
};
const faqTitles: Record<Page, MessageKey> = { converter: 'faqTitle', average: 'averageFaqTitle', target: 'targetFaqTitle' };
const methodologies: Record<Page, (market: Market) => string> = { converter: methodologyMarkup, average: averageMethodologyMarkup, target: targetMethodologyMarkup };

/** The visible questions, also used for structured data. */
export function faqEntries(page: Page, market: Market): FaqEntry[] {
  return faqs[page][market];
}

export function navMarkup(market: Market, page: Page): string {
  const t = translator(market);
  const labels: Record<Page, string> = { converter: t('navConverter'), average: t('navAverage'), target: t('navTarget') };
  return `<nav class="site-nav" aria-label="${t('navLabel')}">${PAGES.map(item => `<a href="${pagePath(item, market)}"${item === page ? ' aria-current="page"' : ''}>${labels[item]}</a>`).join('')}</nav>`;
}

export function introMarkup(market: Market, page: Page): string {
  const t = translator(market);
  const { eyebrow, heading, intro } = pageMeta(page, market);
  return `<section class="intro" aria-labelledby="page-title"><span class="eyebrow">${t(eyebrow)}</span><h1 id="page-title">${t(heading)}</h1><p>${t(intro)}</p></section>`;
}

export function averageLinkMarkup(market: Market): string {
  const t = translator(market);
  return `<p class="average-link">${t('averageLinkText')} <a href="${pagePath('average', market)}">${t('averageLink')}</a></p>`;
}

export function faqMarkup(market: Market, page: Page): string {
  const t = translator(market);
  return `<section class="faq" aria-labelledby="faq-title"><h2 id="faq-title">${t(faqTitles[page])}</h2>
    ${faqEntries(page, market).map(({ question, answer }) => `<details><summary>${t(question)}</summary><p>${t(answer)}</p></details>`).join('\n    ')}
  </section>`;
}

export function footerMarkup(market: Market, page: Page): string {
  const t = translator(market);
  return `<details class="privacy-details"><summary>${t('privacyTitle')}</summary><p>${t('privacyCalculations')}</p><p>${t('privacyAnalytics')}</p><p><a href="https://umami.is/privacy" target="_blank" rel="noopener noreferrer">${t('privacyProvider')}</a></p></details>
    <footer class="footer"><span>${t('privacy')}</span><a href="https://ezevillo.com/">${t('author')}</a></footer>
    <nav class="locale-links" aria-label="${t('version')}"><a href="${pagePath(page, 'global')}" lang="en"${market === 'global' ? ' aria-current="page"' : ''}>${t('versionGlobal')}</a><a href="${pagePath(page, 'ar')}" lang="es-AR"${market === 'ar' ? ' aria-current="page"' : ''}>${t('versionAr')}</a></nav>`;
}

/** Educational content stays available before JavaScript and when quotes are unavailable. */
export function staticPageMarkup(market: Market, page: Page = 'converter'): string {
  const t = translator(market);
  return `<header class="site-header"><a class="brand" href="${pagePath('converter', market)}">IBIT to BTC</a>${navMarkup(market, page)}</header>
    <main id="main" class="main">${introMarkup(market, page)}<p class="static-prompt">${html(t('staticPrompt'))}</p>
    ${faqMarkup(market, page)}<details class="methodology"><summary>${t('methodTitle')}</summary>${methodologies[page](market)}</details>
    ${footerMarkup(market, page)}</main>`;
}
