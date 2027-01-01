# IBIT to BTC

[English](README.md) · **Español**

Conversor de cuotas de IBIT y CEDEAR de IBIT a Bitcoin, satoshis y su valor en moneda. Una segunda página junta compras en BTC, satoshis, IBIT o CEDEAR en un solo precio promedio por BTC y muestra la ganancia en USD. Una tercera calcula cuánto valdría IBIT o su CEDEAR con otro precio de Bitcoin.

| Versión | Dirección | Idioma | Unidades disponibles |
| --- | --- | --- | --- |
| Internacional | [ibit.ezevillo.com/](https://ibit.ezevillo.com/) | Inglés | IBIT, BTC, satoshis y USD |
| Argentina | [ibit.ezevillo.com/ar/](https://ibit.ezevillo.com/ar/) | Español argentino | CEDEAR, IBIT, BTC, satoshis, ARS, USD MEP y USD CCL |

Cada versión tiene tres páginas, enlazadas desde el encabezado: el conversor, el precio promedio ([/ar/precio-promedio/](https://ibit.ezevillo.com/ar/precio-promedio/) y [/average-cost/](https://ibit.ezevillo.com/average-cost/)) y el precio objetivo ([/ar/precio-objetivo/](https://ibit.ezevillo.com/ar/precio-objetivo/) y [/price-target/](https://ibit.ezevillo.com/price-target/)). `src/page.ts` define sus URLs y `src/main.ts` carga la que corresponde.

El selector de versión abre la misma página en la otra versión. Cada URL determina la versión, sin redirecciones por IP o idioma. Las cantidades no pasan de una a otra; la preferencia de tema se comparte en el mismo dominio.

La interfaz muestra las fuentes y fechas de los datos, los ajustes por redondeo y los avisos de antigüedad o problemas de actualización. Tiene temas claro, oscuro y de sistema, diseño responsive y navegación por teclado.

## Publicación en Cloudflare

Las dos versiones comparten el subdominio de la aplicación:
`https://ibit.ezevillo.com/` y `https://ibit.ezevillo.com/ar/`.
El portfolio sólo las enlaza. No se sirven las URLs viejas ni existe un proxy
central. El frontend se publica directamente desde `dist/` mediante Cloudflare
Workers Static Assets. Ver [Publicación y pendientes](docs/cloudflare-migration.md).

```dotenv
SITE_URL=https://ibit.ezevillo.com
VITE_RATES_API_URL=https://ibit-rates-gateway.ezevillodev.workers.dev/api/rates
```

`npm run build:cloudflare` fija ese dominio, la raíz y el gateway público. Ninguna
fuente necesita credenciales.
El gateway público mantiene KV y su coordinador, y autoriza exclusivamente el
origen `https://ibit.ezevillo.com` en el navegador.

El build genera HTML por idioma, CSP, headers de seguridad, caché y sitemaps para
el nuevo subdominio. Cloudflare resuelve los directorios e index.html; no se
genera un archivo de redirects ni reglas para conservar URLs anteriores.

## Cotización internacional y configuración de producción

El valor de IBIT en USD es una estimación: BTC por cuota × precio de Bitcoin. Los BTC por cuota salen de la canasta que informa iShares y el precio de Bitcoin, de la API pública de [alternative.me](https://alternative.me/crypto/api/): `GET https://api.alternative.me/v2/ticker/bitcoin/`. No necesita clave y sus condiciones permiten cualquier uso. Como Bitcoin cotiza siempre, el valor también cambia con la bolsa cerrada. No es el precio de mercado de IBIT: en un mes de datos la diferencia típica fue de 0,2 %. Se conservan por separado la fecha del precio (`last_updated`) y la hora de consulta. La interfaz enlaza la fuente e indica la fecha en UTC y la actualización de 15 minutos; no promete tiempo real.

1. Para desarrollo, copiar `.env.example` a `.env` y ejecutar `npm run refresh:local` una vez. El servidor de desarrollo solo lee `work/rates-snapshot.json`; abrir la página o reintentar nunca consulta fuentes.
2. Usar `SITE_URL=https://ibit.ezevillo.com`; `npm run build:cloudflare` configura el dominio y el gateway para producción. Las páginas se sirven siempre desde `/` y `/ar/`.
3. Configurar y desplegar el gateway, cargar el primer snapshot y configurar la tarea privada siguiendo [la guía de despliegue](docs/gateway-deployment.md). `npm run refresh:cloudflare` es una carga manual explícita, no un endpoint público.
4. Ejecutar `npm run check:production` para verificar ambos mercados a través del gateway. El comando no consulta proveedores ni necesita sus credenciales: valida el snapshot, las cotizaciones, sus horas de actualización y la antigüedad del informe/cotización estadounidense.
5. Para Cloudflare, ejecutar `npm test`, `npm run build:cloudflare`, `npm run gateway:test` y `npm run cloudflare:check`. Publicar el frontend y coordinar por separado `refresh/worker.ts` según la guía de migración. El build de producción valida que la URL del gateway sea HTTPS y apunte directamente al gateway; no depende de la disponibilidad de los proveedores.

`npm run build` genera HTML propio para `/` y `/ar/`, incluyendo idioma, título, descripción, introducción, preguntas frecuentes, metodología, fuentes y enlaces entre versiones. Ese contenido se puede leer sin JavaScript; los controles interactivos requieren activarlo. El contenido estático y la aplicación comparten sus funciones de presentación y catálogo de traducciones. El build local lleva `noindex`; `npm run build:cloudflare` activa explícitamente el modo de producción, exige el dominio y un gateway HTTPS y genera canonical por página, alternates `en`, `es-AR` y `x-default`, sitemap y robots.

Cada versión tiene su portada social PNG de 1200 × 630:
`public/og-ibit.png` para la internacional y `public/og-ibit-ar.png` para Argentina.
El build genera Open Graph y Twitter con títulos y descripciones por idioma,
la URL de cada página y su imagen bajo `SITE_URL`, desde la raíz del subdominio.
La fuente editable está en `design/og.html`; para regenerar el PNG, ejecutar
`npm ci` y capturar ese HTML a 1200 × 630 después de cargar las fuentes.
Usar `?market=ar` para exportar la portada argentina. Las portadas no incluyen
cotizaciones ni cantidades que puedan quedar desactualizadas.

El gateway admite `GET /api/rates?market=global` y `?market=ar`. Omitir `market` equivale a `ar`; otros parámetros, mercados duplicados y métodos de actualización se rechazan. Las respuestas se cachean por mercado, pero un único Durable Object privado coordina la lectura del snapshot de ambos mercados: 100 solicitudes simultáneas sin caché comparten una sola lectura de KV. La consulta internacional no depende del éxito de Data912. Si nunca hubo una cotización USD válida se deshabilita esa conversión; si hubo una y su actualización falla se conserva con su timestamp original y un aviso de antigüedad. No se inventan precios ni se actualizan sus fechas al reutilizarlos.

```text
BTC_por_IBIT = BTC_de_la_canasta / cuotas_de_la_canasta
Desde USD:
IBIT = USD / precio_IBIT_USD
BTC = IBIT × BTC_por_IBIT
sats = BTC × 100000000
```

La internacional admite fracciones de cuota: IBIT se ingresa y se muestra con hasta seis decimales, y USD se convierte sin redondear a cuotas enteras. Cuando el resultado incluye una fracción, se aclara que para operarla el broker tiene que admitir fracciones. En Argentina, IBIT se ingresa con hasta dos decimales y las monedas se redondean a CEDEAR enteros, porque los CEDEAR se operan en unidades enteras.

La internacional usa punto decimal en USD y precio promedio; Argentina usa coma. Las entradas siguen sin permitir separadores de miles. Los resultados sí agrupan según cada versión (`1,234.50` / `1.234,50`). **BTC usa siempre punto decimal y ocho decimales; sats sigue sin agrupación y sin decimales.** Ambas versiones conservan el guard de escritura/pegado, límites y precisión de Decimal.js.

## Regla obligatoria de traducciones

`src/messages.json` es el catálogo común, con cada mensaje en español e inglés, incluyendo metodología, ayudas, errores, metadatos, accesibilidad y WebMCP. Los textos específicos de cada mercado también tienen las dos traducciones y se muestran solo cuando corresponden.

`src/translations.lock.json` registra los hashes de los dos textos revisados. `npm run i18n:check`, incluido en el build, bloquea traducciones nuevas, eliminadas o desactualizadas, textos vacíos y parámetros diferentes. Para cambiar un mensaje existente hay que **actualizar ambos idiomas y revisar su equivalencia**, luego ejecutar `npm run i18n:review`; ese comando rechaza una modificación en un solo idioma. El control verifica integridad y actualización, no puede juzgar automáticamente la calidad semántica de una traducción.

## Comportamiento de la versión argentina

Conversor de **CEDEAR de IBIT ↔ cuotas de IBIT ↔ BTC ↔ satoshis ↔ ARS ↔ USD MEP ↔ USD CCL**. Una cantidad editable y seis resultados. Bitcoin puede expresarse en BTC o en satoshis (sats).

## Ejecutar

Usar Node.js 24, la versión configurada en CI.

```sh
git clone https://github.com/EzeVillo/ibit-to-btc.git
cd ibit-to-btc
npm ci
cp .env.example .env
```

Para usar los datos locales, dejar `VITE_RATES_API_URL` vacío. Luego:

```sh
npm run refresh:local
npm run dev
```

Abrir `http://127.0.0.1:5173/` o `/ar/`. Con `VITE_RATES_API_URL` vacío se usa el snapshot local. Volver a ejecutar `npm run refresh:local` cuando se quieran actualizar sus datos. Sin un snapshot inicial, la API local responde `503`; no se utilizan fixtures ni se consultan proveedores como fallback.

```sh
npm run verify
npm run build
npm run preview
```

`npm run verify` ejecuta los tests, verifica traducciones y TypeScript, genera el build y prueba el gateway en el runtime de Cloudflare. `npm run build` permite regenerar solo el frontend; `npm run preview` lo sirve en `http://127.0.0.1:4173/`.

## Referencias y fórmulas

- Ratio CEDEAR/IBIT: programa de Banco Comafi, cargado a mano en `src/split-events.ts`, porque el sitio de Comafi responde con un CAPTCHA a las consultas automáticas. De lunes a viernes, un workflow lo compara con el que surge de los precios de cierre y avisa también si en ese archivo falta algún split. Ver [cómo actualizarlo](docs/gateway-deployment.md#ratio-del-cedear-y-splits).
- BTC por cuota: los BTC de una canasta de creación («Basket Bitcoin Amount») / las cuotas que tiene, hoy 40.000. Ese tamaño se calcula con los dólares de la canasta y el patrimonio por cuota, así que un split que lo multiplique o divida por un número entero se sigue solo. Salen de la API que usa la página del fondo, que los da sin redondear y con su fecha; no tiene documentación pública. No se dividen los BTC del fondo por las cuotas en circulación porque iShares publica esas cuotas «as of the prior day»: el 2026-12-24 esa cuenta daba 0,41 % de más. Si no se puede determinar ese tamaño, por ejemplo por un split de 3 por 2, el dato se rechaza y se conserva el anterior. iShares actualiza estos datos por partes y puede demorar más de una hora: mientras tanto se usa el último informe completo.
- Satoshis: 1 BTC = 100000000 sats. Se calculan directamente desde BTC, sin consultar otra cotización.
- ARS: último precio de referencia de la especie **IBIT** (CEDEAR en pesos).
- USD MEP: último precio de referencia de **IBITD** (el CEDEAR con liquidación en dólares locales). Internamente corresponde a `asset: usd` y `cedearUsd`.
- USD CCL: último precio de referencia de **IBITC** (el CEDEAR con liquidación en dólares cable). Corresponde a `asset: usd_ccl` y `cedearUsdCcl`.
- Cotizaciones locales: API pública de Data912. Es un proveedor de datos de referencia, sin garantía de tiempo real ni fecha/hora de la última operación. La UI muestra por separado la hora de consulta y la del último movimiento, que se detecta cuando cambia el precio o la cantidad de operaciones entre dos consultas. Avisa si una cotización pasa más de una hora sin moverse con el mercado abierto (tres para CCL, que opera menos). BYMA informa si hay rueda y en qué horario.

«¿Cómo se calcula?» explica que las operaciones de IBIT en bolsa transfieren cuotas entre compradores y vendedores, mientras que la creación y el rescate cambian tanto los activos del fondo como las cuotas en circulación. Las entradas de dinero no aumentan por sí mismas los BTC por cuota. Los BTC y sats por cuota tienden a disminuir gradualmente por las comisiones y gastos del fondo; los sats por CEDEAR siguen esa variación según el ratio CEDEAR/IBIT. La equivalencia se toma del informe disponible y el precio de mercado de IBIT puede tener una prima o descuento respecto de sus activos.

Todo se convierte mediante una cantidad equivalente de CEDEAR:

```text
CEDEAR = IBIT × ratio
CEDEAR = BTC / BTC_por_IBIT × ratio
CEDEAR = (sats / 100000000) / BTC_por_IBIT × ratio
CEDEAR = ARS / precio_IBIT_ARS
CEDEAR = USD_MEP / precio_IBITD_USD
CEDEAR = USD_CCL / precio_IBITC_USD

Si el origen es ARS, USD MEP o USD CCL:
CEDEAR_utilizados = redondear CEDEAR al entero más cercano (0,5 hacia arriba)
Los demás resultados usan CEDEAR_utilizados.

IBIT = CEDEAR / ratio
BTC = IBIT × BTC_por_IBIT
sats = BTC × 100000000
ARS = CEDEAR × precio_IBIT_ARS
USD_MEP = CEDEAR × precio_IBITD_USD
USD_CCL = CEDEAR × precio_IBITC_USD
```

Se usa el precio del CEDEAR en cada especie, sin consultar un tipo de cambio genérico ni BTC spot. Los montos valúan CEDEAR y no incluyen comisiones ni spread. Desde ARS, USD MEP o USD CCL, se divide el monto por el precio de la especie elegida y luego se redondea la cantidad de CEDEAR a unidades enteras. El redondeo es sobre la fracción de CEDEAR, no sobre los centavos del monto ingresado. Cuando hay un ajuste, la UI muestra las unidades utilizadas, su valor y cuánto sobra o falta en la moneda de origen. La regla de redondeo se explica en «¿Cómo se calcula?». Desde CEDEAR, IBIT, BTC o satoshis se mantienen las equivalencias fraccionarias, identificadas como teóricas.

## Arquitectura

- Frontend: Vite + TypeScript, HTML semántico y CSS. Tipografías alojadas con la aplicación.
- Cálculos: Decimal.js con 50 dígitos de precisión. En Argentina, el redondeo de monedas a CEDEAR enteros afecta todos los resultados; la internacional no redondea las cuotas. El redondeo visual restante solo afecta su presentación.
- Actualización privada preparada para Cloudflare: `refresh/worker.ts`; Sólo un programador activo, cada 15 minutos, sin URL pública. Consulta alternative.me, iShares, Data912 y el horario de BYMA una vez cada uno, sin reintentos automáticos. La ficha de iShares se comparte entre mercados.
- Datos: un snapshot validado de ambos mercados en Cloudflare KV, conservando los últimos valores válidos y sus fechas.
- API pública: Worker de Cloudflare, caché de respuestas de 30 segundos, parámetros normalizados y límite de 60 solicitudes por minuto por IP y ubicación de Cloudflare. CORS restringe navegadores al origen configurado, pero no autentica bots o clientes sin `Origin`.
- Coordinación: un Durable Object con SQLite, compatible con Workers Free, une las lecturas simultáneas de KV entre todas las instancias y regiones. Su caché persiste entre reinicios; ante fallos de KV se espera un minuto antes de intentar otra lectura y se conserva el snapshot válido anterior.
- Actualización al abrir, cada 15 minutos mientras la página está visible y al volver a la pestaña si corresponde. Botón de reintento.
- Si falla una cotización monetaria, las conversiones entre los activos siguen funcionando. Si falla una fuente esencial, se muestra un error explícito. No se incorporan ratios de ejemplo como respaldo silencioso.
- Si falla una actualización después de cargar datos, se mantienen los datos ya visibles indicando que la actualización falló.
- La interfaz distingue navegador sin conexión, problemas de conexión, timeout, errores del servidor, fuentes esenciales no disponibles y respuestas inválidas. Indica si se puede continuar con los últimos datos o si hay que esperar a la primera carga; los avisos de informes/cotizaciones antiguos permanecen visibles tras un error.
- Si desaparece la cotización de la moneda seleccionada, conserva el importe y muestra junto al campo cómo reintentar o elegir otro origen disponible e ingresar una nueva cantidad. No cambia la unidad del importe automáticamente. El aviso desaparece cuando se recupera la cotización o se elige un origen disponible.
- Las visitas, los reintentos del navegador y los vencimientos de caché solo leen datos guardados. Nunca disparan actualizaciones ni llamadas a proveedores. La propagación de KV y los TTL pueden retrasar la visibilidad de un snapshot nuevo; la interfaz conserva las fechas y avisa si una actualización lleva más de 30 minutos sin confirmarse.
- Las cantidades del conversor permanecen en memoria del navegador. Las compras de la página de precio promedio se guardan en el localStorage de ese navegador y nunca se envían. El almacenamiento del servidor contiene solo datos públicos de mercado, sin cantidades ni precios personales. Umami mide visitas y eventos de uso sin los importes ingresados; no agregamos cookies de analítica ni identificadores propios. La preferencia manual de tema también se guarda en localStorage.

## Medición de uso

Se reutiliza el sitio de Umami de `ezevillo.com`, también usado por Git Review, con la etiqueta `ibit-to-btc`. La configuración pública está en `src/analytics-config.json`; el website ID es un identificador público, no una credencial. No hace falta crear otro sitio de Umami para este proyecto.

El tracker solo se carga en el hostname `ibit.ezevillo.com`; localhost y previews no envían analítica. Se respetan Do Not Track y Global Privacy Control cuando están disponibles. La CSP permite exclusivamente el script `https://cloud.umami.is` y el colector `https://gateway.umami.is`, además de los recursos propios y el gateway de cotizaciones.

Los eventos `calculator_used`, `average_cost_used`, `average_cost_combined`, `price_target_used` y `methodology_opened` se deduplican por apertura de página. `average_cost_combined` indica que se sumaron al menos dos compras completas. Todos menos el último requieren una entrada válida del usuario y un resultado disponible; el conversor también requiere una equivalencia positiva en BTC. El cero inicial, los refrescos automáticos y cada pulsación no se cuentan como usos independientes. Los eventos tempranos esperan la carga del tracker y sus errores no interrumpen la calculadora. Los eventos indican proyecto, mercado y unidad o moneda, sin importes, resultados ni errores con texto del usuario. La URL de analítica conserva solo los parámetros UTM conocidos y excluye fragmentos; la procedencia no incluye parámetros ni fragmentos.

Los visitantes son una estimación técnica, no un conteo exacto de personas. El informe Retention de Umami permite observar retornos con sus límites de identificación; verificar su disponibilidad y filtros en la cuenta antes de atribuir sus cifras al proyecto. Search Console mide descubrimiento en Google, no uso dentro de la calculadora. Ver [cómo leer las métricas y verificar la publicación](docs/medicion-uso.md).

La integración local no empieza a medir el sitio público hasta que se publique. No modifica los registros de Search Console ni recupera visitas anteriores al despliegue.

## Precio promedio

La página de precio promedio tiene una fila por compra o grupo de compras. Cada fila lleva tipo, nombre opcional y tres números: cantidad, precio promedio y total pagado, en USD o, en Argentina, también en pesos. Alcanza con dos: el tercero se calcula y se muestra en su propio campo. Los tipos se pueden repetir: BTC, satoshis e IBIT en ambas versiones, y también CEDEAR de IBIT en Argentina.

```text
BTC_por_CEDEAR = BTC_por_IBIT / ratio
BTC = cantidad × BTC_por_unidad
Pagado = cantidad × precio_promedio   (o el total ingresado)
Precio_promedio_por_BTC = suma(Pagado) / suma(BTC)
Valor_hoy = cantidad × precio_de_hoy
Ganancia = suma(Valor_hoy) − suma(Pagado)
```

- El precio de BTC y de los satoshis se ingresa por 1 BTC; los demás, por cuota o por CEDEAR.
- Se guardan solo dos de los tres números. Escribir el total reemplaza al precio y viceversa; la cantidad ingresada nunca se descarta. El cálculo no arrastra el redondeo que se muestra.
- El resultado principal y la ganancia van en USD, también en Argentina: los pesos de fechas distintas no valían lo mismo. Una compra en pesos pide el dólar de ese momento; en BTC y satoshis se puede poner en cambio el precio de Bitcoin en USD, y el otro dato se calcula. El dólar incluye lo que cobró el exchange; el precio de Bitcoin, no. En CEDEAR e IBIT solo se acepta el dólar, porque tienen su propio precio de mercado. Sin ese dato la compra no se suma. La página no consulta cotizaciones históricas, porque el dólar puede variar mucho en un mismo día.
- Con una sola compra la cantidad es opcional, porque su costo por BTC no depende de ella. Con varias, se suman solo las filas completas y el resultado avisa cuántas faltan.
- Las filas en BTC y satoshis no necesitan el informe del fondo, así que se calculan aunque no cargue. Las de IBIT y CEDEAR usan el informe más reciente disponible. Si cada cuota pasa a representar menos BTC por las comisiones del fondo, el costo por BTC aumenta sin nuevas compras.
- El resultado es el costo por BTC de la exposición actual. No es un precio exacto de BTC para recuperar la inversión ni reconstruye el precio de BTC en las fechas de compra.
- Las compras en pesos muestran además su promedio por BTC en pesos, solo como referencia. Si también hay compras en dólares, cada grupo tiene su promedio en USD.
- La ganancia valúa BTC, satoshis e IBIT con el precio de Bitcoin, y los CEDEAR con su último precio en el dólar con el que se compraron, MEP (IBITD) o CCL (IBITC), que no sigue exacto al de Bitcoin. Los comprados en pesos usan el MEP. La página argentina toma el precio de Bitcoin de los datos internacionales; si no carga, el promedio funciona igual. Si falta el precio de alguna compra sumada, la ganancia total se oculta en vez de mostrar una pérdida falsa. No incluye comisiones ni impuestos.
- Si hay algún CEDEAR entre las compras, el resultado muestra también cuánto cuesta hoy comprar lo mismo, por BTC (`valor / BTC`). El promedio se compara con ese número y no con Bitcoin: el 2026-12-26 un CEDEAR en dólares MEP costaba un 7 % más que el Bitcoin que representa, así que una compra de ese día parecía una pérdida con una ganancia de 0 %.
- IBIT se estima siempre con el precio actual de Bitcoin, así que con la bolsa cerrada puede diferir del último precio que muestra un broker; la página lo avisa. En los 109 fines de semana y feriados hasta diciembre de 2026, esa estimación le erró al precio de reapertura en 0,4 % típico y 2,3 % como máximo, contra 1,8 % y 8,6 % del último cierre. El CEDEAR no se puede estimar solo con Bitcoin, porque depende también del dólar MEP o CCL.
- La ganancia conserva el último precio del CEDEAR, el último al que se operó. Si Bitcoin se movió 1 % o más desde entonces, en general con la bolsa cerrada, una línea debajo estima cuánto valdrían las compras si el CEDEAR lo siguiera. No es el número principal porque nadie puede vender a ese precio hasta que abra la bolsa. El CSV no la incluye.
- En los totales, todos los dólares cuentan igual, sean MEP, CCL o cripto, aunque puedan valer distinto. La página argentina lo aclara. Cada CEDEAR se compara con el precio de su mismo dólar: si no, comprar en CCL mostraba como ganancia la diferencia con el MEP (5,7 % el 2026-12-26). Las compras guardadas antes de poder elegir cuentan como MEP.
- Las comisiones solo se incluyen si forman parte del precio o del total ingresado. No se admiten ventas, otros fondos ni archivos de brokers.

Las filas se guardan en el localStorage del navegador, con una lista por versión porque cambian los formatos numéricos y los tipos. Al cargar se descartan las filas dañadas o inválidas. Cada fila guarda además cuándo se escribió por última vez su tipo o alguno de sus números (`editedAt`): si hay un split, permite saber qué compras siguen en las unidades viejas. Abrir la página no la cambia. Si el navegador bloquea el almacenamiento, la página lo avisa y sigue calculando. Quitar una fila o borrar todo se puede deshacer hasta la siguiente edición. La lista se puede descargar en CSV con los tres números de cada compra completa, incluido el calculado, redondeado, más sus BTC, su precio por BTC, su valor de hoy y su ganancia. Si hay compras en pesos, agrega columnas con el precio, el total, el precio por BTC en pesos y el dólar que se usó. El nombre del archivo lleva la fecha, porque esos últimos valores solo valen ese día. También agrega una fila con el total de lo pagado en pesos y, si corresponde, otra con lo pagado en dólares. La última fila tiene los totales y el promedio que muestra la página, e indica cuántas compras deja afuera. CEDEAR e IBIT se convierten con el informe cargado en ese momento. En Argentina las columnas se separan con punto y coma y todos los números usan coma decimal, también los BTC, porque una planilla de acá leería `0.015` como 15. La internacional usa coma entre columnas y punto decimal.

Ese mismo CSV se puede importar, también después de guardarlo con una planilla. Agrega las compras a la lista, sin repetir las que ya están, y se puede deshacer. De los tres números recupera los dos que se escribieron, porque son los que devuelven el tercero; lo demás se vuelve a calcular. Si una compra tiene números que se contradicen, separadores de miles o notación científica, no se agrega y la página lo avisa. Cada versión lee solo sus archivos. Las compras toman la fecha en que se descargó el archivo, así que un CSV anterior a un split se convierte como las guardadas. El archivo se lee en el navegador y no se envía.

Los precios admiten hasta dos decimales, con coma en Argentina y punto en la internacional. Las cantidades siguen las reglas del conversor para cada unidad. Cambiar el tipo de una fila conserva los números válidos en el formato nuevo.

### Splits

`src/split-events.ts` lista los splits de IBIT y los cambios de ratio del CEDEAR. Está vacía: hasta ahora no se encontró ninguno. Mientras esté vacía, la página no muestra nada sobre splits. Cada evento tiene el split de IBIT y el ratio del CEDEAR desde ese día, porque los dos pueden ocurrir juntos y compensarse:

```text
CEDEAR por cada CEDEAR viejo = split de IBIT × ratio nuevo / ratio viejo
```

- Un evento se aplica solo desde las 00:00 de Argentina. Afecta únicamente a las compras del tipo que cambia; a BTC y satoshis, nunca.
- Las compras escritas antes del evento se convierten al abrir la página: se multiplica la cantidad, se divide el precio y el total pagado queda igual. La página lo avisa y se puede deshacer. Las fracciones de CEDEAR se descartan, porque se pagan en efectivo.
- Las escritas después pueden mezclar unidades, porque algunos brokers actualizan la cantidad y no el precio promedio. Si el precio se pudo haber pagado antes del split, la página pregunta cuánto se pagó en total, un dato más conocido que si el broker lo ajustó. Compara con el precio más bajo anterior al split (el más alto si es inverso), así que nunca pregunta por un precio que entonces no existía. Hasta que se responde, esa compra no se suma ni muestra ganancia.
- Un precio también puede ser viejo sin parecerlo: un enlace en cada compra abre las mismas opciones. Se guardan la respuesta y los números escritos, así que se puede cambiar después sin ajustar dos veces. Escribir otro número vuelve a preguntar.
- Precio objetivo usa las compras convertidas y avisa si falta revisar alguna.
- Después de un split, los datos guardados se leen en las unidades nuevas, sin importar qué día iShares cambie su informe. El CEDEAR no tiene precio hasta su primera operación en las unidades nuevas, así que su ganancia se oculta en vez de dar mal.

## Precio objetivo

La página de precio objetivo responde cuánto valdría una cuota de IBIT, o su CEDEAR en Argentina, con otro precio de Bitcoin, y al revés. Escribir en un campo calcula el otro; una tabla muestra precios de USD 50.000 a 1 millón. El ejemplo inicial es el primer precio de la tabla que esté al menos 10 % por encima del actual, y cambia solo con la cotización. El título también sigue a Bitcoin: deja de nombrar un precio cuando Bitcoin lo supera en un 10 % y vuelve a nombrarlo si cae un 10 % por debajo. El precio se elige al construir el sitio; el Worker `ibit-checks` lo controla de lunes a viernes y publica de nuevo `main` solo si tiene que cambiar.

```text
Internacional: IBIT = Bitcoin_objetivo × BTC_por_IBIT
Argentina:     CEDEAR = Bitcoin_objetivo × último_precio_CEDEAR / precio_Bitcoin_en_ese_momento
```

En Argentina parte del precio del CEDEAR en dólares MEP y supone que su última diferencia con Bitcoin se mantiene. Una tabla compara ese precio con el valor del Bitcoin que representa, en su último precio y con el objetivo, con el precio de Bitcoin de cada uno. Por esa diferencia, el promedio por BTC de una compra no devuelve su precio por CEDEAR: para saber cuándo se recupera lo pagado hay que ingresar el precio por CEDEAR. Si hay compras guardadas en precio promedio, se leen del mismo navegador y se muestra cuánto valdrían con el objetivo, la ganancia y con qué precio de Bitcoin se recupera lo pagado. Si no hay ninguna, o les faltan datos, la página lo explica y enlaza a precio promedio. Se calculan igual que en esa página, con cada precio movido en la misma proporción que Bitcoin desde ese precio. Cada versión usa su propia lista y el conversor no las usa. Con cada movimiento del CEDEAR, el Worker de actualización guarda el precio de Bitcoin de ese momento (`bitcoinUsd`), y se comparan esos dos. Usar el Bitcoin actual corría el resultado con la bolsa cerrada: en dos años, Bitcoin estuvo a más de 3 % del último precio del CEDEAR en el 8 % de esas horas, y a 15 % como máximo. Si ese precio no se conoce, porque falló la fuente de Bitcoin o porque el CEDEAR no se movió desde que se agregó esto, se usa el actual. No se muestra en pesos porque habría que adivinar también el dólar futuro. Es una cuenta, no un pronóstico.

## Despliegue

Seguir [cloudflare-migration.md](docs/cloudflare-migration.md). Se publica el
frontend, se actualiza la configuración del gateway y se activa por separado
el Worker privado de refresco. Los Custom Domains se declaran en Wrangler.
Las visitas sólo leen snapshots guardados y nunca consultan proveedores.

## Entrada y UX

- Los cuatro orígenes de la internacional y los siete de Argentina se eligen con tarjetas en desktop y un select nativo en mobile, conservando las mismas opciones, descripciones y reglas de conversión. En mobile, las equivalencias aparecen juntas debajo de la cantidad, sin destacar una en particular; la explicación del origen queda después de los resultados. Un único campo editable evita recalcular mientras el usuario escribe en varias entradas.
- Cada resultado ofrece “Usar como origen”. Al pasar a ARS, USD MEP o USD CCL, se aplica el redondeo a CEDEAR enteros y se muestra el ajuste solo si cambia la cantidad: cuando la equivalencia ya es entera, incluido cero, no aparece el aviso. Al salir de una moneda, se conserva la cantidad de CEDEAR ya redondeada. Al elegir BTC, las equivalencias se redondean a ocho decimales, se explica el ajuste y los resultados se recalculan con el valor visible. Una equivalencia superior a 21.000.000 BTC no se utiliza como entrada y muestra un error.
- El umbral de 0,5 se evalúa con precisión decimal. Los montos menores a medio CEDEAR redondean a cero y muestran el sobrante; redondear hacia arriba puede requerir dinero adicional, que se indica en la moneda de origen.
- Internacional: IBIT (hasta seis decimales) y USD (hasta dos) con punto decimal. Argentina: CEDEAR entero; IBIT, ARS, USD MEP y USD CCL con coma decimal. BTC usa punto decimal tanto en la entrada como en los resultados, sin agrupación de miles, en ambas versiones.
- La cantidad y el precio promedio configuran el teclado según las reglas del campo: numérico para enteros y decimal para fracciones, con idioma inglés para punto y español argentino para coma. Si el teclado del dispositivo muestra el otro separador, una tecla decimal escrita se adapta al formato del campo, también cuando `beforeinput` no es cancelable o solo llega `input`. Los valores completos pegados, arrastrados, autocompletados o enviados por herramientas conservan la validación estricta del separador.
- En la página de precio promedio cada fila mantiene su propia edición y sus avisos. Un informe nuevo del fondo actualiza los resultados, pero conserva el texto y el cursor de los campos, incluso mientras el teclado compone una entrada. La configuración del teclado solo se modifica cuando cambian las reglas del propio campo.
- La cantidad y el precio promedio validan el valor completo al escribir o pegar, considerando el texto seleccionado. Bloquean letras, signos, símbolos, negativos, notación científica, espacios internos, separadores incorrectos en valores completos o repetidos, exceso de decimales y valores que superan el máximo. Cada rechazo conserva el valor anterior y muestra un mensaje específico; no se extraen dígitos ni se redondea una entrada inválida. Los espacios exteriores de un número pegado se recortan; pegar solo espacios no borra la selección. Los dos campos comparten las reglas de formato con sus funciones de validación.
- Se puede borrar el campo o empezar una fracción con el separador permitido, sin mostrar errores por un número todavía incompleto. Autocompletado, arrastre, teclados que omiten `beforeinput` y cambios de historial se comprueban también en `input`; una entrada inválida se revierte junto con su selección. La composición de texto se valida al terminar. Las herramientas del navegador mantienen una validación estricta.
- Los avisos de entrada bloqueada desaparecen después de 5 segundos. Un nuevo intento inválido reinicia ese plazo; editar correctamente, cambiar de origen o moneda y limpiar el campo los oculta de inmediato.
- Al cambiar desde una equivalencia fraccionaria al origen CEDEAR, se redondea a unidades enteras y se explica el ajuste junto a los resultados. Así la entrada nunca se completa con una fracción que no admite.
- Entrada BTC: punto decimal, hasta ocho decimales (también se cuentan los ceros finales) y un máximo total de 21.000.000 BTC. Se aceptan cero y un satoshi (`0.00000001`); se rechazan negativos, valores fuera del rango y formatos inválidos, también desde la herramienta del navegador. Los otros orígenes conservan sus límites.
- Satoshis: entrada solo de dígitos, sin comas, puntos ni decimales; máximo `2100000000000000` sats, equivalente al límite de BTC. Los resultados también se muestran sin agrupación ni decimales, con indicador de aproximación si se redondean. La precisión interna se conserva; al elegir “Usar como origen”, se redondea al entero más cercano (0,5 hacia arriba), se explica el ajuste y se recalcula con la entrada visible. Una equivalencia superior al máximo no se utiliza como entrada. Las equivalencias positivas que redondearían a cero muestran `< 1`.
- Resultados BTC: ocho decimales, con indicador de aproximación; las equivalencias teóricas conservan su precisión interna y las cantidades positivas menores a la unidad visible se muestran con `<` en lugar de ocultarse como cero.
- Radios nativos con navegación por teclado, foco visible, errores vinculados al campo y anuncio de resultados para lectores de pantalla.
- Diseño responsive y respeto por la preferencia de movimiento reducido.
- Selector de tema en el encabezado: Sistema (predeterminado), Claro y Oscuro. Sistema sigue la preferencia del sistema o del navegador (`prefers-color-scheme`) y se adapta al cambiarla con la página abierta. La elección manual se recuerda en el navegador y se restaura antes de cargar la aplicación. También se adaptan los controles nativos y el color de la interfaz del navegador cuando lo admite. Volver a Sistema elimina la preferencia guardada. Si el navegador bloquea el almacenamiento, el selector sigue funcionando durante la visita.
