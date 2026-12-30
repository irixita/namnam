# Nam Nam v1, Plan 3: Panel de pedidos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el dueño entre con contraseña a un panel, vea los pedidos ordenados por horario, los gestione, se entere de los nuevos con sonido y configure cómo elige el cliente el momento de entrega.

**Architecture:** Página nueva en `/admin/`, separada del catálogo público, con JavaScript sin framework. Funciones `admin-*` de Netlify protegidas por una cookie firmada. Las reglas (resumen de producción, agrupado, horarios) son funciones puras compartidas y probadas aparte. El aviso de pedido nuevo usa notificaciones push del navegador, enviadas por `pedidos.js` después de guardar.

**Tech Stack:** Node ESM, `pg`, Netlify Functions, JavaScript sin framework, jsdom, `node --test`. Dependencia nueva: `web-push` 4.x.

**Spec:** `docs/superpowers/specs/2026-12-30-namnam-v1-design.md`, sección 3 completa y, de la 4, los tiempos de entrega. La referencia visual es la pantalla "Panel de pedidos" del mockup, con el verde que reemplazó al marrón.

## Resumen para el dueño

| Qué vas a poder hacer | Tarea |
|---|---|
| Elegir si el cliente ve franjas horarias o solo el día, por separado para retiro y envío; cuánto dura la franja; anticipación mínima | 2 y 7 |
| Entrar con una contraseña | 3 |
| Ver los pedidos por día y horario, con los atrasados arriba | 4, 5 y 6 |
| Pasar un pedido de estado con un toque, marcarlo pagado, avisar por WhatsApp que está listo | 6 |
| Ver qué falta preparar ("3 Torta: 2 Chocolate, 1 Vainilla") | 5 y 6 |
| Calendario y clientes frecuentes | 8 |
| Aviso con sonido, también con el panel cerrado | 9 |
| Guía corta la primera vez | 10 |

## Global Constraints

- Todo se filtra por `negocio_id`. El panel usa `Number(process.env.ADMIN_NEGOCIO_ID ?? 1)`; nunca lo recibe del navegador.
- Una sola cuenta de administrador, sin registro. La contraseña vive en `ADMIN_PASSWORD`; si falta, el panel responde 503 y nunca queda abierto.
- Estados: `pendiente`, `en_preparacion`, `listo`, `entregado`, `cancelado`. Cambiar al siguiente es un solo toque.
- "Hoy" y "ahora" se calculan en `America/Argentina/Buenos_Aires`.
- API en snake_case; NUMERIC pasa por `Number()`; las fechas salen de SQL como texto (`to_char(..., 'YYYY-MM-DD')`), las horas como `HH:MM`.
- Costo fijo $0: sin consultas periódicas con el panel cerrado u oculto.
- Textos genéricos, sin asumir comida. Pensado primero para celular; botones de 44 px como mínimo.
- Los archivos de pruebas nuevos van en `tests/`, no en `public/`, que se publica entero.
- Pruebas: `DATABASE_URL="postgresql://namnam:namnam@127.0.0.1:5432/namnam_test" npm test`. La base es compartida entre archivos en paralelo: usar fechas y teléfonos propios y restaurar lo que se modifique en `negocios`.

## Review Focus

- Cualquier función `admin-*` sin cookie, con cookie vencida o adulterada responde 401, y sin `ADMIN_PASSWORD` responde 503 (tareas 3, 4, 7, 8, 9).
- Un nombre o dirección con HTML, escrito por un cliente, se muestra como texto y no se ejecuta en el panel (tarea 6).
- Un pedido de un día anterior sin entregar sigue visible, como atrasado (tarea 5).
- Si el aviso falla o tarda, el pedido del cliente se confirma igual (tarea 9).
- Si se corta internet al cambiar un estado, la tarjeta vuelve al estado real y muestra el error (tarea 6).

## Modelo de datos (tarea 1)

```sql
ALTER TABLE negocios ADD COLUMN tiempo_retiro TEXT NOT NULL DEFAULT 'franja' CHECK (tiempo_retiro IN ('franja', 'dia'));
ALTER TABLE negocios ADD COLUMN tiempo_envio  TEXT NOT NULL DEFAULT 'franja' CHECK (tiempo_envio IN ('franja', 'dia'));
ALTER TABLE negocios ADD COLUMN anticipacion_minutos INTEGER NOT NULL DEFAULT 0 CHECK (anticipacion_minutos >= 0);

CREATE TABLE intentos (
  id SERIAL PRIMARY KEY,
  clave TEXT NOT NULL,
  ip TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX intentos_clave_ip_idx ON intentos (clave, ip, creado_en);

CREATE TABLE suscripciones_push (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX pedidos_negocio_fecha_idx ON pedidos (negocio_id, fecha_entrega);
```

Un pedido "solo el día" guarda `entrega_desde` y `entrega_hasta` en NULL.

---

## Task 1: Migración y límite de consultas por IP

`GET /api/cliente` y `POST /api/pedidos` son públicos y hoy no tienen límite. El mismo límite protege el login.

**Files:**
- Create: `db/migrations/005_panel.sql`, `netlify/lib/limite.js`
- Modify: `netlify/functions/cliente.js`, `netlify/functions/pedidos.js`, `db/migrate.test.js`
- Test: `tests/limite.test.js`

**Interfaces:**
- Produces: `superaLimite(db, { clave, ip, max, minutos }): Promise<boolean>`. Registra el intento y devuelve `true` si ya hubo más de `max` en la ventana. Borra los de más de un día. Con `ip` vacía devuelve `false`.
- Produces: `ipDe(event): string | undefined`, desde el encabezado `x-nf-client-connection-ip`.

- [ ] **Step 1: Pruebas que fallan** en `tests/limite.test.js`

```js
test('superaLimite permite max intentos y frena el siguiente, por ip y por clave', async () => {
  // ip única por corrida; max: 3
  // tres llamadas → false, cuarta → true; otra ip → false; otra clave → false
});
test('GET /api/cliente responde 429 después de 30 consultas en 15 minutos desde la misma ip', async () => {});
test('POST /api/pedidos responde 429 después de 15 pedidos en 15 minutos desde la misma ip', async () => {
  // cuerpos inválidos alcanzan: el límite se evalúa antes de validar
});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/limite.test.js`. Expected: FAIL, no existe `netlify/lib/limite.js`.
- [ ] **Step 3: Crear la migración** con el SQL de "Modelo de datos". En `db/migrate.test.js`, reemplazar las dos listas fijas de archivos por la lectura ordenada de `db/migrations/*.sql`.
- [ ] **Step 4: Implementar `limite.js`** y usarlo con `clave` `'cliente'` (30 en 15 min) y `'pedido'` (15 en 15 min). Respuesta: 429 `{ error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' }`. En `pedidos.js` se evalúa antes del `BEGIN`, para que el ROLLBACK no borre el intento.
- [ ] **Step 5: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 6: Commit** `Add panel schema and per-IP limits on public endpoints`

## Task 2: Tiempos de entrega configurables

**Files:**
- Modify: `public/pedido-reglas.js`, `public/carrito.js`, `public/index.html`, `netlify/functions/catalogo.js`, `netlify/functions/pedidos.js`
- Test: `public/pedido-reglas.test.js`, `public/carrito.test.js`, `tests/pedidos.test.js`, `tests/catalogo.test.js`

**Interfaces:**
- Consumes: columnas de la tarea 1.
- Produces: `opcionesEntrega({ fecha, modo, horariosAtencion, franjaMinutos, anticipacionMinutos, ahora }): { disponible: boolean, franjas: {desde, hasta}[] }`. Reemplaza a `franjasDisponibles`. Con `modo: 'dia'`, `franjas` es `[]`.
- Produces: `hoyEnNegocio(ahora: Date): string` (`YYYY-MM-DD`).
- `/api/catalogo` suma `tiempo_retiro`, `tiempo_envio` y `anticipacion_minutos` dentro de `negocio`.

**Reglas:**
- Una franja se ofrece si empieza después de `ahora` y faltan al menos `anticipacionMinutos` para que empiece. Cuenta también entre días: con 24 horas, a las 15:00 de hoy la primera franja de mañana es la que empieza a las 15:00 o después.
- En modo `dia`, la fecha está disponible si el último cierre de ese día cumple la misma condición.
- Sin disponibilidad, el mensaje es "Ya no llegamos a preparar un pedido para ese día. Elegí otro."

- [ ] **Step 1: Pruebas que fallan**

```js
// pedido-reglas.test.js; atención de 9 a 20, franjas de 120; ahora = 2026-12-30 10:55 en Argentina
test('opcionesEntrega: con 3 horas de anticipación, a las 10:55 la primera franja de hoy es la de las 15', () => {
  // desde → ['15:00', '17:00', '19:00']
});
test('opcionesEntrega: la anticipación de 24 horas también recorta las franjas de mañana', () => {
  // fecha 2026-12-31 → ['11:00', '13:00', '15:00', '17:00', '19:00']
});
test('opcionesEntrega: solo el día está disponible hasta que el cierre queda dentro de la anticipación', () => {
  // modo 'dia', hoy: 3 horas → true; 10 horas → false; franjas siempre []
});
// carrito.test.js
test('con envío solo por día, al pasar de retiro a envío desaparece el horario y se puede enviar sin elegirlo', () => {
  // tiempo_retiro 'franja', tiempo_envio 'dia'; body.hora_entrega === null
  // la confirmación muestra '10/03/2027' sin 'de ... a ...'
});
// tests/pedidos.test.js
test('POST /api/pedidos acepta hora_entrega null solo si ese tipo de entrega es por día', async () => {
  // por día → 201 y entrega_desde NULL; por franja → 400
});
test('POST /api/pedidos rechaza una franja dentro de la anticipación mínima', async () => {
  // anticipacion_minutos = 60 * 24 * 365 → 400
});
```

Las dos pruebas que cambian `negocios` usan un negocio propio creado en la prueba, con sus horarios y un producto, para no afectar a las que corren en paralelo.

- [ ] **Step 2: Verificar que fallan.** Run: `npm test`. Expected: fallan solo las nuevas y las que importaban `franjasDisponibles`.
- [ ] **Step 3: Implementar** las reglas y migrar los usos y pruebas de `franjasDisponibles`. El formulario oculta el campo de horario en modo `dia`.
- [ ] **Step 4: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 5: Commit** `Make delivery time mode and minimum notice configurable`

## Task 3: Sesión del administrador

**Files:**
- Create: `netlify/lib/sesion.js`, `netlify/functions/admin-login.js`
- Test: `tests/admin-login.test.js`

**Interfaces:**
- Consumes: `superaLimite`, `ipDe`.
- Produces: `crearCookie({ password, ahora }): string` (valor de `Set-Cookie`), `requerirAdmin(event, { ahora } = {}): null | respuesta`, `negocioAdmin(): number`.
- `POST /api/admin-login` con `{ password }` → 204 con cookie, 401, 429 o 503. `DELETE` → 204 y borra la cookie.

**Decisiones:** cookie `namnam_admin=<vencimiento_ms>.<hmac_sha256_hex>`, firmada con una clave derivada de `ADMIN_PASSWORD` (`scryptSync`, sal fija `'namnam-admin'`), así que cambiar la contraseña cierra todas las sesiones. Dura 30 días. Atributos: `HttpOnly; Secure; SameSite=Strict; Path=/`. Comparaciones con `timingSafeEqual` sobre hashes de igual largo. Límite: 10 intentos en 15 minutos por IP; un ingreso correcto borra los suyos.

- [ ] **Step 1: Pruebas que fallan**

```js
test('la contraseña correcta devuelve una cookie HttpOnly, Secure y SameSite=Strict que requerirAdmin acepta', async () => {});
test('una contraseña incorrecta devuelve 401 sin cookie', async () => {});
test('requerirAdmin rechaza con 401: sin cookie, vencida, firma cambiada, vencimiento cambiado, firmada con otra contraseña', () => {});
test('sin ADMIN_PASSWORD, login y requerirAdmin responden 503', async () => {});
test('después de 10 intentos fallidos desde una ip, el siguiente responde 429 aunque la contraseña sea correcta', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-login.test.js`. Expected: FAIL, no existe el módulo.
- [ ] **Step 3: Implementar** `sesion.js` y `admin-login.js`.
- [ ] **Step 4: Verificar que pasan** con el mismo comando y después `npm test`. Expected: 0 fallas.
- [ ] **Step 5: Commit** `Add admin login with a signed session cookie`

## Task 4: API de pedidos del panel

**Files:**
- Create: `netlify/functions/admin-pedidos.js`
- Test: `tests/admin-pedidos.test.js`

**Interfaces:**
- Consumes: `requerirAdmin`, `negocioAdmin`.
- Produces: `GET /api/admin-pedidos?desde=YYYY-MM-DD&hasta=YYYY-MM-DD` → `{ pedidos: Pedido[] }`, rango de hasta 100 días, por `fecha_entrega`, `entrega_desde` (NULL al final) e `id`.
- Produces: `PATCH /api/admin-pedidos?id=N` con `{ estado }` o `{ pagado, metodo_pago }` → `{ pedido: Pedido }`.

```js
Pedido = {
  id, creado_en,                    // ISO
  fecha_entrega, entrega_desde, entrega_hasta,   // 'YYYY-MM-DD', 'HH:MM' | null
  tipo_entrega, direccion,          // texto | null
  estado, canal_origen, pagado, metodo_pago,
  subtotal, costo_envio, total,     // números
  cliente: { id, nombre, telefono, frecuente },  // frecuente: 3 o más pedidos no cancelados
  items: [{ producto_id, nombre, cantidad, opciones: [{ nombre, cantidad }] }],
}
```

Opciones de un mismo ítem sumadas por nombre, sin importar el modo de reparto. `metodo_pago` es `'efectivo'` o `'transferencia'`, obligatorio si `pagado` es `true` y NULL si es `false`. Se permite cualquier cambio de estado, para poder corregir errores.

- [ ] **Step 1: Pruebas que fallan**

```js
test('GET y PATCH sin sesión responden 401 y no modifican nada', async () => {});
test('GET devuelve los pedidos del rango por horario, los de solo día al final, con opciones sumadas por nombre', async () => {});
test('GET rechaza con 400 fechas inexistentes, desde > hasta y rangos de más de 100 días', async () => {});
test('un cliente es frecuente desde el tercer pedido no cancelado', async () => {});
test('PATCH cambia el estado, y rechaza con 400 un estado desconocido', async () => {});
test('PATCH pagado exige efectivo o transferencia, y desmarcarlo borra el método', async () => {});
test('PATCH de un pedido de otro negocio responde 404', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-pedidos.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar** con una sola consulta de lectura (`json_agg`), no una por pedido.
- [ ] **Step 4: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 5: Commit** `Add admin orders API`

## Task 5: Reglas del panel

**Files:**
- Create: `public/admin/reglas.js`
- Test: `tests/admin-reglas.test.js`

**Interfaces:**
- Consumes: `Pedido` (tarea 4), `normalizarTelefono`.
- Produces:
  - `resumenProduccion(pedidos): { nombre, cantidad, opciones: {nombre, cantidad}[] }[]`. Solo `pendiente` y `en_preparacion`: es lo que falta hacer. Por cantidad descendente y nombre.
  - `agruparPorDia(pedidos, hoy): { clave, titulo, pedidos }[]`. Primero `'atrasados'` (fecha anterior a hoy, ni entregados ni cancelados), después cada día desde hoy. Títulos: "Atrasados", "Hoy", "Mañana", "Viernes 15/01". Los pedidos viejos cerrados no aparecen. Dentro del día, entregados y cancelados van al final.
  - `siguienteEstado(estado): { estado, accion } | null`. Acciones: "Empezar a preparar", "Marcar listo", "Marcar entregado".
  - `telefonoWhatsapp(telefono): string`. `'1122334455'`, `'01122334455'`, `'541122334455'` y `'+54 9 11 2233-4455'` dan `'5491122334455'`.
  - `linkListo(pedido, negocioNombre): string`. Mensaje: "Hola {nombre}! Tu pedido de {negocio} ya está listo para retirar." o, en envío, "ya está listo y sale para tu dirección."

- [ ] **Step 1: Pruebas que fallan**, una por función, con los valores de arriba, más:

```js
test('resumenProduccion: suma el mismo producto entre pedidos e ignora listos, entregados y cancelados', () => {
  // Torta x2 (1 Chocolate, 1 Vainilla) + Torta x1 (1 Chocolate) → { Torta, 3, [Chocolate 2, Vainilla 1] }
});
test('agruparPorDia: un pedido de ayer sin entregar aparece en Atrasados, uno entregado no', () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-reglas.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verificar que pasan** con el mismo comando. Expected: PASS.
- [ ] **Step 5: Commit** `Add panel rules: production summary, grouping, WhatsApp links`

## Task 6: Pantalla del panel: ingreso y lista

**Files:**
- Create: `public/admin/index.html`, `public/admin/panel.css`, `public/admin/panel.js`, `public/admin/pedidos.js`
- Test: `tests/admin-panel.test.js`

**Interfaces:**
- Consumes: tareas 3, 4 y 5; `formatPrecio`, `formatFecha`, `hoyEnNegocio`.
- Produces: `iniciarPanel(rootEl, { fetch, ahora }): Promise<{ recargar(): Promise<void> }>`. Muestra el ingreso si la API responde 401. Barra inferior con `[data-vista]`; las tareas 7 y 8 agregan las suyas a `VISTAS = { pedidos: { titulo, render(contenedor, contexto) } }`.
- Produces: `contexto = { api(ruta, opciones), ahora, recargar }`, donde `api` vuelve al ingreso ante un 401.
- Produces: `renderPedidos(contenedor, { pedidos, hoy, onCambiar(id, cambios) })`, que también usa el calendario.

**Pantalla:** resumen de producción de hoy arriba, sobre verde claro, y el de cada día junto a su título. Tarjeta: nombre, ⭐ si es frecuente, canal, franja o "En el día", retiro o dirección, productos con opciones, total, estado, pago. Botón principal con `siguienteEstado`; en `listo`, además "Avisar por WhatsApp". En un menú: elegir otro estado y cancelar, con confirmación. Rango pedido: 30 días atrás y 60 adelante. `<meta name="robots" content="noindex">`.

- [ ] **Step 1: Pruebas que fallan**

```js
test('sin sesión muestra el ingreso; con la contraseña correcta muestra los pedidos', async () => {});
test('una contraseña incorrecta y un 429 muestran su mensaje en español', async () => {});
test('la tarjeta muestra franja, productos con opciones, total y pago; un pedido sin franja dice "En el día"', async () => {});
test('un nombre y una dirección con <img onerror> se ven como texto', async () => {
  // querySelector('img') === null y textContent contiene '<img'
});
test('un toque en el botón principal manda PATCH con el siguiente estado y actualiza la tarjeta', async () => {});
test('si el PATCH falla, la tarjeta conserva el estado anterior y muestra el error', async () => {});
test('marcar pagado pide elegir efectivo o transferencia', async () => {});
test('cancelar pide confirmación antes de mandar el PATCH', async () => {});
test('sin pedidos muestra "Todavía no hay pedidos."', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-panel.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.** Todo texto de datos con `textContent`, nunca `innerHTML`.
- [ ] **Step 4: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 5: Mirarlo en el navegador** a 360x640, 390x844 y 1280x800, con 12 pedidos de prueba en los cinco estados. Expected: nada tapado ni cortado.
- [ ] **Step 6: Commit** `Add the admin panel with login and order list`

## Task 7: Ajustes de tiempos de entrega

**Files:**
- Create: `netlify/functions/admin-ajustes.js`, `public/admin/ajustes.js`
- Modify: `public/admin/panel.js`
- Test: `tests/admin-ajustes.test.js`

**Interfaces:**
- Consumes: `requerirAdmin`, `negocioAdmin`, `VISTAS`, `opcionesEntrega`.
- Produces: `GET` y `PATCH /api/admin-ajustes` con `{ tiempo_retiro, tiempo_envio, franja_minutos, anticipacion_minutos }`. `PATCH` acepta un subconjunto y devuelve todos.

**Pantalla:** "Retiro" y "Envío", cada uno con "Por franja horaria" o "Solo el día". Duración de la franja: 1, 2, 3 o 4 horas. Anticipación mínima: sin mínimo, 1, 2, 3, 6 o 12 horas, 1 día o 2 días. Debajo, una vista previa: "Si alguien pide ahora, lo primero que puede elegir es: ...".

- [ ] **Step 1: Pruebas que fallan**

```js
test('GET y PATCH sin sesión responden 401', async () => {});
test('PATCH guarda los ajustes y /api/catalogo los devuelve', async () => {});
test('PATCH rechaza con 400 modos desconocidos, franjas fuera de 60/120/180/240 y anticipación negativa o mayor a 20160', async () => {});
test('la pantalla muestra los valores guardados, los cambia y confirma "Guardado"', async () => {});
test('la vista previa cambia al elegir otra anticipación, antes de guardar', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-ajustes.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.** La prueba que guarda usa un negocio propio mediante `ADMIN_NEGOCIO_ID`.
- [ ] **Step 4: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 5: Commit** `Let the owner configure delivery times and minimum notice`

## Task 8: Calendario y clientes

**Files:**
- Create: `public/admin/calendario.js`, `public/admin/clientes.js`, `netlify/functions/admin-clientes.js`
- Modify: `public/admin/panel.js`
- Test: `tests/admin-calendario.test.js`, `tests/admin-clientes.test.js`

**Interfaces:**
- Consumes: `renderPedidos`, `resumenProduccion`, `VISTAS`, `GET /api/admin-pedidos`.
- Produces: `GET /api/admin-clientes` → `{ clientes: [{ id, nombre, telefono, pedidos, ultimo_pedido, frecuente }] }`. Cuenta pedidos no cancelados, por cantidad descendente; hasta 200.
- Produces: `diasDelMes(anio, mes): (string | null)[]`, semanas de lunes a domingo, con `null` en los huecos.

- [ ] **Step 1: Pruebas que fallan**

```js
test('diasDelMes: enero de 2027 empieza con cuatro huecos y termina el 31', () => {}); // el 1/1/2027 es viernes
test('cada día muestra cuántos pedidos no cancelados tiene; tocarlo muestra su resumen y sus pedidos', async () => {});
test('pasar de diciembre a enero pide el rango del mes nuevo', async () => {});
test('admin-clientes sin sesión responde 401; con sesión ordena por cantidad y no cuenta cancelados', async () => {});
test('la vista de clientes marca a los frecuentes y enlaza a su WhatsApp', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-calendario.test.js tests/admin-clientes.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 5: Commit** `Add calendar and customer views to the panel`

## Task 9: Aviso de pedido nuevo

Se usan notificaciones push porque llegan con el panel cerrado y sin consultas periódicas, que mantendrían despierta la base y gastarían el plan gratis.

**Files:**
- Create: `netlify/lib/avisos.js`, `netlify/functions/admin-avisos.js`, `public/admin/avisos.js`, `public/admin/sw.js`, `public/admin/manifest.webmanifest`, `public/admin/icono-192.png`, `public/admin/icono-512.png`
- Modify: `package.json` (`web-push`), `netlify/functions/pedidos.js`, `public/admin/panel.js`, `public/admin/index.html`
- Test: `tests/avisos.test.js`

**Interfaces:**
- Consumes: `requerirAdmin`, `negocioAdmin`, `recargar` del panel.
- Produces: `avisarPedidoNuevo(db, negocioId, { pedidoId, clienteNombre, cuando, total }, { enviar, timeoutMs = 3000 }): Promise<void>`. Nunca lanza. Borra las suscripciones que respondan 404 o 410. Sin claves configuradas no hace nada.
- `GET /api/admin-avisos` → `{ clave_publica }` (o `null`); `POST` con la suscripción del navegador → 204; `DELETE` con `{ endpoint }` → 204.
- Variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`. El contacto VAPID es la dirección del sitio (`process.env.URL`), no un correo.

**Comportamiento:** botón "Activar avisos con sonido", porque el navegador exige un toque. El service worker muestra siempre la notificación, que suena con el tono del dispositivo; si hay un panel abierto, además le avisa para que recargue la lista y haga sonar una campanita. Tocarla abre `/admin/`. En iPhone, si el panel no está agregado a la pantalla de inicio, el botón explica cómo agregarlo. Si no hay permiso o soporte, el panel recarga cada 60 segundos solo mientras está visible, y lo dice.

- [ ] **Step 1: Pruebas que fallan**

```js
test('avisarPedidoNuevo manda el aviso a todas las suscripciones del negocio y borra las vencidas (410)', async () => {});
test('avisarPedidoNuevo no lanza si el envío falla, y termina dentro del límite si el envío nunca responde', async () => {
  // enviar: () => new Promise(() => {}), timeoutMs: 50
});
test('POST /api/pedidos responde 201 aunque el aviso falle', async () => {});
test('admin-avisos sin sesión responde 401; suscribir dos veces el mismo dispositivo deja una sola fila', async () => {});
test('sin permiso, el panel recarga cada 60 segundos solo mientras está visible', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/avisos.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.** En `pedidos.js` se llama después del `COMMIT`.
- [ ] **Step 4: Verificar que `web-push` funciona empaquetado.** Run: `npx esbuild netlify/functions/pedidos.js --bundle --platform=node --format=esm --external:@netlify/database --external:pg --outfile=<scratchpad>/pedidos.mjs`. Expected: sin errores.
- [ ] **Step 5: Correr todo.** Run: `npm test`. Expected: 0 fallas.
- [ ] **Step 6: Commit** `Notify the owner of new orders with push notifications`

## Task 10: Guía de primer uso y revisión final

**Files:**
- Create: `public/admin/guia.js`
- Modify: `public/admin/panel.js`, `docs/superpowers/specs/2026-12-30-namnam-v1-design.md`
- Test: `tests/admin-guia.test.js`

**Interfaces:**
- Produces: `mostrarGuia(rootEl, { storage }): void`. Tres pasos: dónde ver los pedidos y qué falta preparar, cómo marcar uno como listo y avisar, cómo activar los avisos. Se puede saltear; recuerda en `localStorage` la clave `namnam_guia_vista`. Se reabre desde Ajustes.

- [ ] **Step 1: Pruebas que fallan**

```js
test('la guía aparece la primera vez, se puede saltear y no vuelve a aparecer', async () => {});
test('si localStorage no está disponible, el panel funciona igual', async () => {});
```

- [ ] **Step 2: Verificar que fallan.** Run: `node --test tests/admin-guia.test.js`. Expected: FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Actualizar el diseño:** tiempos de entrega y límite por IP pasan de pendientes a resueltos.
- [ ] **Step 5: Recorrido completo en el navegador:** hacer un pedido en el catálogo, verlo en el panel, llevarlo a entregado, cobrarlo, cambiar los ajustes y comprobar que el catálogo los respeta. Expected: sin errores de página.
- [ ] **Step 6: Correr todo y commit** `Add first-use guide to the panel`

## Antes de publicar (con el OK del dueño)

1. Averiguar por qué Netlify no publicó la versión anterior.
2. Cargar en Netlify `ADMIN_PASSWORD` (la elige el dueño, 12 caracteres o más, y la escribe directo en Netlify, nunca en el chat) y las dos claves VAPID.
3. Cargar el teléfono del negocio, para el botón de WhatsApp del cliente.
4. Probar un aviso real en el celular del dueño: es lo único que no se puede comprobar acá.

## Fuera de este plan

- **Plan 3b, carga interna:** cargar pedidos a mano, pegar el mensaje de WhatsApp y repetir pedido. Usa este panel y se prueba por separado.
- **Plan 4, configuración:** productos, fotos, precios, envío, descuento, horarios de atención y días bloqueados. Antes hay que evitar que el seed pise lo que edite el dueño.
- Siguen abiertas, sin frenar este plan: el alcance del horario de corte, la torta mitad y mitad, y que un pedido nuevo pueda cambiar el nombre guardado de un cliente.
