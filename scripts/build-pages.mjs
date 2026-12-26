import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';
import { ratesEndpoint } from '../src/rates-endpoint.ts';
import { faqEntries, staticPageMarkup } from '../src/content.ts';
import { PAGES, pageMeta, pagePath } from '../src/page.ts';
import { pageTitle } from '../src/page-title.ts';
import { TITLE_PRICE_FILE, TITLE_PRICES } from '../shared/title-price.ts';
import { currentTitlePrice } from './title-price.mjs';
import analytics from '../src/analytics-config.json' with { type: 'json' };

const escape = text => text.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const plain = text => text.replace(/<[^>]*>/g, '');
// JSON inside a script element must not close it early.
const jsonLd = data => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

/** Describe the calculator and the visible FAQ of one market for search engines. */
export function structuredData({ page, market, origin, messages }) {
  const lang = market === 'ar' ? 'es' : 'en';
  const pageUrl = `${origin}${pagePath(page, market)}`;
  const inLanguage = market === 'ar' ? 'es-AR' : 'en';
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${pageUrl}#app`,
        name: page === 'converter' ? 'IBIT to BTC' : plain(messages[pageMeta(page, market).heading][lang]),
        url: pageUrl,
        description: messages[pageMeta(page, market).description][lang],
        inLanguage,
        applicationCategory: 'FinanceApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires JavaScript',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        author: { '@type': 'Person', name: 'Ezequiel Villordo', url: 'https://ezevillo.com/' },
      },
      {
        '@type': 'FAQPage',
        '@id': `${pageUrl}#faq`,
        url: pageUrl,
        inLanguage,
        mainEntity: faqEntries(page, market).map(({ question, answer }) => ({
          '@type': 'Question',
          name: plain(messages[question][lang]),
          acceptedAnswer: { '@type': 'Answer', text: plain(messages[answer][lang]) },
        })),
      },
    ],
  };
}

// Permanent redirects from the variants Cloudflare's html_handling answers with
// 307 to each canonical URL. Only these: the old Netlify paths are not kept.
export const canonicalRedirects = PAGES.flatMap(page => ['global', 'ar'].flatMap(market => {
  const path = pagePath(page, market);
  return [...path === '/' ? [] : [`${path.slice(0, -1)} ${path} 301`], `${path}index.html ${path} 301`];
}));

/** A static not-found page in both languages, without the calculator bundle. */
export function notFoundPage(template) {
  return template
    .replace(/<html lang="[^"]+"/, '<html lang="en"')
    .replace(/<title>[\s\S]*?<\/title>/, '<title>Page not found | IBIT to BTC</title>')
    .replace(/<meta name="description" content="[^"]*"\s*\/>/, '<meta name="description" content="This page does not exist. Go to the IBIT to BTC calculator." />')
    .replace(/<script type="module"[^>]*><\/script>\s*/, '')
    .replace(/<noscript>[\s\S]*?<\/noscript>/, '')
    .replace('</head>', '<meta name="robots" content="noindex" />\n  </head>')
    .replace('<div id="app"></div>', `<div id="app"><header class="site-header"><a class="brand" href="/">IBIT to BTC</a></header>
    <main id="main" class="main"><section class="intro" aria-labelledby="page-title"><span class="eyebrow">404</span><h1 id="page-title">This page does not exist.</h1>
    <p><a href="/">Go to the IBIT to BTC calculator</a></p>
    <p lang="es-AR">Esta página no existe. <a href="/ar/">Ir a la calculadora de CEDEAR de IBIT</a></p></section></main></div>`);
}

/** Generate every page in both root-hosted markets and their Cloudflare headers from a fresh Vite build. */
export async function buildPages({ distDirectory, siteUrl, production, gatewayUrl, titlePrice = TITLE_PRICES[0] }) {
  const dist = resolve(distDirectory);
  let origin;
  if (siteUrl) {
    const parsed = new URL(siteUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
      throw new Error('SITE_URL must be an HTTPS origin, without path, credentials or query.');
    }
    origin = parsed.origin;
  }
  if (production && !origin) throw new Error('Configure SITE_URL for production.');
  const endpoint = ratesEndpoint(gatewayUrl);
  if (production && !endpoint.startsWith('https://')) throw new Error('Configure VITE_RATES_API_URL for production.');
  const gatewayOrigin = gatewayUrl?.trim() ? new URL(endpoint).origin : '';
  const isPreview = !production;
  const messages = JSON.parse(await readFile(new URL('../src/messages.json', import.meta.url), 'utf8'));
  const template = await readFile(join(dist, 'index.html'), 'utf8');

  for (const pageName of PAGES) for (const market of ['global', 'ar']) {
    const lang = market === 'ar' ? 'es' : 'en';
    const url = pagePath(pageName, market);
    const globalPath = pagePath(pageName, 'global');
    const meta = pageMeta(pageName, market);
    const title = escape(pageTitle(pageName, market, titlePrice));
    const description = escape(messages[meta.description][lang]);
    const socialImage = market === 'ar' ? 'og-ibit-ar.png' : 'og-ibit.png';
    const socialImageAlt = market === 'ar' ? 'CEDEAR · IBIT ↔ BTC · sats · ARS · USD' : 'IBIT ↔ BTC · sats · USD';
    let page = template.replace(/<html lang="[^"]+"/, `<html lang="${market === 'ar' ? 'es-AR' : 'en'}"`)
      .replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`)
      .replace(/<meta name="description" content="[^"]*"\s*\/>/, `<meta name="description" content="${description}" />`)
      .replace(/<noscript>[\s\S]*?<\/noscript>/, `<noscript>${escape(messages[meta.noscript][lang])}</noscript>`)
      .replace('<div id="app"></div>', `<div id="app" data-market="${market}">${staticPageMarkup(market, pageName)}</div>`);
    const metadata = origin ? `<link rel="canonical" href="${origin}${url}" />
    <link rel="alternate" hreflang="en" href="${origin}${globalPath}" />
    <link rel="alternate" hreflang="es-AR" href="${origin}${pagePath(pageName, 'ar')}" />
    <link rel="alternate" hreflang="x-default" href="${origin}${globalPath}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="IBIT to BTC" />
    <meta property="og:locale" content="${market === 'ar' ? 'es_AR' : 'en_US'}" />
    <meta property="og:url" content="${origin}${url}" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:image" content="${origin}/${socialImage}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${socialImageAlt}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${origin}/${socialImage}" />
    <meta name="twitter:image:alt" content="${socialImageAlt}" />
    ${jsonLd(structuredData({ page: pageName, market, origin, messages }))}` : '';
    page = page.replace('</head>', `${metadata}${isPreview ? '<meta name="robots" content="noindex, nofollow" />' : ''}\n  </head>`);
    await mkdir(join(dist, url), { recursive: true });
    await writeFile(join(dist, url, 'index.html'), page);
  }

  const pageUrls = PAGES.flatMap(page => ['global', 'ar'].map(market => pagePath(page, market)));
  const sitemapUrl = origin ? `${origin}/sitemap.xml` : null;
  if (origin && !isPreview) {
    await writeFile(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pageUrls.map(path => `<url><loc>${origin}${path}</loc></url>`).join('')}</urlset>\n`);
    await writeFile(join(dist, '_redirects'), `${canonicalRedirects.join('\n')}\n`);
  }
  await writeFile(join(dist, TITLE_PRICE_FILE), `${JSON.stringify({ price: titlePrice })}\n`);
  // Served by not_found_handling "404-page" in wrangler.jsonc.
  await writeFile(join(dist, '404.html'), notFoundPage(template));
  await writeFile(join(dist, 'robots.txt'), isPreview ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\n${sitemapUrl ? `Sitemap: ${sitemapUrl}\n` : ''}`);
  const csp = `default-src 'self'; script-src 'self' ${new URL(analytics.scriptUrl).origin}; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'${gatewayOrigin ? ` ${gatewayOrigin}` : ''} ${analytics.collectorOrigin}; frame-ancestors 'none'; base-uri 'self'; form-action 'none'`;
  const headers = [
    `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), microphone=(), geolocation=()${isPreview ? '\n  X-Robots-Tag: noindex, nofollow' : ''}\n  Content-Security-Policy: ${csp}`,
    '/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
  ].join('\n') + '\n';
  await writeFile(join(dist, '_headers'), headers);
  console.log(`Built ${pageUrls.join(', ')}; gateway ${endpoint}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const env = loadEnv('production', process.cwd(), '');
  const production = process.argv.includes('--production');
  await buildPages({
    distDirectory: fileURLToPath(new URL('../dist/', import.meta.url)),
    siteUrl: env.SITE_URL,
    production,
    gatewayUrl: env.VITE_RATES_API_URL,
    // Only what is published depends on the current price.
    titlePrice: production ? await currentTitlePrice({ siteUrl: env.SITE_URL, gatewayUrl: env.VITE_RATES_API_URL }) : undefined,
  });
}
