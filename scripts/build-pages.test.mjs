import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { buildPages } from './build-pages.mjs';

const directories = [];
afterEach(async () => {
  for (const path of directories.splice(0)) {
    const target = resolve(path);
    if (dirname(target) !== resolve(tmpdir()) || !basename(target).startsWith('ibit-pages-')) {
      throw new Error('Test cleanup must stay inside its temporary build directory.');
    }
    await rm(target, { recursive: true, force: true });
  }
});
async function fixture() {
  const distDirectory = await mkdtemp(join(tmpdir(), 'ibit-pages-'));
  directories.push(distDirectory);
  await mkdir(join(distDirectory, 'assets'));
  await writeFile(join(distDirectory, 'assets', 'app.js'), 'example bundle');
  await writeFile(join(distDirectory, 'theme.js'), 'example theme');
  await writeFile(join(distDirectory, 'favicon.svg'), '<svg/>');
  await writeFile(join(distDirectory, 'og-ibit.png'), 'example social cover');
  await writeFile(join(distDirectory, 'og-ibit-ar.png'), 'example Argentine social cover');
  await writeFile(join(distDirectory, 'index.html'), '<html lang="en"><head><title>Original</title><meta name="description" content="Original" /><script src="/theme.js"></script><script type="module" src="/assets/app.js"></script></head><body><div id="app"></div><noscript>Original</noscript></body></html>');
  return distDirectory;
}

describe('deployment at the application root', () => {
  it('generates both markets, root assets, matching SEO and a single CSP', async () => {
    const distDirectory = await fixture();
    await buildPages({ distDirectory, siteUrl: 'https://ibit.ezevillo.com', production: true, gatewayUrl: 'https://rates.workers.dev/api/rates' });
    const appDirectory = distDirectory;
    const page = await readFile(join(appDirectory, 'index.html'), 'utf8');
    const ar = await readFile(join(appDirectory, 'ar', 'index.html'), 'utf8');
    const average = await readFile(join(appDirectory, 'average-cost', 'index.html'), 'utf8');
    const averageAr = await readFile(join(appDirectory, 'ar', 'precio-promedio', 'index.html'), 'utf8');
    const target = await readFile(join(appDirectory, 'price-target', 'index.html'), 'utf8');
    const targetAr = await readFile(join(appDirectory, 'ar', 'precio-objetivo', 'index.html'), 'utf8');
    expect(page).toContain('<link rel="canonical" href="https://ibit.ezevillo.com/"');
    expect(ar).toContain('lang="es-AR"');
    expect(ar).toContain('<link rel="canonical" href="https://ibit.ezevillo.com/ar/"');
    expect(ar).toContain('hreflang="en" href="https://ibit.ezevillo.com/"');
    expect(ar).toContain('src="/assets/app.js"');
    expect(page).not.toContain('noindex');
    for (const [html, path, locale, heading, versions] of [
      [page, '/', 'en_US', 'IBIT shares', ['/', '/ar/']], [ar, '/ar/', 'es_AR', 'CEDEAR de IBIT', ['/', '/ar/']],
      [average, '/average-cost/', 'en_US', 'Bitcoin average cost calculator', ['/average-cost/', '/ar/precio-promedio/']],
      [averageAr, '/ar/precio-promedio/', 'es_AR', 'Tu precio promedio de Bitcoin', ['/average-cost/', '/ar/precio-promedio/']],
      [target, '/price-target/', 'en_US', 'What will IBIT be worth', ['/price-target/', '/ar/precio-objetivo/']],
      [targetAr, '/ar/precio-objetivo/', 'es_AR', '¿Cuánto valdría el CEDEAR de IBIT', ['/price-target/', '/ar/precio-objetivo/']],
    ]) {
      const document = new JSDOM(html).window.document;
      expect(document.querySelectorAll('h1')).toHaveLength(1);
      expect(document.querySelector('h1').textContent).toContain(heading);
      expect(document.querySelectorAll('.faq details').length).toBeGreaterThanOrEqual(3);
      expect(document.querySelector('.site-nav [aria-current="page"]').getAttribute('href')).toBe(path);
      expect(document.querySelector('link[rel="canonical"]').href).toBe(`https://ibit.ezevillo.com${path}`);
      expect([...document.querySelectorAll('link[rel="alternate"]')].map(link => new URL(link.href).pathname)).toEqual([...versions, versions[0]]);
      expect(document.querySelector('.methodology-content').textContent).toContain('iShares');
      expect(document.querySelector('.privacy-details')).not.toBeNull();
      expect([...document.querySelectorAll('.locale-links a')].map(a => a.getAttribute('href'))).toEqual(versions);
      expect(document.querySelectorAll('.locale-links [aria-current="page"]')).toHaveLength(1);
      expect(document.querySelector('script[src^="https://"]')).toBeNull();
      const meta = name => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.content;
      expect(meta('og:url')).toBe(`https://ibit.ezevillo.com${path}`);
      expect(meta('og:locale')).toBe(locale);
      expect(meta('og:title')).toBe(document.title);
      expect(meta('og:description')).toBe(meta('description'));
      expect(meta('twitter:title')).toBe(document.title);
      expect(meta('twitter:description')).toBe(meta('description'));
      const imageName = locale === 'es_AR' ? 'og-ibit-ar.png' : 'og-ibit.png';
      expect(meta('og:image')).toBe(`https://ibit.ezevillo.com/${imageName}`);
      expect(meta('twitter:image')).toBe(meta('og:image'));
      expect(meta('twitter:image:alt')).toBe(meta('og:image:alt'));
      expect(meta('og:image:alt').includes('CEDEAR')).toBe(locale === 'es_AR');
      expect(meta('twitter:card')).toBe('summary_large_image');
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      expect(scripts).toHaveLength(1);
      const graph = JSON.parse(scripts[0].textContent)['@graph'];
      const app = graph.find(node => node['@type'] === 'WebApplication');
      const faq = graph.find(node => node['@type'] === 'FAQPage');
      expect(app.url).toBe(`https://ibit.ezevillo.com${path}`);
      expect(app.description).toBe(meta('description'));
      expect(app.inLanguage).toBe(locale === 'es_AR' ? 'es-AR' : 'en');
      // The structured FAQ must repeat the visible questions, in the same order.
      expect(faq.mainEntity.map(entry => entry.name)).toEqual([...document.querySelectorAll('.faq summary')].map(summary => summary.textContent));
      expect(faq.mainEntity.every(entry => entry.acceptedAnswer.text.length > 40 && !entry.acceptedAnswer.text.includes('<'))).toBe(true);
    }
    expect(new JSDOM(page).window.document.querySelector('h1').textContent).toBe('How many IBIT shares equal one Bitcoin?');
    expect(page).toContain('<title>IBIT to BTC Calculator: How Many IBIT Shares per Bitcoin?</title>');
    expect(await readFile(join(appDirectory, 'og-ibit.png'), 'utf8')).toBe('example social cover');
    expect(await readFile(join(appDirectory, 'og-ibit-ar.png'), 'utf8')).toBe('example Argentine social cover');
    expect(await readFile(join(appDirectory, 'assets', 'app.js'), 'utf8')).toBe('example bundle');
    expect(await readFile(join(appDirectory, 'theme.js'), 'utf8')).toBe('example theme');
    // Only the canonical variants, all permanent; never the old Netlify paths.
    expect(await readFile(join(distDirectory, '_redirects'), 'utf8')).toBe('/index.html / 301\n/ar /ar/ 301\n/ar/index.html /ar/ 301\n'
      + '/average-cost /average-cost/ 301\n/average-cost/index.html /average-cost/ 301\n'
      + '/ar/precio-promedio /ar/precio-promedio/ 301\n/ar/precio-promedio/index.html /ar/precio-promedio/ 301\n'
      + '/price-target /price-target/ 301\n/price-target/index.html /price-target/ 301\n'
      + '/ar/precio-objetivo /ar/precio-objetivo/ 301\n/ar/precio-objetivo/index.html /ar/precio-objetivo/ 301\n');
    const notFound = new JSDOM(await readFile(join(distDirectory, '404.html'), 'utf8')).window.document;
    expect(notFound.querySelector('meta[name="robots"]').content).toBe('noindex');
    expect(notFound.querySelector('link[rel="canonical"]')).toBeNull();
    expect(notFound.querySelector('script[type="module"]')).toBeNull();
    expect(notFound.querySelectorAll('h1')).toHaveLength(1);
    expect([...notFound.querySelectorAll('main a')].map(a => a.getAttribute('href'))).toEqual(['/', '/ar/']);
    const sitemap = await readFile(join(appDirectory, 'sitemap.xml'), 'utf8');
    for (const path of ['/', '/ar/', '/average-cost/', '/ar/precio-promedio/', '/price-target/', '/ar/precio-objetivo/']) expect(sitemap).toContain(`<loc>https://ibit.ezevillo.com${path}</loc>`);
    expect(await readFile(join(distDirectory, 'robots.txt'), 'utf8')).toContain('Sitemap: https://ibit.ezevillo.com/sitemap.xml');
    expect(await readFile(join(distDirectory, '_headers'), 'utf8')).toContain('/assets/*');
    expect(await readFile(join(distDirectory, '_headers'), 'utf8')).toContain("connect-src 'self' https://rates.workers.dev");
    expect(await readFile(join(distDirectory, '_headers'), 'utf8')).toContain("script-src 'self' https://cloud.umami.is;");
    expect(await readFile(join(distDirectory, '_headers'), 'utf8')).toContain('https://gateway.umami.is;');
    expect((await readFile(join(distDirectory, '_headers'), 'utf8')).match(/^\/\*$/gm)).toHaveLength(1);
  });
  it.each([
    [undefined, 100_000, '$100K, $200K or $1 Million', 'USD 100.000, 200.000 o 1 millón'],
    [150_000, 150_000, '$150K, $200K or $1 Million', 'USD 150.000, 200.000 o 1 millón'],
  ])('writes the price-target titles and the price they start with (%s)', async (titlePrice, published, global, ar) => {
    const distDirectory = await fixture();
    await buildPages({ distDirectory, siteUrl: 'https://ibit.ezevillo.com', production: true, gatewayUrl: 'https://rates.workers.dev/api/rates', titlePrice });
    expect(await readFile(join(distDirectory, 'price-target', 'index.html'), 'utf8')).toContain(`<title>IBIT Price if Bitcoin Hits ${global}</title>`);
    expect(await readFile(join(distDirectory, 'ar', 'precio-objetivo', 'index.html'), 'utf8')).toContain(`<title>Precio del CEDEAR de IBIT si Bitcoin llega a ${ar}</title>`);
    expect(JSON.parse(await readFile(join(distDirectory, 'title-price.json'), 'utf8'))).toEqual({ price: published });
  });
  it('prevents previews from being indexed, including static assets', async () => {
    const distDirectory = await fixture();
    await buildPages({ distDirectory, siteUrl: 'https://ibit.ezevillo.com', production: false });
    expect(await readFile(join(distDirectory, 'index.html'), 'utf8')).toContain('noindex, nofollow');
    expect(await readFile(join(distDirectory, 'robots.txt'), 'utf8')).toContain('Disallow: /');
    expect(await readFile(join(distDirectory, '_headers'), 'utf8')).toContain('X-Robots-Tag: noindex, nofollow');
    expect(await readdir(distDirectory)).not.toContain('_redirects');
    expect(await readdir(distDirectory)).not.toContain('sitemap.xml');
    expect(await readFile(join(distDirectory, '404.html'), 'utf8')).toContain('noindex');
  });
  it.each(['https://ibit.ezevillo.com/path/', 'http://ibit.ezevillo.com', 'https://user:password@ibit.ezevillo.com', 'https://ibit.ezevillo.com?x=1'])('rejects invalid SITE_URL %s before writing pages', async siteUrl => {
    const distDirectory = await fixture();
    await expect(buildPages({ distDirectory, siteUrl, production: true })).rejects.toThrow('SITE_URL');
    expect(await readdir(distDirectory)).toContain('index.html');
  });
  it('requires an origin and an HTTPS gateway for production before writing pages', async () => {
    const distDirectory = await fixture();
    await expect(buildPages({ distDirectory, production: true })).rejects.toThrow('SITE_URL');
    await expect(buildPages({ distDirectory, siteUrl: 'https://ibit.ezevillo.com', production: true })).rejects.toThrow('VITE_RATES_API_URL');
    await expect(buildPages({ distDirectory, siteUrl: 'https://ibit.ezevillo.com', production: true, gatewayUrl: 'http://127.0.0.1:8787/api/rates' })).rejects.toThrow('VITE_RATES_API_URL');
    expect(await readdir(distDirectory)).toContain('index.html');
  });
});
