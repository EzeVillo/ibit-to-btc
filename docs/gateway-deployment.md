# Gateway y snapshots de IBIT

```mermaid
flowchart LR
  Cron[Worker privado cada 15 min] --> Sources[alternative.me, iShares y Data912]
  Cron --> KV[Cloudflare KV: rates:v1]
  Browser[ibit.ezevillo.com] --> Gateway[Gateway público /api/rates]
  Gateway --> Cache[Caché de respuestas]
  Gateway --> Coordinator[Durable Object privado]
  Coordinator --> KV
```

El gateway sólo lee snapshots; no posee credenciales administrativas
de KV. Las visitas y reintentos nunca disparan actualizaciones. El refresco sólo
recibe eventos programados y conserva el snapshot cuando falla el ciclo.

## Cuenta y almacenamiento

Reutilizar la cuenta, namespace y Durable Object que ya figuran en
`gateway/wrangler.jsonc` y `refresh/wrangler.jsonc`. No recrearlos por el cambio
de dominio. La migración `new_sqlite_classes` debe conservarse en despliegues
posteriores. `RatesCoordinator` sólo se invoca mediante su binding privado.

En una instalación nueva, crear KV con `npx wrangler kv namespace create RATES_KV`
y configurar el mismo ID en ambos Workers. Para una carga manual de snapshot,
configurar las variables de `.env.example`: cuenta, namespace y token KV
limitado. El Worker programado usa un binding nativo y no necesita credenciales. Nunca usar variables `VITE_` para claves privadas.

## Gateway público

El gateway atiende exclusivamente `/api/rates`. `gateway/wrangler.jsonc` declara
`ALLOWED_ORIGIN=https://ibit.ezevillo.com`, sin path ni barra final.
No se autoriza el portfolio ni otros subdominios.

```sh
npm run gateway:test
npm run gateway:deploy
```

El workflow «Publicar IBIT en Cloudflare» también lo publica, antes que el Worker de
actualización, cuando se ejecuta con `deploy_refresh` activado.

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

El cron privado está activado cada 15 minutos desde el 2026-11-03. El proyecto
anterior de Netlify quedó desactivado antes de habilitar el cron nuevo. El estado y las comprobaciones
del traslado están en [cloudflare-migration.md](cloudflare-migration.md).
Las pruebas locales no acreditan acceso a proveedores ni CPU en Cloudflare Free.

## Ratio del CEDEAR

El sitio de Comafi responde con un CAPTCHA a las consultas automáticas, así que el
ratio está cargado a mano en `server/cedear-ratio.ts`. Solo se toca cuando cambia;
la página muestra la relación, sin fecha ni aviso de antigüedad.

El workflow «Controlar ratio del CEDEAR» (`npm run ratio:check` en local) lo calcula de
lunes a viernes dos veces: a las 19:15 de Argentina lo inicia el Worker `ibit-ratio-check`
y a las 20:45 el horario del propio workflow, por si algo falla o los precios se demoran. Los CEDEAR operan [hasta las 18:00](https://www.byma.com.ar/mercado/horarios) y el cierre oficial de Wall Street es a
las 17:00 o a las 18:00 según la época del año, así que a esa hora ya cerraron los dos:

```text
CCL = GGAL en pesos × 10 / GGAL en dólares
CEDEAR por cuota = IBIT en dólares × CCL / CEDEAR de IBIT en pesos
```

Usa el último día en que cerraron ambos mercados, redondeado al entero, con precios de
Yahoo Finance. Un solo cierre permite avisar el mismo día del cambio, a costa de alguna
posible falsa alarma: en dos años de cierres dio entre 9,51 y 10,44. Si el ratio cargado
pasara de 10:1 a 20:1 o más, las falsas alarmas serían más frecuentes.

Las ruedas nocturnas de Nasdaq y NYSE Arca, vigentes desde el 6/12/2026, no cambian la
cuenta: el cierre oficial sigue siendo la subasta de las 16:00 de Nueva York.

Si el ratio no coincide, o si no puede leer los precios, abre un issue asignado al dueño
del repositorio y la ejecución queda en verde. No repite un aviso que sigue abierto y lo
cierra cuando el problema se resuelve. Solo falla la ejecución si no pudo completarse o
no pudo gestionar el aviso. El control nunca cambia el ratio ni afecta a la página.

GitHub desactiva los workflows programados de un repositorio público tras 60 días sin
actividad. Por eso `ibit-ratio-check` (`ratio-check/worker.ts`) lo habilita antes de
iniciarlo. No comparte código, horario ni credenciales con el Worker de precios.

Usa el secreto `GITHUB_ACTIONS_TOKEN`: un token *fine-grained* de GitHub limitado a este
repositorio, con permiso «Actions: Read and write» y sin vencimiento. En el panel de
Cloudflare hay que cargarlo como **Secret**: una variable de tipo «Text» se borra en la
siguiente publicación. Si falta o deja de servir, la ejecución figura como fallida en
Cloudflare y continúa el control de las 20:45, sujeto a los 60 días.

Para publicarlo, ejecutar «Publicar IBIT en Cloudflare» con `deploy_ratio_check` activado.

Para actualizar el ratio:

1. Copiar el ratio nuevo del [programa de Comafi](https://www.comafi.com.ar/custodiaglobal/Programas-CEDEARs-2483.note.aspx) en `CEDEAR_RATIO`.
2. Hacer commit y push a `main`.
3. Ejecutar el workflow «Publicar IBIT en Cloudflare» con `deploy_refresh` activado:
   el push solo publica el frontend y el ratio lo escribe el Worker de actualización.
   El valor nuevo aparece en el siguiente ciclo del cron.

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
