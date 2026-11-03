import { defineConfig, loadEnv } from 'vite';
import type { Connect, Plugin } from 'vite';
import { handleLocalRates } from './server/local-rates.ts';
import { ratesEndpoint } from './src/rates-endpoint.ts';
import { marketFromPath } from './src/market.ts';
import { translator } from './src/i18n.ts';
import { html } from './src/view.ts';
import { staticPageMarkup } from './src/content.ts';

function ratesApi(): Plugin {
  const apiMiddleware: Connect.NextHandleFunction = async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/api/rates') return next();
    const response = await handleLocalRates(new Request(`http://localhost${req.url}`, { method: req.method }));
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(await response.text());
  };
  return {
    name: 'local-rates-api',
    configureServer(server) { server.middlewares.use(apiMiddleware); },
    configurePreviewServer(server) { server.middlewares.use(apiMiddleware); },
  };
}

function localizedHtml(): Plugin {
  return {
    name: 'localized-html',
    transformIndexHtml(source, context) {
      const path = context.originalUrl?.split('?')[0] ?? context.path;
      const market = marketFromPath(path);
      const t = translator(market);
      return (context.server ? source.replace('<div id="app"></div>', `<div id="app">${staticPageMarkup(market)}</div>`) : source)
        .replaceAll('__APP_LANG__', market === 'ar' ? 'es-AR' : 'en')
        .replaceAll('__APP_TITLE__', html(t(market === 'ar' ? 'pageTitleAr' : 'pageTitleGlobal')))
        .replaceAll('__APP_DESCRIPTION__', html(t(market === 'ar' ? 'pageDescriptionAr' : 'pageDescriptionGlobal')))
        .replaceAll('__APP_NOSCRIPT__', html(t(market === 'ar' ? 'noscriptAr' : 'noscriptGlobal')));
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  ratesEndpoint(env.VITE_RATES_API_URL);
  return {
    base: '/',
    plugins: [ratesApi(), localizedHtml()],
    build: { target: 'es2022', outDir: 'dist' },
  };
});
