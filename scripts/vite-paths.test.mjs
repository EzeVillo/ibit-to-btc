import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { describe, expect, it } from 'vitest';

describe('Vite HTML at the application root', () => {
  it('serves the theme, favicon, both markets and the local API from the root', async () => {
    const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null } });
    try {
      await server.listen();
      const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
      for (const [path, language, heading] of [
        ['/', 'en', 'How many IBIT shares equal one Bitcoin?'], ['/ar/', 'es-AR', '¿Cuánto Bitcoin representan tus CEDEAR de IBIT?'],
        ['/average-cost/', 'en', 'Bitcoin average cost calculator'], ['/ar/precio-promedio/', 'es-AR', 'Tu precio promedio de Bitcoin'],
        ['/price-target/', 'en', 'What will IBIT be worth if Bitcoin hits your price target?'], ['/ar/precio-objetivo/', 'es-AR', '¿Cuánto valdría el CEDEAR de IBIT si cambia Bitcoin?'],
      ]) {
        const page = await (await fetch(origin + path)).text();
        expect(page).toContain(`<html lang="${language}"`);
        expect(page).toContain('src="/theme.js"');
        expect(page).toContain('href="/favicon.svg"');
        expect(page).toContain(`<h1 id="page-title">${heading}</h1>`);
        expect(page).toContain('class="faq"');
      }
      const theme = await fetch(origin + '/theme.js');
      expect(theme.status).toBe(200);
      expect(await theme.text()).toBe(await readFile(new URL('../public/theme.js', import.meta.url), 'utf8'));
      const invalidQuery = await fetch(origin + '/api/rates?market=invalid');
      expect(invalidQuery.status).toBe(400);
      expect(await invalidQuery.json()).toMatchObject({ code: 'INVALID_MARKET' });
      const post = await fetch(origin + '/api/rates', { method: 'POST' });
      expect(post.status).toBe(405);
      expect(post.headers.get('allow')).toBe('GET');
    } finally { await server.close(); }
  });
});
