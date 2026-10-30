# IBIT: frontend y refresco privado en Cloudflare

Preparado localmente el 29 de octubre de 2026; no implica que ya esté publicado.
La guía de coordinación del dominio está en `../portfolio/docs/cloudflare-migration.md`.

## Frontend

`wrangler.jsonc` publica `dist/` como `ezevillo-ibit-to-btc`. El portfolio usa el
service binding `IBIT`, conservando `/ibit-to-btc/` y `/ibit-to-btc/ar/`, sus
assets, canonical, sitemap y CSP. La API pública sigue siendo
`ibit-rates-gateway.ezevillodev.workers.dev`; no se interpone el portfolio.

```powershell
npm ci
npm test
npm run build:cloudflare
npm run gateway:test
npm run cloudflare:check
npm run refresh:test
# Sólo al decidir publicar:
npm run cloudflare:deploy
```

`build:cloudflare` fija el dominio y el prefijo de producción y permite
sobrescribir `VITE_RATES_API_URL` si cambia el gateway. El build verifica esa
configuración y no consulta proveedores. `cloudflare:check` comprueba tipos y
empaqueta frontend y cron sin publicarlos.

El workflow `deploy-cloudflare.yml` publica sólo el frontend en pushes a `main`.
Configurar los secretos de Actions `CLOUDFLARE_API_TOKEN` y
`CLOUDFLARE_ACCOUNT_ID` de la misma cuenta que el gateway y el namespace existente.
No hace falta volver a publicar ni recrear el gateway, sus Durable Objects o KV.

## Refresco cada 15 minutos

`refresh/worker.ts` reutiliza `refreshRates`, valida la clave privada y lee y
escribe `rates:v1` usando el binding `RATES_KV` existente. La clave de Finnhub se
pasa explícitamente al colector. No hay handler HTTP público, reintentos ni
credenciales administrativas de KV en ese Worker. Las cotizaciones parciales y
sus fechas conservan las reglas actuales.

La configuración por defecto de `refresh/wrangler.jsonc` **no tiene cron**.
El entorno `production` usa el mismo nombre `ibit-rates-refresh` y activa
`*/15 * * * *`. No desplegar la configuración sin entorno después de activarlo:
quitaría su programación. Los secretos se conservan entre despliegues.

Procedimiento para cambiar de programador:

1. Publicar inicialmente sin cron:
   `npx wrangler deploy --config refresh/wrangler.jsonc --env ""`.
2. Cargar la clave privada por entrada interactiva, sin escribirla en comandos,
   archivos versionados ni variables `VITE_`:
   `npx wrangler secret put FINNHUB_API_KEY --config refresh/wrangler.jsonc --env production`.
3. Comprobar la ejecución y los límites en Cloudflare antes de dar por válida la
   sustitución. Free limita CPU a 10 ms por ejecución; la espera de red no cuenta,
   pero el parseo de HTML/CSV sí. Las pruebas locales con fuentes simuladas no
   acreditan acceso ni CPU con los proveedores reales desde Cloudflare.
4. Detener la programación de `refresh-rates` de Netlify antes de activar la de
   Cloudflare. Si la cuenta bloqueada no permite retirarla, resolver ese paso
   antes de dejar activos dos programadores. Conservar su código como respaldo.
5. Activar con
   `npx wrangler deploy --config refresh/wrangler.jsonc --env production`, o
   despachar manualmente el workflow con `deploy_refresh=true`. Los pushes
   normales no activan ni actualizan este Worker.
6. Revisar la primera ejecución y `npm run check:production` con la URL del
   gateway configurada: ambos mercados y sus fechas deben ser recientes.

Para detener el cron en una recuperación, desplegar la configuración sin
entorno (crons vacíos) antes de reactivar Netlify. No borrar el namespace KV.

## Fuentes

- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/).
- [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
- [Límites de CPU](https://developers.cloudflare.com/workers/platform/limits/).
