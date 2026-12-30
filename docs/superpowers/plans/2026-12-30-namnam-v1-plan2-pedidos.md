# Nam Nam v1 — Plan 2: Armador de pedidos (checkout) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a customer browse the public catalog, build a cart with quantities and per-product option splits (sabores/colores/etc.), enter their delivery/pickup details, and submit a real order that lands in the database — ready for a future admin panel (Plan 3) to show and act on.

**Architecture:** Extend the existing Netlify Functions + Postgres (Neon) stack from Plan 1. A new migration adds the orders schema and the business-rule columns (shipping, payment discount, business hours, blocked dates) the order builder needs to read, seeded with sane defaults (no admin UI to edit them yet — that's Plan 4). A pure, dependency-free pricing/validation module backs both the frontend's live total and the backend's authoritative total, so the two can never disagree. The public catalog page (`public/index.html`, `public/catalogo.js`) grows a cart, an opciones-selection step, and a checkout form; a new `POST /api/pedidos` function persists the order.

**Tech Stack:** Same as Plan 1 — Node.js, `pg`, Netlify Functions, vanilla JS + jsdom for frontend tests, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-30-namnam-v1-design.md` — this plan implements design section 2 ("Armador de pedidos"), the orders-related parts of section 3 ("canal de origen", "Aviso de pedido nuevo" — only the data this needs, not the panel UI itself), and the config data (not the editing UI) from section 4.

## Global Constraints

- Opciones are selection-only and never change price (spec section 1).
- `max_opciones` and the pool-vs-per-unit splitting mode are per-product, not global (spec section 1, "Cantidad y opciones al pedir").
- Envío: single configurable flat cost + free-shipping threshold, evaluated on the product subtotal before the payment discount (spec section 2, "Envío" and "Descuento por método de pago").
- Descuento por pago: a single configurable percentage, always applied to the product subtotal (v1 has no other payment method), shown live and in the WhatsApp summary (spec section 2).
- A blocked date (`dias_bloqueados`) cannot be confirmed; the customer must pick another (spec section 2, "Días bloqueados").
- Order confirmation never depends on WhatsApp — the order is saved directly; the WhatsApp share button is an optional extra step for the customer (spec section 2, amended).
- No login/registration for the customer (anti-objetivo).
- Everything is scoped by `negocio_id` (spec section 5); this plan still targets the single seeded negocio from Plan 1.

## Review Focus

- A customer picks a blocked date, or a date/time the business is closed for — must be rejected with a clear reason, not silently accepted or left to crash the request.
- Pool-mode opciones: the running total must gate the confirm action until it exactly equals the cart quantity for that item — neither under- nor over-assigned, and distinct flavors used must not exceed `max_opciones`.
- Free-shipping threshold boundary (order exactly at the configured amount) — off-by-one risk between "free at X" meaning `>= X` vs `> X`.
- A repeat customer (same phone) must reuse their existing `cliente`/`direcciones` rows, never create duplicates silently.
- A product with `max_opciones = 0` (no opciones at all, e.g. Sorrentinos from Plan 1's seed) must add to cart with no opciones step at all, not a step stuck requiring zero selections.

## Data model (Task 1 produces; later tasks consume as-is)

```sql
-- clientes: one row per (negocio, teléfono) — looked up by phone to reuse name/direcciones
clientes (id, negocio_id, nombre, telefono, UNIQUE(negocio_id, telefono))

-- a customer can have more than one saved address
direcciones_cliente (id, cliente_id, etiqueta, direccion)

pedidos (
  id, negocio_id, cliente_id,
  canal_origen TEXT CHECK IN ('publico','administrador'),
  estado TEXT DEFAULT 'pendiente' CHECK IN ('pendiente','en_preparacion','listo','entregado','cancelado'),
  tipo_entrega TEXT CHECK IN ('retiro','envio'),
  direccion_id (nullable, required when tipo_entrega='envio'),
  fecha_entrega DATE,
  pagado BOOLEAN DEFAULT false,
  metodo_pago TEXT (nullable),
  subtotal NUMERIC, costo_envio NUMERIC, descuento_pago_pct NUMERIC, total NUMERIC,
  creado_en TIMESTAMPTZ DEFAULT now()
)

pedido_items (id, pedido_id, producto_id, cantidad INTEGER, precio_unitario NUMERIC)

-- see "Opciones splitting model" below for exactly how rows here are shaped
pedido_item_opciones (id, pedido_item_id, unidad_indice INTEGER NULL, opcion_id, cantidad INTEGER DEFAULT 1)

-- per-product splitting mode (default matches the spec's stated default)
ALTER TABLE productos ADD COLUMN reparto_opciones TEXT NOT NULL DEFAULT 'conjunto'
  CHECK (reparto_opciones IN ('conjunto', 'independiente'))

-- negocio-level order-builder config (owner-editable UI is Plan 4; seeded with defaults here)
ALTER TABLE negocios ADD COLUMN costo_envio NUMERIC NOT NULL DEFAULT 0
ALTER TABLE negocios ADD COLUMN envio_gratis_desde NUMERIC NULL
ALTER TABLE negocios ADD COLUMN descuento_pago_pct NUMERIC NOT NULL DEFAULT 0
ALTER TABLE negocios ADD COLUMN horario_corte TIME NULL  -- null = no cutoff enforced

horarios_atencion (id, negocio_id, dia_semana INTEGER CHECK BETWEEN 0 AND 6, hora_desde TIME, hora_hasta TIME)
dias_bloqueados (id, negocio_id, fecha DATE, UNIQUE(negocio_id, fecha))
```

### Opciones splitting model (confirmed with the business owner)

Pooling is always by **whole units of cart quantity**, never fractional:

- **`conjunto` (pool, default):** one group of rows per `pedido_item`, all with `unidad_indice = NULL`. Each row is `(opcion_id, cantidad)`; `SUM(cantidad)` across the item's rows must equal `pedido_items.cantidad`, and `COUNT(DISTINCT opcion_id)` must be `<= producto.max_opciones`. Example: 4 tortas, hasta 2 sabores, pool → rows `(chocolate, 3), (vainilla, 1)` (sums to 4, 2 distinct options). This is also how a single-unit item like "2kg de ñoquis" (cart quantity reflecting the product's own listed unit, e.g. kilos) naturally produces the spec's "2 partes de 1kg" example when quantity is 2.
- **`independiente`:** exactly `pedido_items.cantidad` rows, one per `unidad_indice` from `1` to `cantidad`, each `cantidad = 1` — one flavor choice per physical unit, chosen independently of the others (repeats across units are fine).
- A product with `max_opciones = 0` has no `pedido_item_opciones` rows at all.

## Task 1: Orders schema + seed defaults

**Files:**
- Create: `db/migrations/002_pedidos.sql`
- Modify: `db/seed.js` (seed `horarios_atencion`, set `reparto_opciones = 'independiente'` on the seeded Torta product, leave negocio shipping/discount columns at their defaults)
- Test: `db/seed.test.js` (extend), `db/migrate.test.js` (no new tests needed — existing idempotency/lock tests already cover any migration file)

**Interfaces:**
- Consumes: `getPool()` from `db/client.js` (Task 1 of Plan 1); `runMigrations()` from `db/migrate.js`.
- Produces: the schema in "Data model" above, queryable by later tasks. `productos.reparto_opciones` and `productos.max_opciones` (already in Plan 1's schema) are read together by Task 2/4. `negocios.costo_envio`, `envio_gratis_desde`, `descuento_pago_pct`, `horario_corte`, plus `horarios_atencion` and `dias_bloqueados` rows, are read by Task 2's validation functions and exposed to the frontend via `/api/catalogo` (Task 3 extends that response).

- [ ] **Step 1: Write the failing test** — extend `db/seed.test.js` with a test asserting that after `seed()`, the seeded Torta product has `reparto_opciones = 'independiente'` and every other seeded product has `'conjunto'`, and that `horarios_atencion` has at least one row for the seeded negocio.

```js
test('seed sets Torta to independiente splitting and leaves others conjunto, with business hours seeded', async () => {
  // query productos by nombre, assert reparto_opciones; query horarios_atencion by negocio_id
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `env DATABASE_URL=... node --test db/seed.test.js`
Expected: FAIL — column `reparto_opciones` does not exist / table `horarios_atencion` does not exist.

- [ ] **Step 3: Write `db/migrations/002_pedidos.sql`** with exactly the schema in "Data model" above (table and column names, types, and constraints as written there — the implementer writes the literal `CREATE TABLE`/`ALTER TABLE` statements from that spec).

- [ ] **Step 4: Update `db/seed.js`** to additionally: set `reparto_opciones = 'independiente'` on the Torta row it already inserts; insert `horarios_atencion` rows for the seeded negocio covering every day of the week with a reasonable default range (e.g. `09:00`–`20:00`) — exact hours are not a design decision, pick something sane and document the choice in the ledger if asked.

- [ ] **Step 5: Run test to verify it passes**

Run: `env DATABASE_URL=... node --test db/seed.test.js`
Expected: PASS

- [ ] **Step 6: Run the whole suite** (completion contract — this touches shared schema/seed code)

Run: `env DATABASE_URL=... npm test`
Expected: all pass, including Plan 1's existing tests.

- [ ] **Step 7: Commit**

```bash
git add db/migrations/002_pedidos.sql db/seed.js db/seed.test.js
git commit -m "Add orders schema and seed order-builder defaults"
```

## Task 2: Pricing and validation module

**Files:**
- Create: `lib/pedido-reglas.js`
- Test: `lib/pedido-reglas.test.js`

**Interfaces:**
- Consumes: nothing from earlier tasks (pure functions over plain data the caller already has).
- Produces, for Task 3 (API) and Task 5 (frontend) to both import and get identical answers:
  - `calcularTotal({ items, costoEnvio, envioGratisDesde, descuentoPagoPct, tipoEntrega }) -> { subtotal, costoEnvio, descuentoPago, total }`
    - `items` is `[{ precioUnitario: number, cantidad: number }]`.
    - `subtotal = sum(precioUnitario * cantidad)`.
    - `costoEnvio` in the result is `0` when `tipoEntrega !== 'envio'`, or when `envioGratisDesde` is not null and `subtotal >= envioGratisDesde` (free shipping is inclusive of the threshold), else the input `costoEnvio`.
    - `descuentoPago = round(subtotal * descuentoPagoPct / 100)`, applied to `subtotal` only, never to `costoEnvio`.
    - `total = subtotal - descuentoPago + costoEnvio`.
  - `estadoReparto({ cantidad, maxOpciones, repartoOpciones, seleccion })` — `seleccion` is, for `conjunto`, a map `{ [opcionId]: cantidad }`; for `independiente`, an array of length `cantidad` holding a chosen `opcionId` or `null` per unit. Returns `{ completo: boolean, asignado: number, faltan: number, distintosUsados: number }` where `completo` is true only when every unit is assigned (`asignado === cantidad`) and, for `conjunto`, `distintosUsados <= maxOpciones`.
  - `validarFecha({ fecha, horariosAtencion, diasBloqueados, horarioCorte, ahora })` — returns `{ valida: boolean, motivo: string | null }`. Invalid when: `fecha` is in `diasBloqueados`; `fecha`'s day-of-week has no matching `horariosAtencion` row; or `horarioCorte` is set and `fecha` is "today" relative to `ahora` but `ahora`'s time of day is already past `horarioCorte` (spec's cutoff example: "pedidos para mañana, hasta las 20hs de hoy" — the implementer works out the exact same-day-vs-next-day arithmetic from this description and the test cases below).

- [ ] **Step 1: Write the failing tests** — one `test()` per bullet below, in `lib/pedido-reglas.test.js`:

```js
test('calcularTotal: free shipping applies exactly at the threshold, not only above it', () => {
  const r = calcularTotal({ items: [{ precioUnitario: 10000, cantidad: 1 }], costoEnvio: 500, envioGratisDesde: 10000, descuentoPagoPct: 0, tipoEntrega: 'envio' });
  assert.equal(r.costoEnvio, 0);
  assert.equal(r.total, 10000);
});

test('calcularTotal: discount applies to subtotal only, shipping added after', () => {
  const r = calcularTotal({ items: [{ precioUnitario: 10000, cantidad: 1 }], costoEnvio: 500, envioGratisDesde: null, descuentoPagoPct: 10, tipoEntrega: 'envio' });
  assert.equal(r.descuentoPago, 1000);
  assert.equal(r.total, 10000 - 1000 + 500);
});

test('calcularTotal: retiro never charges shipping even with a configured cost', () => {
  const r = calcularTotal({ items: [{ precioUnitario: 5000, cantidad: 1 }], costoEnvio: 500, envioGratisDesde: null, descuentoPagoPct: 0, tipoEntrega: 'retiro' });
  assert.equal(r.costoEnvio, 0);
});

test('estadoReparto (conjunto): incomplete until assigned equals cantidad, exactly matching the 4-tortas example', () => {
  let s = estadoReparto({ cantidad: 4, maxOpciones: 2, repartoOpciones: 'conjunto', seleccion: { chocolate: 3 } });
  assert.equal(s.completo, false);
  assert.equal(s.faltan, 1);
  s = estadoReparto({ cantidad: 4, maxOpciones: 2, repartoOpciones: 'conjunto', seleccion: { chocolate: 3, vainilla: 1 } });
  assert.equal(s.completo, true);
});

test('estadoReparto (conjunto): rejects more distinct flavors than maxOpciones even if the count matches', () => {
  const s = estadoReparto({ cantidad: 2, maxOpciones: 1, repartoOpciones: 'conjunto', seleccion: { chocolate: 1, vainilla: 1 } });
  assert.equal(s.completo, false);
});

test('estadoReparto (independiente): complete only when every unit has a selection', () => {
  let s = estadoReparto({ cantidad: 3, maxOpciones: 2, repartoOpciones: 'independiente', seleccion: ['chocolate', null, 'vainilla'] });
  assert.equal(s.completo, false);
  s = estadoReparto({ cantidad: 3, maxOpciones: 2, repartoOpciones: 'independiente', seleccion: ['chocolate', 'chocolate', 'vainilla'] });
  assert.equal(s.completo, true);
});

test('validarFecha: a blocked date is rejected with a reason', () => {
  const r = validarFecha({ fecha: '2026-12-31', horariosAtencion: everyDayAllHours, diasBloqueados: ['2026-12-31'], horarioCorte: null, ahora: new Date('2026-12-30T10:00:00') });
  assert.equal(r.valida, false);
  assert.ok(r.motivo);
});

test('validarFecha: a day with no horariosAtencion row is rejected', () => {
  // horariosAtencion missing Sunday (dia_semana 0); fecha falls on a Sunday
});

test('validarFecha: same-day order after the configured cutoff is rejected', () => {
  const r = validarFecha({ fecha: '2026-12-30', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-30T21:00:00') });
  assert.equal(r.valida, false);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test lib/pedido-reglas.test.js`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement `lib/pedido-reglas.js`** exporting `calcularTotal`, `estadoReparto`, `validarFecha` per the signatures above.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test lib/pedido-reglas.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add lib/pedido-reglas.js lib/pedido-reglas.test.js
git commit -m "Add pricing and order-validation rules shared by API and frontend"
```

## Task 3: `POST /api/pedidos` + cliente lookup + extend `/api/catalogo`

**Files:**
- Create: `netlify/functions/pedidos.js`
- Create: `netlify/functions/cliente.js`
- Modify: `netlify/functions/catalogo.js` (extend response)
- Test: `tests/pedidos.test.js`, `tests/cliente.test.js`, extend `tests/catalogo.test.js`

**Interfaces:**
- Consumes: `getPool()` (Plan 1), `calcularTotal`/`estadoReparto`/`validarFecha` (Task 2), the schema from Task 1.
- Produces:
  - `/api/catalogo` response gains, alongside the existing `negocio`/`categorias`: `negocio.costoEnvio`, `negocio.envioGratisDesde`, `negocio.descuentoPagoPct`, `negocio.horarioCorte`, `negocio.horariosAtencion` (array), `negocio.diasBloqueados` (array of date strings), and each product in `categorias[].productos[]` gains `maxOpciones` and `repartoOpciones` (both already columns from Plan 1/Task 1 — just not previously serialized).
  - `GET /api/cliente?negocio_id=&telefono=` → `200 { nombre, direcciones: [{ id, etiqueta, direccion }] }` if found, `404 {}` if no cliente matches.
  - `POST /api/pedidos` body: `{ negocioId, clienteNombre, clienteTelefono, tipoEntrega, direccion: { id? , etiqueta?, direccion? } | null, fechaEntrega, items: [{ productoId, cantidad, opciones }] }` where `opciones` matches `estadoReparto`'s `seleccion` shape for that product's `repartoOpciones`.
    - Re-validates server-side using Task 2's functions (never trusts the client's total): looks up each producto's live price/`maxOpciones`/`repartoOpciones`, looks up negocio config, recomputes `calcularTotal` and checks every item's `estadoReparto().completo`, and `validarFecha`.
    - On any validation failure: `400 { error }` naming the problem (bad date, incomplete opciones, etc.) — never a raw DB error.
    - On success: upserts `clientes` by `(negocio_id, telefono)` (update nombre if changed, never duplicate), inserts `direcciones_cliente` row if a new address was given, inserts `pedidos` (`canal_origen = 'publico'`, `estado = 'pendiente'`) + `pedido_items` + `pedido_item_opciones`, returns `201 { pedidoId, total }`.

- [ ] **Step 1: Write the failing tests** (one per Review Focus item plus the happy path), e.g.:

```js
test('POST /api/pedidos creates an order with pooled opciones summing correctly', async () => { /* ... */ });
test('POST /api/pedidos rejects a blocked fecha_entrega with 400', async () => { /* ... */ });
test('POST /api/pedidos rejects incomplete opciones with 400, not a crash', async () => { /* ... */ });
test('POST /api/pedidos reuses an existing cliente by telefono instead of duplicating it', async () => { /* ... */ });
test('a product with max_opciones 0 requires no opciones and still creates the order', async () => { /* ... */ });
test('GET /api/cliente returns the saved direcciones for a known telefono, 404 for unknown', async () => { /* ... */ });
test('/api/catalogo now includes negocio shipping/discount/horarios config and per-product repartoOpciones', async () => { /* ... */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `env DATABASE_URL=... node --test tests/pedidos.test.js tests/cliente.test.js tests/catalogo.test.js`
Expected: FAIL — functions/fields don't exist yet.

- [ ] **Step 3: Implement** `netlify/functions/pedidos.js`, `netlify/functions/cliente.js`, and the `/api/catalogo` response extension, per the Interfaces above. Add the two new redirects to `netlify.toml` (`/api/pedidos` and `/api/cliente` → their functions — check whether the existing `/api/*` catch-all redirect from Plan 1 already covers this before adding anything new).

- [ ] **Step 4: Run tests to verify they pass**

Run: `env DATABASE_URL=... node --test tests/pedidos.test.js tests/cliente.test.js tests/catalogo.test.js`
Expected: PASS

- [ ] **Step 5: Run the whole suite**

Run: `env DATABASE_URL=... npm test`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add netlify/functions/pedidos.js netlify/functions/cliente.js netlify/functions/catalogo.js tests/ netlify.toml
git commit -m "Add order creation and cliente lookup endpoints"
```

## Task 4: Opciones selection UI

**Files:**
- Create: `public/opciones.js`
- Test: `public/opciones.test.js`

**Interfaces:**
- Consumes: `estadoReparto` from `lib/pedido-reglas.js` (Task 2) — this module must be reachable from a browser-loaded script, so **copy or import it the same way `public/catalogo.js` already shares code with the rest of the repo** (check how Plan 1 wired `public/catalogo.js` into `index.html` as a module and follow the same pattern; do not duplicate the pricing logic by hand).
- Produces: `export function renderOpciones(rootEl, { producto, cantidad, onConfirm })` — renders a +/- counter per option (per spec: counters, not dropdowns) showing current count vs. needed, disables/hides the confirm control until `estadoReparto(...).completo`, and calls `onConfirm(seleccion)` with the final selection shape when confirmed. For `repartoOpciones: 'independiente'`, renders one counter group per unit (`cantidad` groups) instead of one shared group.
- A product with `maxOpciones === 0` is out of this module's scope — Task 5 skips straight to adding it to the cart with no opciones step.

- [ ] **Step 1: Write the failing tests** in `public/opciones.test.js` (jsdom, same style as `public/catalogo.test.js`):

```js
test('conjunto: confirm is disabled until the counters sum to cantidad', () => { /* dispatch clicks on + buttons, assert confirm disabled then enabled at 4 */ });
test('conjunto: confirm stays disabled if distinct options used exceeds maxOpciones', () => { /* ... */ });
test('independiente: renders one counter group per unit and requires all filled', () => { /* ... */ });
test('onConfirm receives the exact seleccion shape estadoReparto expects', () => { /* ... */ });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test public/opciones.test.js`
Expected: FAIL — module does not exist.

- [ ] **Step 3: Implement `public/opciones.js`.**

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test public/opciones.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add public/opciones.js public/opciones.test.js
git commit -m "Add the opciones counter UI with completion gating"
```

## Task 5: Cart, checkout form, and confirmation

**Files:**
- Create: `public/carrito.js`
- Modify: `public/catalogo.js` (wire the "Agregar" button to the new quantity/opciones flow), `public/index.html` (cart bar, checkout form markup/CSS, confirmation screen)
- Test: `public/carrito.test.js`, extend `public/catalogo.test.js`

**Interfaces:**
- Consumes: `renderOpciones` (Task 4), `calcularTotal`/`validarFecha` (Task 2), `POST /api/pedidos` + `GET /api/cliente` (Task 3), the extended `/api/catalogo` response (Task 3) for negocio config.
- Produces: `export function renderCarrito(rootEl, { items, config, onCheckout })` — a fixed bottom bar showing item count and live total (spec: "una barra fija abajo con el total y el botón de confirmar"), expanding to a checkout form (nombre, telefono, fecha — date-picker constrained to valid dates via `validarFecha` against the config, tipo_entrega with dirección when `envio`), and a confirmation view with the optional WhatsApp share link (`https://wa.me/<numero>?text=<resumen codificado>`) after a successful `POST /api/pedidos`.
- `catalogo.js`'s "Agregar" button: for `maxOpciones === 0`, adds 1 unit directly to the cart; otherwise opens a quantity stepper first (spec: "poder ser con más o menos"), then `renderOpciones` for that quantity, adding to cart only once `onConfirm` fires.

- [ ] **Step 1: Write the failing tests** covering: the cart bar total matches `calcularTotal`; choosing a blocked date in the checkout form shows `validarFecha`'s `motivo` and blocks submit; a successful submit shows the confirmation screen with a WhatsApp link that is present but not auto-opened (spec: optional); a repeat phone number pre-fills nombre and lists saved direcciones from `GET /api/cliente`; a network/validation failure from `POST /api/pedidos` shows the error instead of a blank screen (same `renderError` pattern as Plan 1's catalog fetch).

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test public/carrito.test.js public/catalogo.test.js`
Expected: FAIL.

- [ ] **Step 3: Implement** `public/carrito.js` and wire it into `public/index.html`/`public/catalogo.js`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test public/carrito.test.js public/catalogo.test.js`
Expected: PASS

- [ ] **Step 5: Run the whole suite**

Run: `env DATABASE_URL=... npm test`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add public/carrito.js public/catalogo.js public/index.html public/carrito.test.js public/catalogo.test.js
git commit -m "Add cart, checkout form, and order confirmation to the public catalog"
```

## Explicitly out of scope for this plan

- The admin panel itself (order list/calendar, marking status, production summary, onboarding guide, and the live sound notification — Task 1 of this plan only stores what Plan 3 needs: `estado`, `creado_en`, `canal_origen`).
- Internal order entry by the administrator, including pasting a WhatsApp message to auto-draft an order, and the "repetir pedido" button — both reuse this plan's order-builder screen but need an admin UI shell that doesn't exist until Plan 3.
- Any screen for the owner to edit shipping cost, free-shipping threshold, payment discount, business hours, or blocked dates — Plan 4. This plan only seeds sane defaults and enforces them.
- Visual design/styling beyond what's needed for the new screens to be usable — `DESIGN.md` still applies once written.

## Self-review notes

- Spec coverage: section 2 in full except the two internal-entry bullets (explicitly deferred above, with the reason). Section 3's two orders-related bullets ("canal de origen", "Aviso de pedido nuevo") are covered to the extent of storing the data Plan 3 needs; the panel UI itself is not this plan's job. Section 4's config values are consumed, not edited, here.
- Proportion: this plan is long because the spec section it implements is the longest and most detail-dense in the design doc (checkout is the core of the product); every code block above is either a schema (data, not logic) or a signature + test cases, with algorithm bodies left to the implementer except where the exact arithmetic was ambiguous enough to need pinning (shipping threshold, opciones pooling).
