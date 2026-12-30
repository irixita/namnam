# Nam Nam v1 — Plan 1: Fundaciones (datos + catálogo público) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the real Postgres data model and a working, deployed public
catalog page (read-only: no cart yet) that replaces the static mockup with
live data from the database.

**Architecture:** Netlify Functions (plain Node, ESM, no build step) read
from a Neon Postgres database over `pg`. A single `GET /api/catalogo`
function returns one business's full catalog (categories, products,
options) as JSON. A static page under `public/` fetches that JSON and
renders it client-side with plain JS — no framework, matching the
mockup's existing HTML/CSS style so the markup can evolve from it directly.

**Tech Stack:** Node.js (ESM), Netlify Functions, `pg` (node-postgres),
Neon Postgres. Plain JavaScript, no TypeScript, no frontend framework —
smallest stack that does the job (see design doc's "Enfoque técnico").

**Spec:** `docs/superpowers/specs/2026-12-30-namnam-v1-design.md`

This is the first of several plans for this project (see Scope below).
Later plans (not yet written) will cover: the order-builder/checkout flow
(cart, opciones selection, envío, payment discount, WhatsApp summary),
the admin panel (orders list/calendar, status changes, production
summary), and business configuration screens (hours, blocked dates,
discount %, shipping rule, categories/products CRUD). Each plan produces
working, deployable software on its own.

## Global Constraints

- Every row belongs to a business: `negocio_id` on every table from day
  one, even though only one business is seeded in v1 (design doc §5).
- Opciones never change the price of a product (design doc §1).
- Promotional pricing is a single percentage field; the app computes
  "antes"/"ahora", nobody enters two prices by hand (design doc §1).
- Availability ("sin stock") is one boolean flag, not inventory/quantity
  tracking (design doc §1).
- $0 fixed cost while volume is low — no paid add-ons (design doc,
  Restricciones).
- Code lives in the existing private GitHub repo `irixita/namnam`
  (design doc, Restricciones).
- Netlify Functions + Neon Postgres, decoupled from Netlify (design doc,
  Enfoque técnico).

## Review Focus

- A product with `descuento_pct` unset (no promotion): `precio_con_descuento`
  must equal `precio`, and the API must not fabricate a discount — covered
  in Task 3.
- A product with `max_opciones` of 0: the catalog response's `opciones`
  array for it must be empty, never null or an error — covered in Task 3.
- A business with zero categories or zero products: the endpoint must
  return a valid, empty structure (`{negocio, categorias: []}`), not a
  500 — covered in Task 3.
- A product with `disponible: false`: the rendered page must omit the
  "Agregar" control entirely for it (not just disable it), matching the
  mockup's "sin stock" card — covered in Task 4.
- Category and product ordering must follow each row's `orden` column, so
  "Promos" reliably renders first per the UX principle in the design doc
  — covered in Task 3.

---

## Task 1: Database connection and migration runner

**Files:**
- Create: `package.json` (type: module; dependency: `pg`)
- Create: `netlify.toml` (functions directory, publish directory)
- Create: `db/client.js`
- Create: `db/migrate.js`
- Create: `db/migrations/001_catalogo.sql`
- Test: `db/migrate.test.js`

**Interfaces:**
- Produces: `db/client.js` exports `getPool(): pg.Pool` (reads
  `process.env.DATABASE_URL`). `db/migrate.js` exports
  `async function runMigrations(pool: pg.Pool): Promise<string[]>` —
  returns the filenames of migrations it applied this run, in order.

- [ ] **Step 1: Write the failing test**

```js
// db/migrate.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from './client.js';
import { runMigrations } from './migrate.js';

test('runMigrations is idempotent', async () => {
  const pool = getPool();
  try {
    const first = await runMigrations(pool);
    assert.ok(first.includes('001_catalogo.sql'));
    const second = await runMigrations(pool);
    assert.deepEqual(second, []);
  } finally {
    await pool.end();
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test db/migrate.test.js`
Expected: FAIL — `db/client.js` and `db/migrate.js` don't exist yet.

- [ ] **Step 3: Implement `getPool()` in `db/client.js`**

A thin wrapper: `new pg.Pool({ connectionString: process.env.DATABASE_URL })`,
exported as `getPool`. Nothing else — no retry logic, no pooling
configuration beyond the default (YAGNI at this stage).

- [ ] **Step 4: Write `db/migrations/001_catalogo.sql`**

DDL for the catalog tables, every row scoped by `negocio_id` where it
isn't the `negocios` row itself:

```sql
CREATE TABLE negocios (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  logo_url TEXT,
  horario_atencion TEXT,
  horario_envio TEXT,
  horario_corte TEXT,
  descuento_pago_pct NUMERIC,
  envio_costo NUMERIC,
  envio_gratis_desde NUMERIC,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE categorias (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  nombre TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE productos (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  nombre TEXT NOT NULL,
  foto_url TEXT,
  precio NUMERIC NOT NULL,
  descuento_pct NUMERIC,
  max_opciones INTEGER NOT NULL DEFAULT 0,
  cantidad_fija NUMERIC,
  unidad TEXT,
  disponible BOOLEAN NOT NULL DEFAULT true,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE opciones (
  id SERIAL PRIMARY KEY,
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  nombre TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE dias_bloqueados (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  fecha DATE NOT NULL
);
```

- [ ] **Step 5: Implement `runMigrations(pool)` in `db/migrate.js`**

Creates `schema_migrations(filename TEXT PRIMARY KEY, applied_at
TIMESTAMPTZ NOT NULL DEFAULT now())` if missing, reads `db/migrations/`
sorted by filename, skips any filename already recorded, and for each
new one runs its SQL plus the insert into `schema_migrations` inside a
single transaction. Returns the list of filenames it applied.

- [ ] **Step 6: Run test to verify it passes**

Run: `node --test db/migrate.test.js`
Expected: PASS. (Requires `DATABASE_URL` to point at a real — ideally a
disposable/test — Neon database; this is a one-time manual setup
prerequisite, not a code task.)

- [ ] **Step 7: Commit**

```bash
git add package.json netlify.toml db/client.js db/migrate.js db/migrations/001_catalogo.sql db/migrate.test.js
git commit -m "add db connection and migration runner"
```

---

## Task 2: Seed script for Nam Nam's sample catalog

**Files:**
- Create: `db/seed.js`
- Test: `db/seed.test.js`

**Interfaces:**
- Consumes: `getPool()` from `db/client.js`.
- Produces: `async function seed(pool: pg.Pool): Promise<{ negocioId: number }>`
  — idempotent: upserts the "Nam Nam" business by name instead of
  inserting a duplicate on repeat runs.

- [ ] **Step 1: Write the failing test**

```js
// db/seed.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from './client.js';
import { runMigrations } from './migrate.js';
import { seed } from './seed.js';

test('seed is idempotent and creates the expected catalog shape', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const first = await seed(pool);
    const second = await seed(pool);
    assert.equal(first.negocioId, second.negocioId);

    const { rows } = await pool.query(
      'SELECT count(*) FROM negocios WHERE nombre = $1',
      ['Nam Nam']
    );
    assert.equal(rows[0].count, '1');

    const productos = await pool.query(
      'SELECT count(*) FROM productos WHERE negocio_id = $1',
      [first.negocioId]
    );
    assert.ok(Number(productos.rows[0].count) >= 4);
  } finally {
    await pool.end();
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test db/seed.test.js`
Expected: FAIL — `db/seed.js` doesn't exist.

- [ ] **Step 3: Implement `seed(pool)` in `db/seed.js`**

Upsert the business "Nam Nam" (select-or-insert by `nombre`), then its
categories ("Promos" `orden=0`, "Pastas" `orden=1`, "Pizzas" `orden=2`,
"Empanadas" `orden=3`) and products, matching the mockup's sample data:
"2 pizzas muzzarella" (Promos, precio 15000, descuento_pct 20),
"Sorrentinos jamón y queso" (Pastas, precio 6500), "Torta (hasta 2
sabores)" (Pastas or its own category, precio 9800, max_opciones 2, with
opciones Chocolate/Vainilla/Dulce de leche/Frutilla), "Docena de
empanadas" (Empanadas, precio 8200, disponible false). Re-running must
not duplicate rows — select existing categories/products by
`(negocio_id, nombre)` before inserting.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test db/seed.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add db/seed.js db/seed.test.js
git commit -m "add catalog seed script"
```

---

## Task 3: `GET /api/catalogo` Netlify Function

**Files:**
- Create: `netlify/functions/catalogo.js`
- Test: `netlify/functions/catalogo.test.js`

**Interfaces:**
- Consumes: `getPool()` from `db/client.js`.
- Produces: the Netlify Functions handler `export async function handler(event)`
  returning `{ statusCode, headers, body }` where `body` is JSON of shape:

```json
{
  "negocio": { "nombre": "...", "logo_url": "...", "horario_atencion": "..." },
  "categorias": [
    { "id": 1, "nombre": "Promos", "productos": [
      { "id": 1, "nombre": "...", "foto_url": "...", "precio": 15000,
        "precio_con_descuento": 12000, "disponible": true,
        "opciones": [{ "id": 1, "nombre": "Chocolate" }] }
    ] }
  ]
}
```

- [ ] **Step 1: Write the failing test**

```js
// netlify/functions/catalogo.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../../db/client.js';
import { runMigrations } from '../../db/migrate.js';
import { seed } from '../../db/seed.js';
import { handler } from './catalogo.js';

test('returns categories in order with computed discount price', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { negocioId } = await seed(pool);
    const res = await handler({ queryStringParameters: { negocio_id: String(negocioId) } });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.categorias[0].nombre, 'Promos');
    const promo = body.categorias[0].productos.find((p) => p.nombre.includes('pizzas'));
    assert.equal(promo.precio, 15000);
    assert.equal(promo.precio_con_descuento, 12000);
  } finally {
    await pool.end();
  }
});

test('a product with no descuento_pct has precio_con_descuento equal to precio', async () => {
  const pool = getPool();
  try {
    const { negocioId } = await seed(pool);
    const res = await handler({ queryStringParameters: { negocio_id: String(negocioId) } });
    const body = JSON.parse(res.body);
    const sorrentinos = body.categorias.flatMap((c) => c.productos).find((p) => p.nombre.includes('Sorrentinos'));
    assert.equal(sorrentinos.precio_con_descuento, sorrentinos.precio);
  } finally {
    await pool.end();
  }
});

test('a business with no products returns an empty, valid structure', async () => {
  const pool = getPool();
  try {
    const { rows } = await pool.query(
      "INSERT INTO negocios (nombre) VALUES ('Vacío') RETURNING id"
    );
    const res = await handler({ queryStringParameters: { negocio_id: String(rows[0].id) } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body).categorias, []);
  } finally {
    await pool.end();
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test netlify/functions/catalogo.test.js`
Expected: FAIL — `netlify/functions/catalogo.js` doesn't exist.

- [ ] **Step 3: Implement `handler(event)` in `netlify/functions/catalogo.js`**

Read `negocio_id` from `event.queryStringParameters`, query `negocios` by
id (404-style empty body with `statusCode: 404` if not found), then
`categorias` for that business ordered by `orden`, then for each
category its `productos` ordered by `orden`, then for each product its
`opciones` ordered by `orden` (empty array when `max_opciones` is 0 or
there are none). Compute `precio_con_descuento` as `precio` when
`descuento_pct` is null, else `precio * (1 - descuento_pct / 100)`,
rounded to the nearest integer peso.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test netlify/functions/catalogo.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add netlify/functions/catalogo.js netlify/functions/catalogo.test.js
git commit -m "add GET /api/catalogo function"
```

---

## Task 4: Public catalog page wired to real data

**Files:**
- Create: `public/index.html` (adapted from the mockup's `Main.dc.html`)
- Create: `public/catalogo.js`
- Test: `public/catalogo.test.js` (uses `jsdom`; add as a dev dependency)

**Interfaces:**
- Consumes: the JSON shape produced by Task 3's `/api/catalogo`.
- Produces: `export function renderCatalogo(data, rootEl)` — pure
  rendering function taking the parsed catalog JSON and a container
  element, so it's testable without a live fetch or server.

- [ ] **Step 1: Write the failing test**

```js
// public/catalogo.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderCatalogo } from './catalogo.js';

const sample = {
  negocio: { nombre: 'Nam Nam', logo_url: null, horario_atencion: '9 a 20hs' },
  categorias: [{ id: 1, nombre: 'Promos', productos: [
    { id: 1, nombre: 'Docena de empanadas', precio: 8200, precio_con_descuento: 8200, disponible: false, opciones: [] },
    { id: 2, nombre: '2 pizzas muzzarella', precio: 15000, precio_con_descuento: 12000, disponible: true, opciones: [] },
  ] }],
};

test('an unavailable product renders with no Agregar control', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const empanadas = [...cards].find((c) => c.textContent.includes('Docena de empanadas'));
  assert.equal(empanadas.querySelector('[data-add]'), null);
});

test('a discounted product shows both the original and discounted price', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const pizzas = [...cards].find((c) => c.textContent.includes('2 pizzas muzzarella'));
  assert.ok(pizzas.textContent.includes('15.000'));
  assert.ok(pizzas.textContent.includes('12.000'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test public/catalogo.test.js`
Expected: FAIL — `public/catalogo.js` doesn't exist.

- [ ] **Step 3: Implement `renderCatalogo(data, rootEl)` in `public/catalogo.js`**

Reuse the mockup's visual rules (`Main.dc.html` in the artifact): a
category tab row, a two-column product grid, each product card marked
`data-product`. A product with `disponible: false` renders greyed out
(the mockup's existing style) and gets no `data-add` button element at
all — not a disabled one. A product whose `precio_con_descuento` differs
from `precio` renders both: the original price struck through and the
discounted price next to it. Also wire `public/index.html` to call
`fetch('/api/catalogo?negocio_id=1')`, parse the JSON, and call
`renderCatalogo` on load.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test public/catalogo.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/index.html public/catalogo.js public/catalogo.test.js package.json
git commit -m "render public catalog page from live data"
```

---

## Self-Review Notes

- **Spec coverage (this plan's slice):** catalog data model, categories,
  options, promotional percentage pricing, simple availability toggle,
  and multi-business scoping are each covered by a task. Cart, checkout,
  admin panel, business-hours config, and WhatsApp integrations are out
  of this plan's scope by design (see "Spec" section above) and will get
  their own plans.
- **Review Focus:** all five items above are each pinned to a specific
  test in Task 3 or Task 4.
- **Open call for the next plan:** Task 2's hard-coded sample data exists
  only to prove the pipeline works end-to-end; the next plan should not
  assume these exact products remain once the owner starts editing the
  catalog for real.
