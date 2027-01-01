# Gateway y snapshots de IBIT

```mermaid
flowchart LR
  Cron[Worker privado cada 15 min] --> Sources[alternative.me, iShares, Data912 y BYMA]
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

## Ratio del CEDEAR y splits

El sitio de Comafi responde con un CAPTCHA a las consultas automáticas, así que el
ratio está cargado a mano en `src/split-events.ts`, junto con los splits de IBIT. Solo se
toca cuando hay uno; la página muestra la relación, sin fecha ni aviso de antigüedad.

El workflow «Controlar ratio del CEDEAR» (`npm run ratio:check` en local) lo calcula de
lunes a viernes dos veces: a las 19:15 de Argentina lo inicia el Worker `ibit-checks`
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

La misma consulta trae los splits que Yahoo informa de IBIT y de su CEDEAR en el último año
(en el CEDEAR incluyen los cambios de ratio). Si alguno no está en `src/split-events.ts`, o
está con otro factor, abre un aviso por cada fecha. Hace falta porque un split de IBIT puede
dejar igual el ratio. Es una red de seguridad: no se sabe si Yahoo los informa antes del día
del split, así que conviene cargarlos cuando se anuncian. Si uno es un error de Yahoo, dejar
el aviso abierto para que no se repita.

Si el ratio no coincide, o si no puede leer los precios, abre un issue asignado al dueño
del repositorio y la ejecución queda en verde. No repite un aviso que sigue abierto y lo
cierra cuando el problema se resuelve. Solo falla la ejecución si no pudo completarse o
no pudo gestionar el aviso. El control nunca cambia el ratio ni carga splits, ni afecta a la página.

GitHub desactiva los workflows programados de un repositorio público tras 60 días sin
actividad. Por eso `ibit-checks` (`checks/worker.ts`) lo habilita antes de
iniciarlo, y mantiene habilitado también «Controlar cotizaciones». No comparte horario ni
credenciales con el Worker de precios.

Usa el secreto `GITHUB_ACTIONS_TOKEN`: un token *fine-grained* de GitHub limitado a este
repositorio, con permiso «Actions: Read and write» y sin vencimiento. En el panel de
Cloudflare hay que cargarlo como **Secret**: una variable de tipo «Text» se borra en la
siguiente publicación. Si falta o deja de servir, la ejecución figura como fallida en
Cloudflare y continúa el control de las 20:45, sujeto a los 60 días.

Para publicarlo, ejecutar «Publicar IBIT en Cloudflare» con `deploy_checks` activado.

Cuando IBIT anuncie un split o cambie el ratio del CEDEAR:

1. Confirmar el split en el sitio de iShares y el ratio en el [programa de Comafi](https://www.comafi.com.ar/custodiaglobal/Programas-CEDEARs-2483.note.aspx).
   Un split de IBIT no implica que cambie el ratio, ni al revés.
2. Agregar el evento al final de `SPLITS`, sin tocar los anteriores ni `FIRST_CEDEAR_RATIO`:

   ```ts
   {
     date: '2027-03-15', // Primer día que opera en las unidades nuevas.
     ibit: '2:1', // Cuotas después:antes. '1:1' si solo cambia el ratio.
     cedearRatio: '10:1', // El que rige desde ese día, aunque no cambie.
     priceBefore: { cedear: ['2.10', '7.60'], ibit: ['22.30', '71.30'] },
   }
   ```

   Si los dos ocurren el mismo día es un solo evento; si no, uno por fecha.
3. En `priceBefore` van el precio más bajo y el más alto en dólares desde el evento anterior, o
   desde el comienzo, en las unidades viejas y sin ajustar (Yahoo ajusta los precios de antes
   de un split: conviene tomarlos antes, o deshacer el ajuste). Para el CEDEAR hay que
   considerar MEP y CCL. Ante la duda, un rango más amplio: solo hace que se le pregunte
   a más gente, mientras que uno más chico deja pasar precios viejos sin preguntar.
4. Hacer commit y push a `main`, y ejecutar el workflow «Publicar IBIT en Cloudflare» con
   `deploy_refresh` activado. Se puede publicar antes de la fecha: se aplica solo ese día.

## Título de precio objetivo

El título de la página de precio objetivo nombra un precio de Bitcoin hasta que Bitcoin lo
supera en un 10 %; después pasa al siguiente de `shared/title-price.ts`. Si Bitcoin cae un 10 %
por debajo de un precio anterior, vuelve a nombrarlo. Entre los dos límites no cambia, para no
publicar varias veces cuando Bitcoin sube y baja alrededor de un precio.
El build de producción lee la cotización y el precio publicado en `/title-price.json`, y
escribe el título en el HTML. Si una de las dos lecturas falla, avisa y publica igual.

De lunes a viernes a las 19:15, después de iniciar el control del ratio, `ibit-checks`
compara el precio publicado con el que corresponde. Si cambió, inicia «Publicar IBIT en
Cloudflare» sobre `main`, con el mismo `GITHUB_ACTIONS_TOKEN`. Si esa publicación falla, lo
vuelve a intentar en el control siguiente. La primera vez hay que publicar el Worker con
`deploy_checks` activado.

## Aviso cuando fallan las cotizaciones

El Worker `ibit-checks` también lee el gateway cada 15 minutos, cinco después de cada
actualización. Si encuentra un problema, inicia el workflow «Controlar cotizaciones»
(`npm run rates:check` en local), que vuelve a comprobarlo y abre un issue asignado al dueño
del repositorio. Hay un issue por problema, sin repetir los que siguen abiertos:

- Una fuente (iShares, alternative.me, Data912 o BYMA) falla dos ciclos seguidos: pasaron más de
  30 minutos desde su última respuesta válida. Si iShares está publicando el informe nuevo por
  partes, su respuesta es válida y se conserva el último completo. Pasa a ser una falla si a las
  3 de la mañana siguiente sigue incompleto o si el último completo no es el que tenemos guardado.
- alternative.me responde con un precio de más de una hora.
- Data912 responde, pero un CEDEAR lleva más de una hora con el mercado abierto sin moverse.
  Para CCL son tres horas, porque opera poco: en 59 ruedas pasó más de una hora sin
  operaciones en nueve días.
- Todo está viejo y sin errores registrados: no se ejecuta `ibit-rates-refresh`.
- El gateway no responde o entrega datos inválidos.

Cuando no encuentra problemas, el Worker lee los issues abiertos: si quedó alguno de estos avisos,
inicia el mismo workflow, que lo cierra. El workflow también corre cada hora por su cuenta como
respaldo; GitHub puede demorarlo varias horas. Usa el mismo token que el control del ratio: para
leer los issues no necesita más permisos porque el repositorio es público.
Las reglas están en `shared/rates-health.ts`.

El issue no dice por qué falló una fuente: el motivo queda en los registros de Cloudflare. Los de
iShares, alternative.me, Data912 y BYMA están en `ibit-rates-refresh`, y los errores al leer o entregar
los datos guardados, en `ibit-rates-gateway`. El gateway solo guarda esos errores, no cada visita.

Si el mercado está abierto lo informa BYMA (`server/byma-session.ts`): día de rueda y horario de
apertura y cierre. Se prefirió a un calendario de feriados porque no siempre coinciden: el
10/11/2026 no hubo rueda sin ser feriado y el 7/12/2026, día puente, sí hubo. Es la consulta que
usa el sitio de datos abiertos de BYMA, sin documentación pública. Si falla, se supone una semana
normal, el snapshot lo indica con `sessionSource: "estimated"` y el issue advierte que puede ser
un feriado. No está comprobado que BYMA informe el cierre anticipado del 24 de diciembre.

BYMA informa el cierre a las 17:00, aunque los CEDEAR operan hasta las 18:00. Por eso un precio
nuevo encontrado con el mercado cerrado es del momento en que se ve, salvo que Data912 haya
estado caído más de 30 minutos: ahí se le asignan la hora y el Bitcoin de la última consulta con
el mercado abierto o con operaciones (`lastTrading` en el snapshot).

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
