# IBIT en ibit.ezevillo.com

Configuración del 2 de noviembre de 2026. Se publica desde la raíz; la versión
argentina está en `/ar/`. El portfolio enlaza el sitio y no interviene en sus
solicitudes. No se mantienen URLs, redirects ni configuraciones de Netlify.

```powershell
npm ci
npm test
npm run build:cloudflare
npm run gateway:test
npm run cloudflare:check
npm run refresh:test
```

## Activación pendiente

1. Configurar los secretos de Actions `CLOUDFLARE_API_TOKEN` y
   `CLOUDFLARE_ACCOUNT_ID`, con permisos para Workers y los Custom Domains de la
   zona. Usar la cuenta existente del gateway/KV. La zona debe estar activa en
   Cloudflare; el procedimiento común está en `../portfolio/docs/cloudflare-migration.md`.
2. Ejecutar `npm run gateway:deploy`. El gateway conserva su nombre y datos, pero
   atiende `/api/rates` y permite `Origin: https://ibit.ezevillo.com`. El build
   del frontend apunta a ese endpoint. No recrear KV ni Durable Objects.
3. Publicar desde `main` con el workflow o `npm run cloudflare:deploy`.
   `wrangler.jsonc` asocia `ibit.ezevillo.com` y publica directamente `dist/`.
4. Para activar el refresco, publicar inicialmente sin cron con
   `npx wrangler deploy --config refresh/wrangler.jsonc --env ""` y cargar la clave
   por entrada interactiva con
   `npx wrangler secret put FINNHUB_API_KEY --config refresh/wrangler.jsonc --env production`.
5. Desactivar la tarea antigua de Netlify. Activar luego el entorno `production`
   con `npx wrangler deploy --config refresh/wrangler.jsonc --env production`, o
   despachar el workflow con `deploy_refresh=true`. No dejar dos programadores.
   Los pushes comunes sólo publican el frontend; no activan ni actualizan el cron.
6. Revisar la primera ejecución, ambos mercados y los timestamps con
   `VITE_RATES_API_URL` configurada y `npm run check:production`. Verificar acceso
   a proveedores y CPU real: Free permite 10 ms de CPU por ejecución, sin contar
   la espera de red. Los tests locales usan fuentes simuladas.
7. Revisar la propiedad compartida de Umami para el nuevo subdominio. La
   configuración del cliente conserva ID/etiqueta y cambia su hostname permitido.

`refresh/worker.ts` recibe sólo eventos programados, usa el binding KV existente
y consulta una vez cada proveedor por ciclo. No expone HTTP ni una clave REST de
administración. `fetch` usa redirects manuales y rechaza 3xx sin seguirlos; un
ciclo fallido mantiene el snapshot y las actualizaciones parciales conservan las
fechas anteriores de los mercados que no pudieron actualizarse.
