# Gateway y snapshots de IBIT

```mermaid
flowchart LR
  Cron[Worker privado cada 15 min] --> Sources[Finnhub, iShares, Comafi y Data912]
  Cron --> KV[Cloudflare KV: rates:v1]
  Browser[ibit.ezevillo.com] --> Gateway[Gateway público /api/rates]
  Gateway --> Cache[Caché de respuestas]
  Gateway --> Coordinator[Durable Object privado]
  Coordinator --> KV
```

El gateway sólo lee snapshots; no posee Finnhub ni credenciales administrativas
de KV. Las visitas y reintentos nunca disparan actualizaciones. El refresco sólo
recibe eventos programados y conserva el snapshot cuando falla el ciclo.

## Cuenta y almacenamiento

Reutilizar la cuenta, namespace y Durable Object que ya figuran en
`gateway/wrangler.jsonc` y `refresh/wrangler.jsonc`. No recrearlos por el cambio
de dominio. La migración `new_sqlite_classes` debe conservarse en despliegues
posteriores. `RatesCoordinator` sólo se invoca mediante su binding privado.

En una instalación nueva, crear KV con `npx wrangler kv namespace create RATES_KV`
y configurar el mismo ID en ambos Workers. Para una carga manual de snapshot,
configurar las variables de `.env.example`: cuenta, namespace, token KV limitado
y Finnhub. El Worker programado usa un binding nativo y sólo requiere Finnhub;
no necesita ese token REST. Nunca usar variables `VITE_` para claves privadas.

## Gateway público

El gateway atiende exclusivamente `/api/rates`. `gateway/wrangler.jsonc` declara
`ALLOWED_ORIGIN=https://ibit.ezevillo.com`, sin path ni barra final.
No se autoriza el portfolio ni otros subdominios.

```sh
npm run gateway:test
npm run gateway:deploy
```

La API queda en
`https://ibit-rates-gateway.ezevillodev.workers.dev/api/rates`.
El frontend incorpora esa URL y su origen exacto en la CSP durante el build.
El gateway sigue disponible en workers.dev; las páginas tienen su Custom Domain.

Comprobado el 2026-11-03: el gateway publicado respondió para ambos mercados y
pasó la validación de esquema y vigencia mediante `check:production`.

## Snapshot inicial y cron

Para cargar datos reales manualmente con las credenciales locales configuradas:

```sh
npm run refresh:cloudflare
```

La activación de Finnhub y el cron privado se describe en
[cloudflare-migration.md](cloudflare-migration.md). Desactivar la tarea antigua
antes de activar la nueva para consultar a cada proveedor una sola vez por ciclo.
Al 2026-11-03, ese traslado del programador sigue pendiente; detener los builds
de Netlify no acredita que su función programada haya quedado desactivada.
Las pruebas locales no acreditan acceso a proveedores ni CPU en Cloudflare Free.

## Caché y límites

Las respuestas públicas tienen caché de 30 segundos. El coordinador comparte
lecturas y conserva datos válidos ante fallos; la propagación de KV y sus TTL
pueden retrasar un snapshot nuevo. Se mantienen las fechas y avisos de antigüedad.
El limitador permite 60 peticiones/minuto por IP y ubicación, antes de caché o
coordinador. CORS limita navegadores, no clientes sin Origin. Los parámetros y
métodos se validan antes de leer datos; no hay endpoint público de actualización.

## Desarrollo y comprobaciones

Para la aplicación local, dejar `VITE_RATES_API_URL` vacío, ejecutar
`npm run refresh:local` y luego `npm run dev`; el navegador sólo lee ese archivo.
Para probar el gateway local con un snapshot ya cargado:

```sh
npx wrangler kv key put rates:v1 --path work/rates-snapshot.json --binding RATES_KV --local --config gateway/wrangler.jsonc
npm run gateway:dev -- --var ALLOWED_ORIGIN:http://127.0.0.1:5173
```

Usar `VITE_RATES_API_URL=http://127.0.0.1:8787/api/rates` y reiniciar Vite.
Los tests comprueban ambos mercados, cien peticiones simultáneas, un único
coordinador, CORS y rate limiting. `npm run check:production` comprueba el gateway
publicado y fechas reales sin llamar directamente a proveedores.
