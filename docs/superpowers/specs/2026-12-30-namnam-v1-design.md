# Diseño: Nam Nam v1 — rediseño desde cero

## Intención y por qué

Nam Nam es la app de gestión de pedidos de un microemprendimiento (hoy de
comida; el modelo de datos no debe asumir un rubro). El código y el
repositorio actuales están vacíos — este es un rediseño que arranca de cero,
no una migración.

El dueño del negocio quiere modernizar la herramienta con un estilo
profesional y simple, sin funciones que no va a usar todavía. Hoy toma
pedidos por WhatsApp a mano; quiere una herramienta que:

- le permita compartir un link público para que los clientes armen su
  propio pedido (catálogo con fotos, precios y opciones), reduciendo la
  carga manual;
- le dé, para los pedidos que igual le siguen llegando por WhatsApp en
  texto, una forma rápida de cargarlos con la misma lógica de catálogo;
- reemplace sus anotaciones sueltas por un panel visual de pedidos, con
  fecha de pedido vs. fecha de entrega/retiro, estado y si está pagado.

## Alcance v1 (goals)

### 1. Catálogo de productos

- Nombre, foto, precio publicado.
- **Disponibilidad simple**: el administrador puede marcar un producto
  como "sin stock" con un toggle manual (no es manejo de inventario — no
  cuenta unidades ni descuenta automáticamente, es nada más un
  sí/no). El producto se sigue viendo en el catálogo, en gris, pero sin
  el botón de agregar, así el cliente sabe que existe pero no está
  disponible por ahora.
- **Categorías**, configurables por el dueño y genéricas (no atadas a un
  rubro) — ej. Promos / Pastas / Pizzas / Empanadas. Se muestran como
  secciones/pestañas arriba del catálogo.
- **Opciones** por producto (nombre genérico — no "sabores": el mismo
  mecanismo sirve para sabores de torta, colores de un tejido, etc.), con
  un máximo configurable por producto (ej. "hasta 2"). Si el producto se
  vende por unidad (una torta), elegir más de una opción reparte esa
  unidad en partes iguales entre las elegidas (ej. mitad chocolate, mitad
  vainilla). Si el producto/combo se vende por una cantidad fija (ej. "2kg
  de ñoquis"), el máximo de opciones define en cuántas partes iguales se
  reparte esa cantidad (ej. "hasta 2" → 2 partes de 1kg cada una), y el
  cliente elige el sabor de cada parte por separado, pudiendo repetir
  sabor entre partes (ej. 1kg jamón y queso + 1kg ternera, o 2kg ternera
  si elige el mismo sabor en ambas partes). Si el cliente quiere una
  proporción distinta a partes iguales, agrega el producto más de una vez
  con su propia selección. Las opciones son solo de selección: **no cambian
  el precio** del producto.
- **Cantidad y opciones al pedir**: si varias unidades de un producto con
  opciones reparten sus partes en un pool conjunto (ej. 4 tortas = 4
  unidades a repartir entre sabores) o si cada unidad abre su propia
  selección independiente, es una **configuración por producto** (el
  dueño la define al cargar el producto, no es un comportamiento fijo del
  sistema), con **reparto conjunto (pool) como valor por defecto** —
  coincide con el caso más común (combos como el de ñoquis); el dueño
  cambia a selección independiente por unidad solo para los productos
  que lo necesiten (ej. una torta por unidad). La interfaz de selección
  de opciones usa contadores (+/-) por opción, no desplegables, mostrando
  cuánto se lleva elegido del total y bloqueando la confirmación hasta
  completarlo.
- **Precio promocional opcional**: el dueño puede poner un producto en
  oferta cargando un **porcentaje de descuento** (ej. "10%"), y el sistema
  calcula solo el precio final — no hace falta escribir ambos precios a
  mano. Se muestra como "antes" (precio original tachado) y "ahora"
  (precio con descuento).
- **Combos/paquetes** (ej. "2 pizzas muzzarella — $12.000"): se cargan como
  un producto más, normalmente dentro de la categoría "Promos", con su
  propia foto y precio fijo. Al ser un producto como cualquier otro,
  también puede tener **opciones** si el dueño quiere (ej. elegir sabor
  para cada pizza del combo). Sin motor de reglas de descuento automático
  que detecte cantidades — es deliberadamente simple.

### 2. Armador de pedidos

Dos puntos de entrada sobre el mismo catálogo:

- **Público**: un link que el dueño comparte (redes, WhatsApp) para que el
  cliente arme su pedido sin necesidad de registrarse.
- **Interno**: la misma pantalla de armado, usada por quien administra
  para cargar a mano un pedido que llegó como mensaje de WhatsApp. Al
  identificar al cliente por su teléfono, el formulario sugiere repetir su
  pedido habitual, para minimizar clics.
- **Pegar el mensaje de WhatsApp**: en la carga interna, el administrador
  puede pegar el texto tal cual lo mandó el cliente (ej. "quiero un kilo
  de ñoquis para el sábado") y el sistema arma un borrador de pedido
  buscando coincidencias con el catálogo (producto, cantidad, fecha); el
  administrador solo confirma o corrige antes de guardarlo. Es un
  reconocimiento simple por coincidencia de texto contra el catálogo, no
  un asistente de lenguaje natural — si no encuentra una coincidencia
  clara, deja ese campo vacío para que el administrador lo complete.
- En ambas entradas: selector de cantidad por producto (no hace falta
  repetir el producto para pedir más de una unidad).
- Al cerrar el pedido se pide: nombre y teléfono del cliente (para
  identificar clientes frecuentes), la **fecha deseada** de entrega/retiro,
  y si el pedido es con envío, la **dirección** (texto libre, sin mapa ni
  geolocalización en v1) — todo en el mismo paso. El celular
  recuerda los datos del último pedido (ver "Datos recordados", al final).
- **Días bloqueados**: el dueño puede marcar fechas sin entregas ni retiros
  (feriados, día de descanso). Una fecha bloqueada no se puede confirmar:
  si el cliente la elige, se le avisa y tiene que elegir otra antes de
  poder cerrar el pedido (el pedido en sí no se pierde, solo la fecha).
- El selector de fecha/hora solo ofrece los horarios válidos de entrega y
  retiro, según el horario del negocio (ver punto 4) — no se puede pedir
  para un horario en que el negocio está cerrado.
- **Envío**: una única regla general configurable por el dueño — costo
  fijo de envío, gratis si el pedido supera un monto configurable. (Sin
  reglas por producto o por cantidad en v1; se agrega si hace falta.)
- **Descuento por método de pago**: un porcentaje de descuento general
  configurable, aplicado al total si el cliente paga en efectivo o por
  transferencia (como suelen ofrecer los comercios chicos). Como en v1 no
  hay otra forma de pago contemplada, no se le pregunta nada al cliente:
  el descuento se aplica siempre, se ve reflejado en el total en vivo y en
  el resumen de WhatsApp; lo que el administrador marca después en el
  panel ("efectivo" o "transferencia") es solo un dato de registro interno,
  no una condición para el descuento. Se aplica sobre el subtotal de
  productos, no sobre el costo de envío; el umbral de envío gratis también
  se evalúa sobre el subtotal de productos, antes de este descuento.
- El total se actualiza en vivo a medida que se arma el pedido.
- **Botón de repetir pedido**: en v1, visible solo en la carga interna, donde
  el administrador ya tiene el teléfono del cliente de entrada (por
  WhatsApp). En el pedido público el teléfono recién se pide al cerrar,
  así que no hay forma de reconocer al cliente a tiempo para ofrecerle el
  botón; se deja para una etapa futura, cuando se decida si conviene
  pedirlo como primer paso del pedido público.
- El pedido llega al dueño guardado directo en el panel (ver punto 3,
  "Aviso de pedido nuevo") — no depende de WhatsApp para llegar. Al
  terminar el pedido, un botón **opcional** le permite además abrir
  WhatsApp con el resumen ya redactado hacia el número del dueño (sin API
  de WhatsApp, sin costo), por si el cliente quiere avisar por ese medio
  también.
- **Botón "avisar que está listo"**: desde el panel, al marcar un pedido
  como listo, un botón abre WhatsApp con un mensaje ya redactado hacia el
  número del cliente avisándole.

### 3. Panel de pedidos (vista del dueño/administrador)

- Tarjetas de pedido, con vista lista y vista calendario. Al tocar un día
  en el calendario, se ve junto el detalle de pedidos de ese día y su
  resumen de producción — pensado como herramienta de planificación, no
  solo de consulta.
- Por pedido: fecha en que se hizo, fecha de entrega/retiro, si es retiro
  o envío, estado (pendiente / en preparación / listo / entregado /
  **cancelado** — para pedidos que no se concretan, así no ensucian el
  resumen de producción), si está pagado y con qué método (efectivo,
  transferencia, etc. — un dato simple, no una cuenta corriente), y el
  **canal de origen** (pedido público / cargado por el administrador).
- Vista de clientes frecuentes, a partir del nombre/teléfono capturado al
  pedir.
- **Aviso de pedido nuevo**: cuando un cliente completa un pedido público,
  llega directo al panel (no por WhatsApp) y dispara una notificación con
  sonido para que el administrador se entere aunque no esté mirando el
  panel en ese momento.
- **Resumen de producción**: una vista armada automáticamente a partir de
  los pedidos agrupados por fecha de entrega/retiro y producto/opciones
  (ej. "mañana: 6 kilos de ñoquis, 3 tortas de chocolate"), sin que el
  administrador tenga que escribir nada. En v1, el orden sugerido de
  preparación es simplemente por hora de entrega/retiro de cada pedido
  (lo que vence primero, se hace primero); si más adelante el dueño carga
  cuánto tarda cada producto en prepararse, la sugerencia puede afinarse
  con ese dato.
- **Guía rápida de primer uso**: la primera vez que el administrador entra
  al panel, una guía corta y salteable que explica lo esencial (dónde ver
  los pedidos, cómo marcar uno como listo, dónde está el resumen de
  producción). Solo para el panel — el catálogo público debe ser
  entendible sin guía; si un cliente la necesita, el problema es el
  catálogo, no la falta de guía.

### 4. Horarios del negocio

- El dueño carga, desde la administración, su **horario de atención** y su
  **horario de envíos/retiros**.
- Esa información se muestra al cliente en el armador de pedidos (público),
  para que sepa cuándo puede retirar o esperar su envío.
- **Horario de corte**, configurable (ej. "pedidos para mañana, hasta las
  20hs de hoy"): el selector de fecha/hora del armador no ofrece fechas
  que ya no llegan a prepararse a tiempo, para que no entren encargos
  imposibles de cumplir.
- **Identidad del negocio**: el dueño puede cargar un logo/ícono simple,
  que se muestra junto al nombre del negocio arriba del catálogo público.

### 5. Modelo de datos multi-negocio desde el día uno

Todo producto, pedido y cliente queda asociado a un negocio (`negocio_id`).
Esto no implica construir pantallas de alta de cuentas ni login de dueños
en v1 — hoy se da de alta un único negocio a mano; sumar otro negocio en
el futuro es crear su registro, no rediseñar el esquema.

## Principios de UX

- **Mobile-first**: los clientes llegan desde WhatsApp e Instagram, casi
  siempre desde el celular. El catálogo público sigue el patrón de las
  apps de delivery: categorías arriba, tarjetas con foto cuadrada, nombre,
  precio y botón de agregar, y una barra fija abajo con el total y el
  botón de confirmar. No más de 5-6 categorías visibles a la vez (se ven
  cómodas en el celular); "Promos" va siempre primera, por ser la que más
  vende.
- **Menos clics para el administrador**: todo lo que se pueda automatizar,
  se automatiza (resumen de producción, canal de origen, sugerencia de
  pedido habitual al cargar a mano) — los cambios de estado del pedido
  deben poder hacerse de un solo toque.

## Fuera de alcance v1 (non-goals) y hoja de ruta futura

Explícitamente fuera de v1, en el orden en que se abordarían después:

- **Etapa 2**: agente/bot de WhatsApp Business (API real, con costo y
  automatización de respuestas) — hoy se reemplaza por el botón de resumen
  manual. **Cuentas de mayoristas**: login de clientes mayoristas, precio
  mayorista diferenciado, y cuenta corriente (saldo) por mayorista. Se
  agrupan porque ambas son piezas grandes que requieren un sistema de login
  de clientes que hoy no existe.
  El ingreso, los precios y lo que debe cada uno ya tienen diseño propio en
  `2026-12-30-mayoristas-design.md`.
- **Etapa 3**: escaneo de comprobantes de transferencia para generar pagos
  automáticamente.
- **Etapa 4**: direcciones con pin en mapa (el cliente marca su ubicación)
  más una descripción en texto libre para encontrarla (ej. "portón negro,
  rejas blancas, número 332"), como paso previo a la optimización de rutas
  de reparto de envíos, que requiere ese nivel de detalle geolocalizado.
- **Nunca en v1, revisar más adelante si hace falta**: manejo de stock/
  inventario. Si se construye, debería ser **opcional por negocio** (cada
  microemprendedor decide si lo activa o no), y una vía barata para
  cargarlo/descontarlo sería lectura de código de barras o QR.
- **Idea futura, sin etapa asignada todavía**: cargar pedidos por voz
  (dictado) en la carga interna, como alternativa a pegar el texto de
  WhatsApp. Queda anotada para evaluar más adelante; no cambia el alcance
  de v1.

## Anti-objetivos

- No convertir v1 en un sistema de gestión contable (cuentas corrientes,
  mayoristas) — eso es justamente lo que se pospuso a la etapa 2.
- No requerir que el cliente final se registre o inicie sesión para hacer
  un pedido simple.
- No atar el diseño a un solo rubro (comida): la terminología, las
  categorías y el modelo de catálogo deben leer genérico.
- No construir un motor de reglas de descuento/combos complejo — los
  combos son productos publicados, no lógica de detección automática.

## Restricciones

- Presupuesto: $0 de costos fijos mientras el volumen sea bajo (negocio
  chico, pedidos son registros de texto, no van a llenar ningún plan
  gratuito por volumen).
- Código en el repositorio privado de GitHub `irixita/namnam` ya existente.
- Un solo negocio activo en producción durante v1.

## Enfoque técnico (decisión del diseñador, no del dueño del negocio)

**Elegido:**
- **GitHub** (`irixita/namnam`, privado) como control de versiones del
  código.
- **Netlify** para hosting, funciones de backend (Netlify Functions) y
  almacenamiento de fotos (Netlify Blobs), con despliegue automático al
  subir cambios al repositorio.
- **Neon** (Postgres estándar) como base de datos, desacoplada de Netlify.
  Se eligió sobre Supabase porque el plan gratis de Supabase pausa el
  proyecto tras una semana sin uso; Neon "duerme" el cómputo pero no
  bloquea ni borra datos, y al ser Postgres estándar no ata el proyecto a
  un proveedor específico.
- Login del dueño del negocio: simple (una sola cuenta de administrador),
  sin pantallas de alta/registro — no hace falta todavía con un solo
  negocio.

**Descartado:**
- No-code (Airtable/Glide/Softr): rápido para probar, pero no da el control
  de diseño "profesional y simple" pedido, y se queda corto para la futura
  integración con WhatsApp Business API.
- Supabase: ver arriba.

## Estilo visual

Se define en un documento aparte (`DESIGN.md`), antes de construir
pantallas, con opciones concretas para que el dueño del negocio elija.
Dirección acordada hasta ahora: estética orgánica, colores pastel en
fondos y detalles con texto en tonos oscuros para que se lea bien, y
layout mobile-first tipo apps de delivery (no el estilo de tiendas de
ropa, que no encaja con comida).

**Modo oscuro (pendiente, no v1):** el catálogo público puede resultar
muy brillante de noche. Queda anotado como mejora futura a resolver en
el `DESIGN.md` — un tema oscuro, activado por horario o por la
preferencia del celular del cliente, no por un modo separado a mantener.

## Lo que queda a cargo de quien construya

- Los montos exactos de la regla de envío, el umbral de envío gratis, y el
  porcentaje de descuento por pago en efectivo/transferencia son datos de
  configuración del dueño, no una decisión de diseño: deben ser editables
  desde el panel, sin valores fijados en código.
- La lista de categorías iniciales (ej. Promos, Pastas, Pizzas, Empanadas)
  la carga el dueño del negocio; el sistema no debe asumir un conjunto fijo.
- El detalle visual exacto (tipografía, paleta final, layout de las
  tarjetas) se resuelve en el `DESIGN.md` que sigue a este documento.
- El máximo de opciones seleccionables por producto es configurable por
  producto (no un número fijo global).
- Los nombres exactos de los estados de pedido pueden ajustarse en el
  copy final, pero las cuatro etapas (pendiente / en preparación / listo /
  entregado) son las que se pidieron.

## Decisiones pendientes (surgidas al construir el armador de pedidos)

Faltan definir con el dueño del negocio. Se indica qué hace hoy el sistema.

1. **Hora de entrega o retiro: resuelta.** El dueño configura en Ajustes, por
   separado para retiro y envío, si el cliente elige franja horaria o solo el
   día; cuánto dura la franja (1 a 4 horas) y la anticipación mínima (sin
   mínimo por defecto). El servidor aplica las mismas reglas que ve el
   cliente. Un pedido "solo el día" queda sin horario y va al final del día.
2. **Horario de corte.** Hoy solo frena pedidos para el mismo día. Falta
   decidir si también limita los de mañana ("pedidos para mañana, hasta las
   20hs de hoy").
3. **Privacidad y abuso: resuelto en parte.** Cada 15 minutos se aceptan 5
   pedidos por teléfono, y por conexión 60 intentos de pedido y 30 consultas
   de teléfono. Quien llega al límite puede mandar el pedido por WhatsApp.
   Los clientes marcados "De confianza" en el panel (mayoristas) no tienen tope
   por teléfono; el teléfono no se verifica, así que el tope por conexión sigue.
   Queda pendiente que un pedido nuevo puede cambiar el nombre guardado de un
   cliente.
4. **Torta "hasta 2 sabores".** Hoy se elige un sabor por unidad, así que una
   sola torta no puede ser mitad y mitad.

**Uso compartido del panel:** lo usan varias personas con la misma contraseña,
cada una en su dispositivo. Si dos cambian el estado del mismo pedido, la
segunda ve cómo quedó en lugar de pisarlo. Cambiar la contraseña cierra todas
las sesiones y corta los avisos. No queda registro de quién hizo cada cambio.

**Pedido por el dueño para más adelante (30/12/2026), sin diseño todavía:**

- **Descargar la lista de precios.** Desde el panel, la lista común y la de
  cada mayorista. Un mayorista que ingresó, solo la suya, con sus precios.
- **Actualizar muchos precios juntos**, sin ir uno por uno: sumar un porcentaje
  o un monto fijo (por ejemplo, para cubrir el envío), a todo o a una categoría.
  Propuesta a validar: ver cada precio antes y después, redondear, y poder
  deshacer. Va con las pantallas para editar productos (plan 4). Los pedidos ya
  hechos no cambian: guardan su propio precio.

**A tener en cuenta en el plan 4 (pantallas de configuración):** el seed corre
en cada deploy y vuelve a escribir `max_opciones` y `reparto_opciones`, así que
pisaría lo que el dueño edite. Hay que cambiarlo antes de esas pantallas. Además busca el
negocio por el nombre "Nam Nam": si se le cambia el nombre, crearía otro.

## Cantidades y día en la tienda (30/12/2026)

- "Agregar" pasa a ser un contador (− cantidad +) cuando el producto ya está en el carrito. La cantidad también se puede escribir.
- En los productos con opciones se pone directamente cuántas unidades de cada una, sin elegir antes la cantidad total.
- El carrito tiene un renglón por producto y opción, con el mismo contador. Si un renglón mezcla opciones, solo se puede quitar y volver a agregar.
- El día de entrega se elige de una lista con nombre ("Viernes 1 de enero") que muestra solo los días disponibles de los próximos dos meses. Reemplaza al campo de fecha del navegador, que en algunos muestra "dd ---- aaaa".

## Datos recordados (30/12/2026)

- Después de un pedido público, el navegador guarda nombre, teléfono y última dirección, y los carga en el siguiente. No salen de ese dispositivo.
- "No soy yo" los borra, por si el dispositivo es compartido. Los pedidos de mayoristas no los usan ni los cambian.
- La tienda ya no busca clientes por teléfono: cualquiera que escribiera un número ajeno veía su nombre y sus direcciones. Se eliminó `/api/cliente`.
- Si el teléfono no parece argentino o le faltan números, avisa sin impedir el pedido.

## Sonido de los avisos (30/12/2026)

- El sonido de la notificación lo decide cada teléfono. Por eso el panel, si sigue abierto, hace sonar además su propia campana, también con la pantalla bloqueada (ahí la repite tres veces). Usa el volumen multimedia.
- El navegador no deja sonar a una página recién abierta hasta que se la toca: el panel lo avisa. "Probar sonido", en Ajustes, permite comprobarlo sin hacer un pedido.

## Tienda abierta y día de entrega (30/12/2026)

- Con la tienda ya abierta, al usarla o volver a mirarla se fija si cambió el catálogo (como mucho cada 15 segundos). Lo que quedó sin stock se saca del carrito y se avisa; si cambió un precio, también. No consulta sola si nadie la toca.
- El servidor rechaza igual un pedido con algo sin stock, y la tienda se actualiza en ese momento.
- El día de entrega viene puesto en el primero disponible (hoy, si todavía se llega). El horario lo elige siempre el cliente. Si se rechaza ese día, no lo cambia sola.
