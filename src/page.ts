import type { MessageKey } from './i18n.ts';
import type { Market } from './market.ts';

export type Page = 'converter' | 'average' | 'target';
export const PAGES: Page[] = ['converter', 'average', 'target'];

const paths: Record<Page, Record<Market, string>> = {
  converter: { global: '/', ar: '/ar/' },
  average: { global: '/average-cost/', ar: '/ar/precio-promedio/' },
  target: { global: '/price-target/', ar: '/ar/precio-objetivo/' },
};

interface PageMeta { title: MessageKey; description: MessageKey; noscript: MessageKey; eyebrow: MessageKey; heading: MessageKey; intro: MessageKey }
const meta: Record<Page, Record<Market, PageMeta>> = {
  converter: {
    global: { title: 'pageTitleGlobal', description: 'pageDescriptionGlobal', noscript: 'noscriptGlobal', eyebrow: 'eyebrow', heading: 'headingGlobal', intro: 'introGlobal' },
    ar: { title: 'pageTitleAr', description: 'pageDescriptionAr', noscript: 'noscriptAr', eyebrow: 'eyebrow', heading: 'headingAr', intro: 'introAr' },
  },
  average: {
    global: { title: 'averagePageTitleGlobal', description: 'averagePageDescriptionGlobal', noscript: 'averageNoscript', eyebrow: 'averageEyebrow', heading: 'averageHeading', intro: 'averageIntroGlobal' },
    ar: { title: 'averagePageTitleAr', description: 'averagePageDescriptionAr', noscript: 'averageNoscript', eyebrow: 'averageEyebrow', heading: 'averageHeading', intro: 'averageIntroAr' },
  },
  target: {
    global: { title: 'targetPageTitleGlobal', description: 'targetPageDescriptionGlobal', noscript: 'targetNoscript', eyebrow: 'targetEyebrow', heading: 'targetHeadingGlobal', intro: 'targetIntroGlobal' },
    ar: { title: 'targetPageTitleAr', description: 'targetPageDescriptionAr', noscript: 'targetNoscript', eyebrow: 'targetEyebrow', heading: 'targetHeadingAr', intro: 'targetIntroAr' },
  },
};

export function pagePath(page: Page, market: Market): string {
  return paths[page][market];
}

/** The URL alone selects the page, with or without its trailing slash. */
export function pageFromPath(path: string): Page {
  const normalized = path.endsWith('/') ? path : `${path}/`;
  return PAGES.find(page => Object.values(paths[page]).includes(normalized)) ?? 'converter';
}

export function pageMeta(page: Page, market: Market): PageMeta {
  return meta[page][market];
}
