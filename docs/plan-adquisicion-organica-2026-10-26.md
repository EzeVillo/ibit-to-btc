# Plan de adquisición orgánica de IBIT to BTC

Fecha: 2026-10-26. Documento de trabajo; las propuestas y publicaciones siguientes no están ejecutadas ni aprobadas para difusión.

Actualización del mismo día: Ezequiel confirmó que la prioridad es **uso recurrente**, que activó Search Console el día anterior y que no puede desplegar en Netlify. Autorizó avanzar a nivel código e indicó reutilizar el Umami de Git Review. Se prepararon localmente la integración compartida, los eventos de activación y contenido HTML inicial en ambos idiomas. Ver `docs/medicion-uso.md`; su recepción pública queda pendiente de publicación.

Estado al 2026-11-03: frontend y gateway publicados en Cloudflare, en `https://ibit.ezevillo.com/` y `/ar/`. Se comprobaron páginas, assets, robots, sitemap y cotizaciones. La recepción de eventos en Umami y la indexación de las URLs nuevas siguen por verificar. El cron privado de Cloudflare está activado; su estado y comprobaciones están en `docs/cloudflare-migration.md`. La evidencia del 26/10 siguiente describe la publicación anterior; no representa el HTML actual.

## Objetivo y posición propuesta

Ezequiel encargó trabajar para conseguir usuarios y pidió indicaciones concretas sobre su participación. Confirmó que prioriza usuarios recurrentes. El objetivo inicial es que calculen su exposición y vuelvan cuando necesiten consultar o después de otra compra.

Mensaje principal para Argentina: **«¿Cuánto Bitcoin representan tus CEDEAR de IBIT? Calculá su equivalencia y tu costo equivalente por BTC».**

Público inicial: personas que ya tienen CEDEAR de IBIT o están intentando entender la equivalencia. Público secundario: tenedores internacionales de cuotas de IBIT. Potenciales distribuidores: educadores, asesores y autores de guías sobre IBIT. Un contacto con ellos no equivale a una colaboración acordada.

La herramienta calcula equivalencias; no cambia CEDEAR por Bitcoin, no entrega BTC y no permite retirarlos a una wallet. El mensaje debe conservar esa distinción y las fechas de las fuentes.

Argentina es una hipótesis de entrada por la especificidad del problema y la cobertura local del producto. No se midieron volúmenes de búsqueda ni dificultad SEO. En inglés se encontró competencia directa, como BTCETFCalc; la mera existencia de competencia no demuestra que no haya oportunidad.

## Evidencia histórica comprobada el 26/10/2026

Comprobación pública del 26/10/2026 mediante solicitudes HTTP:

- Las URLs internacional y argentina responden 200 y contienen título, descripción, canonical propio y alternates en/es-AR/x-default.
- No se observó `noindex` en el HTML ni en la cabecera X-Robots-Tag de esas respuestas.
- `https://ezevillo.com/robots.txt` permite el rastreo e incluye el sitemap del proyecto.
- La comprobación original del 26/10 encontró el sitemap de la publicación anterior disponible.
- El HTML inicial contiene `<div id="app"></div>` vacío y un mensaje para activar JavaScript. La explicación y los controles se generan en el cliente. Esto no prueba un fallo de indexación: Google puede ejecutar JavaScript; entregar el contenido descriptivo en HTML reduce esa dependencia.
- No se observaron metadatos Open Graph/Twitter en el HTML público. El árbol local sí contiene trabajo previo para generarlos; revisar ese trabajo antes de preparar cambios adicionales. No se verificaron aquí las vistas previas de cada red.
- No se encontró integración de Umami en el código de IBIT revisado. La memoria de Git Review registra un sitio de Umami común para ezevillo.com; reutilizarlo con una etiqueta de proyecto al implementar la medición.
- `npm run check:production` pasó para ambos mercados usando la URL del gateway extraída del JavaScript publicado. La comprobación lee el gateway público; no actualiza cotizaciones ni consulta las credenciales privadas de los proveedores.

Ezequiel confirmó en esta conversación que ezevillo.com ya está configurado en Search Console y puede compartir datos. Sigue pendiente comprobar el estado de indexación de las dos URLs de IBIT. Las búsquedas públicas no permiten certificarlo.

No se realizaron auditoría de Core Web Vitals, prueba visual completa, medición de demanda ni estimación de ingresos.

## Prioridades para la web

1. **Comprobar indexación y establecer la línea de base.** Revisar las dos URLs en Search Console y el estado del sitemap. Identificar último rastreo, canonical elegido y posibles exclusiones antes de diagnosticar sus causas.
2. **Entregar contenido descriptivo en el HTML inicial.** Título visible, explicación, metodología, fuentes, preguntas frecuentes y enlaces entre versiones. La calculadora puede seguir siendo interactiva. No hace falta elegir una migración de framework para decidir este objetivo.
3. **Alinear el texto con la pregunta del usuario.** Propuesta de título argentino: «Calculadora CEDEAR IBIT a Bitcoin y satoshis». H1: «¿Cuánto Bitcoin representan tus CEDEAR de IBIT?». Descripción: «Convertí tus CEDEAR de IBIT a Bitcoin y satoshis y calculá tu costo equivalente por BTC en pesos o dólares. Consultá las fuentes y fechas de los datos».
4. **Ampliar contenido donde responda dudas reales.** Incluir autor/contacto, fuentes oficiales, ejemplos fechados y límites del cálculo. No presentar equivalencia actual como cantidad histórica exacta de BTC al comprar.
5. **Medir uso.** Integrar Umami con etiqueta `ibit-to-btc` y propiedad de mercado `ar`/`global`. Respetar el consentimiento que corresponda a la implementación elegida y actualizar la explicación de privacidad cuando se agregue analítica.
6. **Publicar y verificar las tarjetas sociales pendientes.** Revisar la fuente editable y los archivos ya modificados; comprobar los metadatos en la URL pública una vez desplegados.

El diagnóstico anterior corresponde al sitio público revisado. La actualización local indicada al comienzo prepara parte de estas mejoras; no se desplegó. Se conservaron las modificaciones previas del repositorio y se integró el trabajo sobre ellas, sin desplegar.

## Búsquedas y contenido

Las siguientes consultas son hipótesis para validar con Search Console. No tienen volumen ni posición atribuidos.

| Prioridad | Consulta o intención | Destino propuesto |
| --- | --- | --- |
| 1 | calculadora cedear IBIT bitcoin / convertir IBIT a BTC | Calculadora argentina actual, mejorando título y explicación |
| 1 | cuánto bitcoin representa un cedear de IBIT | Respuesta breve con fecha y metodología en la calculadora; guía ampliada solo si aporta contenido propio |
| 1 | cuántos cedears de IBIT equivalen a un bitcoin | Misma explicación y conversión inversa; evitar una página duplicada |
| 2 | precio promedio IBIT equivalente bitcoin | Guía con ejemplo del bloque de costo y sus límites |
| 2 | ratio IBIT CEDEAR / IBIT IBITD IBITC diferencias | Preguntas frecuentes y guía sobre unidades, especies y monedas |
| 2 | IBIT to BTC calculator / IBIT shares to Bitcoin | Versión internacional y explicación en inglés |
| 2 | how many IBIT shares equal one Bitcoin | Explicación y conversión inversa en la versión internacional |

Primer contenido sugerido: explicación dentro de la herramienta y una guía útil sobre costo equivalente. Añadir guías adicionales cuando haya evidencia de preguntas distintas. No crear decenas de páginas para cantidades diferentes ni artículos genéricos de cripto para llenar el sitio.

Las cifras de ejemplos deben salir de fuentes fechadas y mostrar su fecha. Evitar promesas de tiempo real, asesoramiento de compra o afiliación con iShares/BlackRock que el producto no pueda sostener.

## Canales y acciones

| Orden | Canal | Acción concreta | Señal para continuar |
| --- | --- | --- | --- |
| 1 | r/merval | Revisar reglas actuales; identificar una consulta reciente sobre equivalencia de IBIT y responder con explicación útil, declarando autoría si se incluye el enlace | Personas que prueban el cálculo y plantean dudas relevantes |
| 2 | X, conversaciones sobre IBIT/CEDEAR | Demostración breve y respuestas contextualizadas a preguntas reales; enlazar directamente a `/ar/` | Usos de la calculadora desde esa fuente, no solo impresiones |
| 3 | Autores de guías, newsletters y educadores de CEDEAR | Proponer la calculadora como recurso complementario mediante un mensaje personalizado y un ejemplo | Prueba real y eventual enlace o mención editorial |
| 4 | Comunidades de inversión de Discord/Telegram | Identificar un grupo concreto y su espacio permitido para recursos; consultar al administrador cuando corresponda | Uso sostenido y feedback del público adecuado |
| 5 | r/ETFs y contenidos en inglés | Validar reglas y encaje antes de presentar la versión internacional | Conversiones utilizadas desde público internacional |

Los siguientes enlaces documentan interés o publicaciones relacionadas; no son permisos para promocionar ni destinatarios contactados:

- [Pregunta sobre ETF IBIT frente a BTC en wallet, r/merval, febrero de 2026](https://www.reddit.com/r/merval/comments/1rgjvaq/invertir_en_un_etf_de_bitcoin_como_ibit_es_peor/): evidencia de dudas; no reactivar un hilo antiguo solo para insertar un enlace.
- [Pregunta sobre IBIT y Bitcoin, r/merval, julio de 2025](https://www.reddit.com/r/merval/comments/1lyarkv/comprar_cedear_de_btc_o_btc_a_largo_plazo/): útil para entender lenguaje y confusiones del público.
- [Guía de CEDEAR de Bitcoin, Ethereum y oro de Rankia](https://www.rankia.com.ar/blog/cedear/6623370-nuevos-cedears-etfs-bitcoin-oro-oportunidades-inversion-activos-alternativos): candidato editorial para investigar autor y contacto; no hay acuerdo de incorporación.
- [Nota de IOL sobre nuevos CEDEAR de ETF](https://www.invertironline.com/posts/reportes/nuevos-cedears-de-etfs-5-nuevas-oportunidades-09-12-2024): otro candidato editorial, con una organización más grande y sin estimar probabilidad de respuesta.
- [Conversación de tenedores de IBIT, r/ETFs](https://www.reddit.com/r/ETFs/comments/1m5p47t/what_do_you_guys_think_of_ibit/): contexto para la segunda etapa internacional.

Los creadores pequeños y especializados pueden ser más accesibles que medios grandes; es una hipótesis que debe contrastarse con pruebas. No se verificaron todavía diez contactos concretos ni una lista de comunidades privadas.

Presupuesto publicitario inicial propuesto: cero. Antes de comprar tráfico, medir si las personas usan el cálculo y si encuentran una razón para volver. Una eventual prueba paga requiere definir oferta, objetivo y presupuesto; no se propone monto sin esa información.

## Borradores para revisar

### Publicación para comunidad argentina

Título: «¿Cuánto Bitcoin representan tus CEDEAR de IBIT? Hice una calculadora».

Texto:

> Si tenés CEDEAR de IBIT, su cantidad no indica directamente a cuánto Bitcoin equivale tu exposición: intervienen el ratio del CEDEAR y los BTC por cuota del fondo.
>
> Hice una herramienta gratuita para calcularlo en BTC y satoshis. También podés ingresar tu precio promedio de compra y ver su costo equivalente por BTC en pesos o dólares.
>
> Muestra fuentes y fechas. Calcula una equivalencia; no entrega Bitcoin ni permite retirarlo a una wallet.
>
> https://ibit.ezevillo.com/ar/
>
> Soy el autor. Si la probás, me sirve saber qué resultado buscabas y si pudiste entenderlo.

Ajustar el formato al canal y comprobar sus reglas antes de publicar. El enlace puede llevar etiquetas UTM de campaña cuando la medición esté lista.

### Mensaje a un autor o educador

> Hola, [nombre]. Vi tu [nota/video concreto] sobre el CEDEAR de IBIT. Hice una calculadora gratuita para pasar CEDEAR a BTC/satoshis y calcular el costo equivalente por BTC a partir del precio promedio de compra. Incluye metodología, fuentes y fechas: https://ibit.ezevillo.com/ar/
>
> Creo que podría servir como complemento de [sección concreta]. Si la revisás, me interesa saber si resuelve esa duda para tu audiencia. Soy el autor y puedo aclararte cómo se calcula.

Completar referencias reales antes de enviarlo. No inventar que se leyó un contenido, que hay usuarios satisfechos o que alguien recomienda el producto.

### Guion breve para demostración

1. Abrir con «Tengo CEDEAR de IBIT: ¿cuánto Bitcoin representan?».
2. Ingresar una cantidad ilustrativa y señalar los resultados en BTC y satoshis.
3. Mostrar el bloque de costo equivalente con un precio de ejemplo, identificándolo como ejemplo.
4. Mostrar fuentes y fechas y cerrar con la URL argentina.

## Medición propuesta

- **Descubrimiento:** impresiones y clics no asociados a la marca, consultas y páginas en Search Console.
- **Activación:** sesión con al menos un cálculo originado en una entrada válida del usuario y resultado disponible. La carga automática del valor por defecto no cuenta.
- **Profundidad de uso:** uso del costo equivalente y de la metodología. Deduplicar eventos para evitar contar cada pulsación como un cálculo independiente.
- **Procedencia:** referencia y UTM por publicación y colaborador. Nunca incluir en URLs o eventos cantidades de tenencias, precios personales ni resultados monetarios.
- **Repetición:** primeras pruebas con seguimiento voluntario y una definición de retorno a 7/30 días. No asumir que el tracker instalado ofrece identificación persistente ni retención entre días; verificar su método antes de informar esa métrica.

Embudo de trabajo: visita → cálculo propio válido → comprensión → nuevo uso cuando lo necesita. Las visitas o reacciones no acreditan usuarios activos.

Metas de aprendizaje propuestas para la primera etapa: diez pruebas con personas del público objetivo y tres menciones o enlaces pertinentes. Son metas para organizar el experimento, no resultados, pronósticos ni compromisos. Revisar según la línea de base y la capacidad de difusión.

## Secuencia de 30 días

- **Días 1–3:** recibir datos de Search Console, verificar indexación, definir objetivo comercial y línea de base; revisar disponibilidad de despliegue y las modificaciones previas.
- **Días 4–7:** preparar mejoras de contenido/HTML y medición, validarlas y publicarlas cuando corresponda; comprobar las URLs públicas y presentar el sitemap si falta.
- **Semana 2:** ejecutar una primera publicación permitida y una demostración; reclutar las primeras pruebas desde conversaciones relevantes y recoger dudas de uso.
- **Semana 3:** contactar una lista pequeña de autores con mensajes personalizados revisados por Ezequiel; mejorar el contenido a partir de dudas reales y datos disponibles.
- **Semana 4:** comparar fuentes por activación y calidad del feedback; comprobar primeras señales de búsqueda y repetición; concentrar esfuerzo en los canales que aportaron usuarios adecuados.

Los datos orgánicos pueden tardar más que el experimento de 30 días. No interpretar ausencia temprana de clics como demostración de que el nicho no existe ni prometer posiciones o tráfico.

## Participación necesaria de Ezequiel

1. Compartir el export de **Rendimiento** de Search Console, filtrando Página que comience con `https://ibit.ezevillo.com/`, con consultas, páginas, países y dispositivos. Si todavía no hay datos del subdominio, indicarlo.
2. Compartir el estado de inspección de ambas URLs: indexación, último rastreo y canonical elegido por Google. Comprobar el estado de envío del sitemap del proyecto.
3. Objetivo confirmado: usuarios recurrentes; no hay una oferta de pago definida.
4. La web y el cron privado están publicados en Cloudflare. Queda la comprobación de métricas; ver `docs/medicion-uso.md` y el estado operativo en `docs/cloudflare-migration.md`.
5. Revisar/publicar los textos y mensajes concretos. El asistente puede investigar contactos, preparar material y cambios; no se envió difusión en esta tarea.

No hace falta compartir contraseñas ni contratar una herramienta SEO para comenzar. Umami y Search Console ya existen; falta aprovecharlos para este proyecto.

## Referencias de criterio

- [Google: SEO de sitios que usan JavaScript](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics).
- [Google: informe de rendimiento de Search Console](https://support.google.com/webmasters/answer/7576553?hl=es).
- [BTCETFCalc, competencia directa internacional](https://btcetfcalc.com/).
- Fuentes locales: README, `scripts/build-pages.mjs`, `index.html`, `src/view.ts` y catálogo de mensajes del repositorio. La capacidad descrita por el código no prueba por sí sola publicación.
