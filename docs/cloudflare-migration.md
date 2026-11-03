# IBIT en ibit.ezevillo.com

Estado comprobado el 3 de noviembre de 2026. Se publica desde la raíz; la versión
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

## Estado publicado y operación

El frontend está publicado en su Custom Domain y el gateway ya atiende
`/api/rates` con `Origin: https://ibit.ezevillo.com`. Se conservaron KV y Durable
Objects. Ambos mercados pasaron el verificador público de esquema y vigencia.
La zona está activa y los secretos de Actions fueron cargados por el usuario.

Los pushes a `main` publican `dist/` mediante el workflow. Para una publicación
manual, ejecutar `npm run build:cloudflare` y luego `npm run cloudflare:deploy`.
El gateway se verifica con `npm run gateway:test` y se publica por separado con
`npm run gateway:deploy`. Ambos despliegues reutilizan la cuenta existente.
La guía común está en `../portfolio/docs/cloudflare-migration.md`.

## Traslado pendiente del refresco

Los builds antiguos de Netlify están detenidos, pero eso no desactiva por sí solo
el programador. El cron nuevo permanece sin activar y requiere coordinación:

1. Publicar inicialmente sin cron con
   `npx wrangler deploy --config refresh/wrangler.jsonc` y cargar la clave
   por entrada interactiva con
   `npx wrangler secret put FINNHUB_API_KEY --config refresh/wrangler.jsonc --env production`.
2. Desactivar la tarea antigua de Netlify. Activar luego el entorno `production`
   con `npx wrangler deploy --config refresh/wrangler.jsonc --env production`, o
   despachar el workflow con `deploy_refresh=true`. No dejar dos programadores.
   Los pushes comunes sólo publican el frontend; no activan ni actualizan el cron.
3. Revisar la primera ejecución, ambos mercados y los timestamps con
   `VITE_RATES_API_URL` configurada y `npm run check:production`. Verificar acceso
   a proveedores y CPU real: Free permite 10 ms de CPU por ejecución, sin contar
   la espera de red. Los tests locales usan fuentes simuladas.
4. Retirar el sitio antiguo de Netlify después de comprobar el nuevo programador.

## Medición pendiente

Revisar la propiedad compartida de Umami para el nuevo subdominio. La
configuración del cliente conserva ID/etiqueta y limita su hostname permitido.

`refresh/worker.ts` recibe sólo eventos programados, usa el binding KV existente
y consulta una vez cada proveedor por ciclo. No expone HTTP ni una clave REST de
administración. `fetch` usa redirects manuales y rechaza 3xx sin seguirlos; un
ciclo fallido mantiene el snapshot y las actualizaciones parciales conservan las
fechas anteriores de los mercados que no pudieron actualizarse.
