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
La guía común está en [docs/cloudflare-migration.md](https://github.com/EzeVillo/EzeVillo/blob/main/docs/cloudflare-migration.md).

## Refresco programado

El 2026-11-03 se creó `ibit-rates-refresh` sin cron, conectado al KV existente.
El usuario cargó personalmente `FINNHUB_API_KEY` como secreto de Production.
Se comprobó sólo su nombre y tipo cifrado, sin consultar el valor.

Antes de activar Cloudflare, se desactivó el proyecto anterior de Netlify
`neon-macaron-a52e5c`, que todavía ejecutaba `refresh-rates`. El panel confirmó
`Your project is currently disabled`; esta operación detiene sus funciones y es
reversible. Detener únicamente los builds no había detenido el programador.

Se publicó el entorno `production` con `*/15 * * * *`, cada 15 minutos, versión
`83127555-c258-4bdc-968f-22adcd2d6847`. El Worker no expone HTTP ni workers.dev.

La primera ejecución observada fue la de las 22:45 del 2026-11-03 (Argentina),
01:45 UTC del día siguiente. El tail de producción informó `Ok`, con
`arUpdated`, `globalUpdated` y ambas entradas de `quotesUpdated` en `true`.
La API pública confirmó fechas nuevas del mismo ciclo: internacional
`2026-11-04T01:45:37.778Z` y Argentina `2026-11-04T01:45:39.409Z`.
También avanzaron los timestamps de Finnhub y de las tres cotizaciones CEDEAR;
`npm run check:production` pasó para ambos mercados. Esto comprueba la cadena
programador → proveedores → KV → gateway sin depender del cron antiguo.

Para actualizar el código del refresco, usar
`npx wrangler deploy --config refresh/wrangler.jsonc --env production`, o
despachar el workflow con `deploy_refresh=true`. Conservar el secreto existente.
Los pushes comunes sólo publican el frontend; no actualizan el cron. El entorno
de nivel superior tiene `crons: []`: desplegarlo después de la activación
desprogramaría el mismo Worker y no es un entorno de preview independiente.

Los cambios del disparador pueden tardar hasta 15 minutos en propagarse por
Cloudflare. Observar el resultado real con el tail de producción y las fechas
públicas; la configuración guardada por sí sola no demuestra una ejecución.
Ver [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

Comprobar ambos mercados y sus timestamps con `VITE_RATES_API_URL` configurada
y `npm run check:production`. Los tests locales usan fuentes simuladas y no
sustituyen observar una ejecución real. El plan Free limita CPU, sin contar la
espera de red; revisar errores y consumo cuando cambien fuentes o procesamiento.

## Medición pendiente

Revisar la propiedad compartida de Umami para el nuevo subdominio. La
configuración del cliente conserva ID/etiqueta y limita su hostname permitido.

`refresh/worker.ts` recibe sólo eventos programados, usa el binding KV existente
y consulta una vez cada proveedor por ciclo. No expone HTTP ni una clave REST de
administración. `fetch` usa redirects manuales y rechaza 3xx sin seguirlos; un
ciclo fallido mantiene el snapshot y las actualizaciones parciales conservan las
fechas originales de cada fuente que no pudo actualizarse.

Los BTC por cuota salen de la API de la página del fondo (ver el README). Los
snapshots guardados con el CSV anterior de iShares se convierten al leerlos,
hasta la primera actualización. Cada mercado conserva
`holdingsFetchedAt`. Las
cotizaciones mantienen su propio `fetchedAt` y el valor estimado de IBIT
además `quotedAt`, la hora del precio de Bitcoin.
Los snapshots anteriores siguen siendo válidos y usan su fecha original como
referencia hasta una nueva verificación exitosa.

El refresco retiene por separado el informe y cada precio. Un fallo de una
fuente permite actualizar las otras. El ratio del CEDEAR se carga a mano
(ver [gateway-deployment.md](gateway-deployment.md#ratio-del-cedear-y-splits)). `refreshFailures`
identifica los datos que fallaron en el último ciclo y se limpia al recuperarse.
El `fetchedAt` general conserva la fecha en que se consultó el informe del fondo
para ese mercado. Los avisos detallan proveedor, valor retenido, última verificación
y efecto en las conversiones. La fecha del informe y la de una cotización
bursátil se distinguen de la hora de consulta al proveedor.
