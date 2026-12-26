import type { MessageKey } from './i18n.ts';
import type { Market } from './market.ts';

export type Page = 'converter' | 'average';
export const PAGES: Page[] = ['converter', 'average'];

const paths: Record<Page, Record<Market, string>> = {
  converter: { global: '/', ar: '/ar/' },
  average: { global: '/average-cost/', ar: '/ar/precio-promedio/' },
};

interface PageMeta { title: MessageKey; description: MessageKey; noscript: MessageKey }
const meta: Record<Page, Record<Market, PageMeta>> = {
  converter: {
    global: { title: 'pageTitleGlobal', description: 'pageDescriptionGlobal', noscript: 'noscriptGlobal' },
    ar: { title: 'pageTitleAr', description: 'pageDescriptionAr', noscript: 'noscriptAr' },
  },
  average: {
    global: { title: 'averagePageTitleGlobal', description: 'averagePageDescriptionGlobal', noscript: 'averageNoscript' },
    ar: { title: 'averagePageTitleAr', description: 'averagePageDescriptionAr', noscript: 'averageNoscript' },
  },
};

export function pagePath(page: Page, market: Market): string {
  return paths[page][market];
}

/** The URL alone selects the page, with or without its trailing slash. */
export function pageFromPath(path: string): Page {
  const normalized = path.endsWith('/') ? path : `${path}/`;
  return Object.values(paths.average).includes(normalized) ? 'average' : 'converter';
}

export function pageMeta(page: Page, market: Market): PageMeta {
  return meta[page][market];
}
