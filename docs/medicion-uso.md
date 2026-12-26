# Medición de IBIT to BTC

Objetivo acordado el 26/10/2026: conseguir usuarios recurrentes. El frontend con la integración se publicó en Cloudflare el 2026-11-03, en `ibit.ezevillo.com`. La recepción de eventos debe comprobarse en Umami.

## Dos herramientas complementarias

| Herramienta | Qué responde | Qué no demuestra |
| --- | --- | --- |
| Google Search Console | Con qué consultas aparece la web, impresiones y clics desde Google | Cuántas personas entraron desde todas las fuentes o usaron la calculadora |
| Umami | Visitas, visitantes estimados, procedencia, eventos y retornos observables | Identidad real o conteo exacto de personas |

Search Console se activó el 25/10/2026, según Ezequiel. Una muestra inicial pequeña no permite concluir que no haya demanda. La integración de Umami no reconstruye usos anteriores a su publicación.

## Configuración compartida con Git Review

`src/analytics-config.json` conserva el website ID público `3a2b42f0-b1a7-4a50-be31-208570e49c88` del sitio `ezevillo.com`, tomado del snippet de Git Review por instrucción de Ezequiel. La etiqueta es `ibit-to-btc`; Git Review conserva su propia etiqueta en su repositorio. Se instala una sola instancia del tracker por página de IBIT.

La carga está restringida a `ibit.ezevillo.com`; localhost y otros hostnames no cargan el script. La política CSP permite el origen del script y el colector constatado en el script público el 26/10/2026. El tracker contacta al proveedor directamente.

## Definiciones y eventos

| Medida | Definición |
| --- | --- |
| Visita y visitante | Métricas automáticas de Umami; consultar sus definiciones y el período seleccionado |
| `calculator_used` | Primera entrada positiva y válida del usuario que obtiene una equivalencia positiva en BTC durante esa apertura de página |
| `average_cost_used` | Primer resultado de precio promedio obtenido con datos editados por el usuario durante esa apertura. Las compras restauradas del navegador no cuentan hasta que se editan |
| `average_cost_combined` | Primera vez que ese resultado suma al menos dos compras completas. Comparado con el anterior, indica cuántos usan la página para juntar compras |
| `price_target_used` | Primer precio objetivo calculado con un número escrito por el usuario durante esa apertura. El ejemplo inicial no cuenta |
| `methodology_opened` | Primera apertura de «¿Cómo se calcula?» durante esa apertura de página |

El número de eventos no es el número de personas. Para estimar usuarios que calcularon, usar visitantes únicos del evento cuando la vista de Umami lo permita; no sumar ejecuciones como si fueran personas. Un usuario puede usar varias aperturas, mercados o funciones.

La carga con cero, borrar, entradas incompletas o inválidas y refrescos de cotizaciones no generan una nueva activación. Si alguien escribe antes de recibir cotizaciones, su uso puede registrarse cuando el resultado esté disponible. Los eventos se deduplican por tipo y documento; no se emite un evento por cada tecla ni se borra la deduplicación al actualizar cotizaciones.

Todos los eventos incluyen `project` y `market`. El evento del conversor incluye la unidad de origen; nunca se incluyen cantidades, precios, resultados monetarios, texto ingresado (tampoco los nombres de las compras) ni identificadores propios. Las campañas conservan únicamente `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` y `utm_term`, limitados a 100 caracteres; los demás parámetros y fragmentos se retiran del payload. No poner información personal o importes en etiquetas de campañas.

## Lectura inicial del panel

1. Elegir el sitio compartido `ezevillo.com` y filtrar por Tag `ibit-to-btc`. Las rutas `/` y `/ar/` por sí solas no separan proyectos que comparten el website ID; no atribuir el total de la propiedad a IBIT.
2. Comparar Visitors y Visits con los usuarios de `calculator_used` y `average_cost_used`. Registrar el período y los filtros usados.
3. Separar mercados y páginas mediante la ruta (`/average-cost/` y `/ar/precio-promedio/` son las de precio promedio; `/price-target/` y `/ar/precio-objetivo/`, las de precio objetivo) y, en eventos, `market=ar` o `market=global`.
4. Comparar fuentes y campañas por uso, además de por visitas. Ejemplo: `https://ibit.ezevillo.com/ar/?utm_source=reddit&utm_medium=community&utm_campaign=primeras_pruebas`.
5. Usar Retention para observar retorno por cohortes dentro de un mes si el plan de la cuenta lo incluye. Verificar que la vista respete el filtro de IBIT antes de atribuirle las cifras; el sitio de Umami es compartido con otros proyectos. No presentar el retorno global de ezevillo.com como retorno de IBIT.

Según la documentación actual de Umami, la identificación predeterminada deriva de website ID, IP, navegador y un salt que rota mensualmente. Los identificadores no se enlazan automáticamente entre rotaciones. Cambiar de IP/dispositivo puede separar a la misma persona, compartir red/navegador puede agrupar personas, y los bloqueadores o señales de privacidad pueden excluir visitas. No se agrega identificación persistente para corregir esos límites. La retención y los visitantes se informan como estimaciones, especialmente al cruzar meses.

## Verificación local del 26/10/2026

- `npm run verify`: 499 tests, TypeScript, 215 mensajes bilingües, build y prueba del gateway en el runtime de Cloudflare aprobados.
- Build adicional con dominio, ruta y gateway público configurados como en producción: ambas páginas tienen un H1, cuatro preguntas frecuentes, canonical propio y portada social por mercado.
- Navegador: conversión y costo equivalente en Argentina e internacional; vista de escritorio y móvil de 390 px, sin desbordes horizontales; ningún script de analítica cargado en localhost. Se usó una copia local de datos del gateway público conservando sus fechas.
- Script oficial de Umami ejecutado en un DOM de prueba con las solicitudes interceptadas en memoria: una vista, un evento por función, website ID y Tag correctos, colector consistente con CSP y parámetros ajenos a UTM retirados. No se enviaron eventos a la cuenta real.
- Capturas locales ignoradas por Git en `outputs/qa-usage-ar-desktop.jpg`, `outputs/qa-usage-ar-mobile.jpg` y `outputs/qa-usage-global-mobile.jpg`.

## Verificación pendiente cuando se pueda publicar

1. Publicar los archivos y sus cabeceras CSP. Comprobar ambas URLs públicas y las fuentes/fechas de las cotizaciones.
2. Visitar desde `ezevillo.com` con un navegador que permita la medición. Comprobar una vista con Tag `ibit-to-btc` y la ruta correcta en Umami.
3. Ingresar una cantidad positiva y confirmar `calculator_used`. Seguir editando y actualizar datos: no debería generarse otra activación en ese documento.
4. Ingresar un precio promedio válido y abrir la metodología: confirmar sus eventos. Comprobar que los payloads no contienen los importes.
5. Revisar que no haya bloqueos de CSP y que localhost/previews no carguen el tracker. Las pruebas locales no envían datos reales a Umami.
6. Comprobar filtros y disponibilidad de Retention. Anotar la primera fecha con datos como línea de base.

No se enviaron eventos sintéticos al sitio real durante el desarrollo. La recepción en la cuenta y el comportamiento del servicio externo siguen pendientes de esa publicación.

## Fuentes

- [Umami: definiciones y límites de identificación](https://docs.umami.is/docs/metric-definitions).
- [Umami: Retention](https://docs.umami.is/docs/retention).
- [Umami: configuración del tracker](https://docs.umami.is/docs/tracker-configuration).
- [Umami: eventos y funciones del tracker](https://docs.umami.is/docs/tracker-functions).
- [Google: informe de rendimiento de Search Console](https://support.google.com/webmasters/answer/7576553?hl=es).
