# Mayoristas: plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada mayorista entre con su teléfono y contraseña, vea sus precios y pida con su cuenta, y que el dueño vea en el panel cuánto le debe cada uno.

**Architecture:** La cuenta mayorista es una tabla aparte, una por cliente; la contraseña y la invitación viven en otra, para sumar Google después. La sesión es un código al azar guardado como hash, en una cookie distinta de la del panel. Un solo módulo calcula precios y lo usan el catálogo y la creación de pedidos. La tienda es la misma: el servidor responde con otros precios según la sesión.

**Tech Stack:** Node ESM, `pg`, `node:crypto` (scrypt), Netlify Functions, JavaScript sin framework, jsdom, `node --test`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-30-mayoristas-design.md`

## Resumen para el dueño

| Qué vas a poder hacer | Tarea |
|---|---|
| Registrar un mayorista con su descuento, mandarle la invitación, quitarle el acceso | 3 y 6 |
| El mayorista crea su contraseña, entra y sale | 2 y 7 |
| Ve sus precios y pide sin escribir sus datos | 4, 5 y 8 |
| Poner una compra mínima mayorista | 5, 6 y 8 |
| Ver cuánto te debe cada uno y marcar lo cobrado | 3 y 6 |

## Global Constraints

- El precio y la identidad salen de la sesión, nunca de un dato que mande la página.
- Todo se filtra por `negocio_id`. En el panel, `negocioAdmin()`; nunca lo recibe del navegador.
- Precio mayorista: `min(round(precio * (1 - descuento/100)), precio con promo)`. Sin `descuento_pago_pct`. Envío, horarios y anticipación, iguales a los comunes.
- Contraseña: 8 a 200 caracteres. Invitación: un uso, vence a los 7 días. Sesión: 90 días.
- Límite de ingreso: 10 intentos cada 15 minutos por conexión, y 10 por teléfono.
- Cookie `namnam_mayorista`: `HttpOnly; Secure; SameSite=Strict; Path=/`.
- En la base, invitaciones y sesiones solo como SHA-256; contraseñas con `scrypt` y sal propia de 16 bytes.
- Respuestas de `/api/catalogo` y de ingreso: `Cache-Control: private, no-store`.
- API en snake_case; NUMERIC pasa por `Number()`. Textos genéricos, en rioplatense. Botones de 44 px como mínimo.
- Los textos de clientes van siempre como texto (`textContent` o `el`), nunca como HTML.
- Pruebas nuevas en `tests/`, con negocio propio (`crearNegocio`) y teléfonos propios. Correr con `DATABASE_URL="postgresql://namnam:namnam@127.0.0.1:5432/namnam_test" npm test`.

## Review Focus

- Escribir el teléfono de un mayorista en la tienda común, también con 0, 15 o 54 adelante: no muestra nombre ni direcciones, no cambia su nombre, no suma a su deuda (tarea 5).
- La sesión vence o se quita el acceso con el carrito armado: el pedido se rechaza, el carrito queda y puede ingresar ahí mismo (tareas 5 y 8).
- La vista previa de WhatsApp abre el link de la invitación: no la gasta (tareas 2 y 7).
- Dos dispositivos usan la misma invitación a la vez: una sola contraseña queda creada (tarea 2).
- Alguien arma el carrito y después ingresa: los productos ya elegidos pasan a su precio (tarea 8).

---

### Task 1: Tablas, teléfono canónico y precios

**Files:**
- Create: `db/migrations/008_mayoristas.sql`, `netlify/lib/precios.js`, `tests/precios.test.js`
- Modify: `public/pedido-reglas.js`, `public/admin/reglas.js`, `netlify/functions/catalogo.js`, `netlify/functions/pedidos.js`

**Interfaces — Produces:**
- `telefonoCanonico(telefono: string) → string` en `public/pedido-reglas.js`: las 10 cifras nacionales, con la lógica que hoy está en `telefonoWhatsapp`, que pasa a ser `` `549${telefonoCanonico(t)}` ``.
- `precioDe(producto, descuentoMayorista = null) → { precio, precio_con_descuento }` en `netlify/lib/precios.js`. Reemplaza a `withDescuento` y `precioConDescuento`.

```sql
ALTER TABLE negocios ADD COLUMN minimo_mayorista NUMERIC CHECK (minimo_mayorista > 0);
ALTER TABLE pedidos ADD COLUMN mayorista BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE mayoristas (
  cliente_id INTEGER PRIMARY KEY REFERENCES clientes(id),
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  telefono_canonico TEXT NOT NULL,
  descuento_pct NUMERIC NOT NULL CHECK (descuento_pct > 0 AND descuento_pct < 100),
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (negocio_id, telefono_canonico)
);
CREATE TABLE mayorista_claves (
  cliente_id INTEGER PRIMARY KEY REFERENCES mayoristas(cliente_id),
  password_hash TEXT,
  invitacion_hash TEXT UNIQUE,
  invitacion_vence TIMESTAMPTZ
);
CREATE TABLE mayorista_sesiones (
  token_hash TEXT PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES mayoristas(cliente_id),
  vence_en TIMESTAMPTZ NOT NULL
);
CREATE INDEX mayorista_sesiones_cliente_idx ON mayorista_sesiones (cliente_id);
```

- [ ] **Step 1: Pruebas que fallan**

```js
test('precioDe: común, con promo, mayorista, y el menor de los dos sin sumarlos', () => {
  const p = (precio, descuento_pct = null) => ({ precio: String(precio), descuento_pct });
  assert.deepEqual(precioDe(p(1000)), { precio: 1000, precio_con_descuento: 1000 });
  assert.equal(precioDe(p(1000, 20)).precio_con_descuento, 800);
  assert.equal(precioDe(p(1000), 15).precio_con_descuento, 850);
  assert.equal(precioDe(p(1000, 20), 15).precio_con_descuento, 800);
  assert.equal(precioDe(p(1000, 10), 15).precio_con_descuento, 850);
  assert.equal(precioDe(p(999), '12.5').precio_con_descuento, 874);
});
test('telefonoCanonico: el mismo número escrito de cualquier forma', () => {
  for (const t of ['1122334455', '011 15 2233-4455', '+54 9 11 2233-4455', '541122334455']) {
    assert.equal(telefonoCanonico(t), '1122334455', t);
  }
});
```

- [ ] **Step 2:** Run `node --test tests/precios.test.js`. Expected: FAIL, no existe `precios.js`.
- [ ] **Step 3:** Escribir la migración, los dos módulos, y usar `precioDe` en `catalogo.js` y `pedidos.js`.
- [ ] **Step 4:** Run `npm test`. Expected: todo pasa, sin cambiar pruebas anteriores.
- [ ] **Step 5: Commit** `Add wholesaler tables and a single price module`

### Task 2: Contraseña, invitación y sesión

**Files:**
- Create: `netlify/lib/mayorista.js`, `netlify/functions/mayorista-ingreso.js`, `netlify/functions/mayorista-invitacion.js`, `tests/mayorista-ingreso.test.js`
- Modify: `tests/ayuda.js`

**Interfaces — Produces** (`netlify/lib/mayorista.js`):
- `crearInvitacion(db, clienteId) → Promise<string>`: 32 bytes en base64url; reemplaza la anterior.
- `usarInvitacion(db, token, password) → Promise<clienteId | null>`: un solo `UPDATE ... WHERE invitacion_hash = $1 AND invitacion_vence > now()` con la cuenta activa; borra la invitación y todas las sesiones.
- `ingresar(db, { negocioId, telefono, password }) → Promise<clienteId | null>`: si no hay cuenta, igual calcula un `scrypt`.
- `abrirSesion(db, clienteId) → Promise<string>`: valor completo de `Set-Cookie`; borra las sesiones vencidas.
- `sesionMayorista(db, event, negocioId) → Promise<{ cliente_id, nombre, telefono, descuento_pct } | null>`: solo con cuenta activa.
- `quitarAcceso(db, clienteId)`: `activo = false`, borra contraseña, invitación y sesiones.
- `esTelefonoMayorista(db, negocioId, telefono) → Promise<boolean>`: compara el canónico, con la cuenta activa o no.
- `COOKIE_MAYORISTA_VENCIDA`.
- `tests/ayuda.js`: `crearMayorista(pool, negocioId, { nombre, telefono, descuento_pct = 15 }) → { clienteId, telefono, cookie }`, con la sesión abierta.

**HTTP:**
- `POST /api/mayorista-ingreso { negocio_id, telefono, password }` → 204 con cookie, o 401 `El teléfono o la contraseña no son correctos.`; `DELETE` → 204, borra la sesión y la cookie.
- `POST /api/mayorista-invitacion { token }` → 200 `{ nombre }`, sin gastarla. Con `password` → 204 con cookie. Inválida, usada o vencida → 410 `Esta invitación ya no sirve. Pedí una nueva.` Contraseña corta → 400 `La contraseña tiene que tener 8 caracteres o más.`
- Los límites usan `superaLimite` con claves `mayorista` (ip), `mayorista-tel` (`ip: negocio + canónico`) e `invitacion` (ip). Un ingreso correcto borra los suyos.

- [ ] **Step 1: Pruebas que fallan**, contra los handlers:
  - `la invitación se consulta sin gastarse, crea la contraseña una vez y deja la sesión abierta`: dos consultas dan 200 con el nombre; con `password` 204 y cookie; repetirla, 410.
  - `dos usos simultáneos de la misma invitación: uno crea la contraseña y el otro recibe 410`: `Promise.all`, estados ordenados `[204, 410]`.
  - `una invitación vencida, reemplazada o de una cuenta sin acceso responde 410`.
  - `ingresa con el teléfono escrito de otra forma; teléfono desconocido y contraseña equivocada dan la misma respuesta`: `deepEqual` de `statusCode` y `body`.
  - `una contraseña nueva cierra las sesiones anteriores`: `sesionMayorista` con la cookie vieja es `null`.
  - `quitar el acceso corta la sesión en el momento`.
  - `una sesión no sirve en otro negocio, ni en una función admin`: `requerirAdmin` con esa cookie da 401.
  - `el intento 11 responde 429, por conexión y por teléfono desde conexiones distintas`.
  - `la base no guarda la contraseña, la invitación ni la sesión en claro`: ninguna fila contiene esos textos.
  - `salir borra la sesión`.
- [ ] **Step 2:** Run `node --test tests/mayorista-ingreso.test.js`. Expected: FAIL, no existen los módulos.
- [ ] **Step 3:** Implementar. Formato del hash: `scrypt$<sal hex>$<hash hex>`, comparado con `timingSafeEqual`.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Add wholesaler sign-in and invitations`

### Task 3: API del panel para mayoristas

**Files:**
- Create: `netlify/functions/admin-mayoristas.js`, `tests/admin-mayoristas.test.js`
- Modify: `netlify/functions/admin-pedidos.js`, `admin-clientes.js`, `admin-ajustes.js`

**Interfaces — Consumes:** `crearInvitacion`, `quitarAcceso` (tarea 2). **Produces:**
- `GET /api/admin-mayoristas` → `{ negocio: { nombre }, mayoristas: [{ id, nombre, telefono, descuento_pct, activo, acceso: 'sin_invitar' | 'invitado' | 'listo', debe, debe_pedidos, en_camino, en_camino_pedidos }] }`, por `debe` descendente y nombre.
- `POST { nombre, telefono, descuento_pct }` → 201 `{ id }`. Reusa el cliente con el mismo teléfono canónico. Ya registrado → 409 `Ese teléfono ya es de un mayorista.`
- `PATCH ?id= { descuento_pct }` → 200; `PATCH ?id= { activo: false }` → `quitarAcceso`; `{ activo: true }` lo reactiva sin contraseña.
- `POST ?id=&accion=invitar` → 200 `{ token }`; sin acceso → 409.
- `GET /api/admin-pedidos?por_cobrar=<cliente_id>` → sus pedidos con cuenta, no cancelados y sin pagar, del más viejo al más nuevo. Cada pedido suma `mayorista: boolean`.
- `admin-clientes` deja de listar a los mayoristas. `admin-ajustes` acepta y devuelve `minimo_mayorista` (`null` o número mayor a 0).

- [ ] **Step 1: Pruebas que fallan**:
  - `cada operación sin sesión responde 401` y `no toca mayoristas de otro negocio (404)`.
  - `registrar reusa al cliente existente aunque el teléfono esté escrito distinto, y repetirlo da 409`.
  - `rechaza descuentos 0, 100, negativos o de texto, y teléfono o nombre vacíos`.
  - `debe suma lo entregado sin pagar; en camino, lo no entregado; no cuentan cancelados, pagados ni pedidos hechos sin la cuenta`: con pedidos de 1000 (entregado), 500 (pendiente), 300 (cancelado), 200 (entregado y pagado) y 700 (entregado, `mayorista = false`) da `debe: 1000, debe_pedidos: 1, en_camino: 500, en_camino_pedidos: 1`.
  - `por_cobrar trae esos mismos pedidos y marcarlos pagados baja la deuda`.
  - `el mínimo se guarda, se borra con null y rechaza 0 y texto`.
- [ ] **Step 2:** Run `node --test tests/admin-mayoristas.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Add wholesaler management API and balances`

### Task 4: Catálogo con precios mayoristas

**Files:**
- Modify: `netlify/functions/catalogo.js`
- Test: `tests/mayorista-tienda.test.js`

**Interfaces — Consumes:** `sesionMayorista`, `precioDe`. **Produces:** con sesión, `GET /api/catalogo` suma `mayorista: { nombre, minimo: number | null, direcciones: [{ id, etiqueta, direccion }] }`, los precios salen con su descuento y `negocio.descuento_pago_pct` es 0. Sin sesión, `mayorista: null` y todo igual que hoy.

- [ ] **Step 1: Pruebas que fallan**:
  - `con sesión ve su precio, el menor si hay promo, y sin descuento por pago`.
  - `sin sesión, con una vencida o de otro negocio, la respuesta es idéntica a la común`: `deepEqual` de los cuerpos.
  - `la respuesta no se guarda en caché`: encabezado `private, no-store`.
- [ ] **Step 2:** Run `node --test tests/mayorista-tienda.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Serve wholesale prices to signed-in wholesalers`

### Task 5: Pedidos con cuenta y protección del teléfono

**Files:**
- Modify: `netlify/functions/pedidos.js`, `netlify/functions/cliente.js`
- Test: `tests/mayorista-tienda.test.js`

**Interfaces — Consumes:** `sesionMayorista`, `esTelefonoMayorista`, `precioDe`. **Produces:** `POST /api/pedidos` acepta `como_mayorista: true`:
- con sesión: cliente, nombre y precios salen de la cuenta, `mayorista = true`, sin tope por teléfono;
- sin sesión válida: 401 `{ error: 'Tu sesión se cerró. Ingresá de nuevo para seguir.', codigo: 'sesion' }`;
- por debajo del mínimo: 400 `La compra mínima mayorista es de $X.`, comparando el subtotal sin envío.

Sin esa marca el pedido es común, aunque haya cookie.

- [ ] **Step 1: Pruebas que fallan**:
  - `guarda el pedido a su nombre y a su precio aunque el cuerpo traiga otro nombre, teléfono o precio`.
  - `el total coincide con el que calcula la tienda, con promo, con envío y sin descuento por pago`: compara con `calcularTotal` sobre los precios de `/api/catalogo`.
  - `con el acceso quitado responde 401 con codigo sesion y no guarda nada`.
  - `justo en el mínimo entra; un peso menos, no; el envío no cuenta`.
  - `hace 7 pedidos seguidos sin tope por teléfono`.
  - `un pedido sin ingresar con su teléfono, escrito de tres formas, va a precio común, no suma deuda y no cambia su nombre`.
  - `sin ingresar no se puede usar una dirección guardada de un mayorista`: 400.
  - `GET /api/cliente con el teléfono de un mayorista responde igual que uno desconocido`: 404 y mismo cuerpo, también escrito de otra forma.
- [ ] **Step 2:** Run `node --test tests/mayorista-tienda.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implementar. En `upsertCliente`, el nombre de un mayorista no se actualiza.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Take wholesale orders and protect wholesaler data`

### Task 6: Panel

**Files:**
- Create: `public/admin/mayoristas.js`, `tests/admin-mayoristas-vista.test.js`
- Modify: `public/admin/clientes.js`, `pedidos.js`, `ajustes.js`, `panel.css`, `reglas.js`

**Interfaces — Consumes:** API de la tarea 3; `el`, `renderPedidos`, `contexto.cambiar`. **Produces:**
- `renderMayoristas(contenedor, contexto)`, llamado al principio de `renderClientes`.
- `linkInvitacion({ nombre, telefono }, negocioNombre, origen, token)` en `reglas.js`: abre WhatsApp con `Hola <nombre>! Te invito a ver los precios mayoristas de <negocio>. Creá tu contraseña acá: <origen>/mayorista/#<token>. El link sirve una sola vez y vence en 7 días.`

Mandar la invitación son dos toques: "Crear invitación" pide el código y muestra "Abrir WhatsApp", porque los celulares bloquean una ventana que se abre después de esperar una respuesta.

- [ ] **Step 1: Pruebas que fallan**:
  - `muestra cada mayorista con su descuento, lo que debe y lo que va en camino; el nombre va como texto`.
  - `agregar valida, muestra el error del servidor sin borrar lo escrito, y al guardar aparece en la lista`.
  - `crear invitación muestra el botón de WhatsApp con el link después de #`.
  - `quitar acceso pide confirmación; después ofrece dar acceso de nuevo`.
  - `ver pedidos lista los que faltan cobrar y al marcar pagado se actualiza lo que debe`.
  - `la tarjeta de un pedido mayorista lleva la etiqueta; las demás no`.
  - `Ajustes guarda la compra mínima y la deja vacía si no hay`.
- [ ] **Step 2:** Run `node --test tests/admin-mayoristas-vista.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Manage wholesalers from the panel`

### Task 7: Ingreso e invitación en la tienda

**Files:**
- Create: `public/ingreso.js`, `public/mayorista/index.html`, `public/mayorista/invitacion.js`, `tests/mayorista-vista.test.js`
- Modify: `public/catalogo.js` (exportar `abrirHoja`), `public/index.html`

**Interfaces — Produces:**
- `renderIngreso(contenedor, { negocioId, onListo })`: formulario con teléfono y contraseña; el error queda a la vista y no borra el teléfono.
- `iniciarInvitacion(rootEl, { token, onListo })`: saluda por el nombre, pide la contraseña dos veces y, al terminar, `onListo` abre la tienda. La página lee el código de `location.hash` y lo quita de la barra con `history.replaceState`.

- [ ] **Step 1: Pruebas que fallan**:
  - `ingresar bien llama a onListo; mal, muestra el error y conserva el teléfono; sin conexión, lo dice`.
  - `la invitación saluda, avisa si las contraseñas no coinciden o son cortas sin llamar al servidor, y crea la contraseña`.
  - `una invitación que ya no sirve lo dice y no muestra el formulario`.
- [ ] **Step 2:** Run `node --test tests/mayorista-vista.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Add wholesaler sign-in and invitation screens`

### Task 8: Tienda y carrito mayoristas

**Files:**
- Create: `public/tienda.js`
- Modify: `public/index.html` (el script pasa a `tienda.js`), `public/carrito.js`
- Test: `tests/mayorista-vista.test.js`

**Interfaces — Consumes:** `mayorista` del catálogo (tarea 4), `renderIngreso` y `abrirHoja` (tarea 7), `codigo: 'sesion'` (tarea 5). **Produces:** `iniciarTienda(doc, { negocioId })`; `renderCarrito` recibe `config.mayorista` y `onSesionCerrada`.

- Con sesión: cartel "Precios mayoristas · <nombre>" con "Salir"; sin sesión, "Soy mayorista" al pie.
- En el carrito no pide nombre ni teléfono, ofrece sus direcciones y manda `como_mayorista: true`.
- Bajo el mínimo: `Te faltan $X para la compra mínima de $Y.` y "Enviar pedido" deshabilitado.
- Al ingresar o salir se vuelve a pedir el catálogo y los productos del carrito toman el precio nuevo por `productoId`; los que ya no están se quitan con aviso.

- [ ] **Step 1: Pruebas que fallan**:
  - `con sesión muestra el cartel y sus precios; sin sesión, "Soy mayorista"`.
  - `ingresar con productos en el carrito los pasa al precio mayorista; salir los vuelve al común`.
  - `el pedido mayorista no pide datos personales y manda como_mayorista sin precio`.
  - `bajo el mínimo no deja enviar y dice cuánto falta; al llegar, deja`.
  - `si la sesión se cerró, abre el ingreso, conserva carrito, fecha y dirección, y después de ingresar se puede enviar`.
- [ ] **Step 2:** Run `node --test tests/mayorista-vista.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Show wholesale prices and checkout in the store`

### Task 9: Prueba completa

- [ ] **Step 1:** Recorrido en Chromium a 360 y 1280 px: registrar mayorista → crear invitación → crear contraseña en otro navegador → ver sus precios → pedir → el pedido llega con la etiqueta → marcar entregado → "Debe" sube → marcar pagado → "Debe" baja → quitar acceso → el pedido siguiente es rechazado. Expected: 0 errores de página, sin desborde horizontal, sin botones de menos de 44 px.
- [ ] **Step 2:** Ensayar la migración sobre una base en el estado publicado, y empaquetar las funciones como lo hace Netlify. Expected: `008_mayoristas.sql` aplicada, segunda corrida sin cambios, todas las funciones cargan.
- [ ] **Step 3:** Run `npm test`. Expected: todo pasa.
- [ ] **Step 4: Commit** de lo que haya cambiado: `Verify the wholesaler flow end to end`

## Fuera de este plan

Google, límite de crédito, pagos parciales, precio por producto, descarga de listas y actualización masiva. Publicar necesita el OK del dueño.
