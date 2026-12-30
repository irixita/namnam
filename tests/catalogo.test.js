import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seed } from '../db/seed.js';
import { handler } from '../netlify/functions/catalogo.js';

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

test('a product with max_opciones of 0 returns an empty opciones array even if rows exist', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { negocioId } = await seed(pool);
    const res = await handler({ queryStringParameters: { negocio_id: String(negocioId) } });
    const body = JSON.parse(res.body);
    const sorrentinos = body.categorias
      .flatMap((c) => c.productos)
      .find((p) => p.nombre.includes('Sorrentinos'));
    // Sorrentinos has max_opciones 0 in the seed data and no opciones rows.
    // Add one directly to prove the handler filters by max_opciones, not
    // just by whether rows happen to exist.
    await pool.query('INSERT INTO opciones (producto_id, nombre, orden) VALUES ($1, $2, 0)', [
      sorrentinos.id,
      'Debería ignorarse',
    ]);
    const res2 = await handler({ queryStringParameters: { negocio_id: String(negocioId) } });
    const body2 = JSON.parse(res2.body);
    const sorrentinos2 = body2.categorias
      .flatMap((c) => c.productos)
      .find((p) => p.nombre.includes('Sorrentinos'));
    assert.deepEqual(sorrentinos2.opciones, []);
  } finally {
    await pool.end();
  }
});

test('categories and products are returned in orden order regardless of insertion order', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { rows: negRows } = await pool.query(
      "INSERT INTO negocios (nombre) VALUES ('Orden Test') RETURNING id"
    );
    const negocioId = negRows[0].id;

    // Insert out of orden order: category 'Segunda' (orden 1) before
    // 'Primera' (orden 0), same for products within a category.
    const { rows: catRows } = await pool.query(
      `INSERT INTO categorias (negocio_id, nombre, orden) VALUES
        ($1, 'Segunda', 1), ($1, 'Primera', 0) RETURNING id, nombre`,
      [negocioId]
    );
    const primeraId = catRows.find((c) => c.nombre === 'Primera').id;
    await pool.query(
      `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, orden) VALUES
        ($1, $2, 'Producto B', 100, 1), ($1, $2, 'Producto A', 100, 0)`,
      [negocioId, primeraId]
    );
    await pool.query("INSERT INTO productos (negocio_id, categoria_id, nombre, precio) VALUES ($1, $2, 'Otro', 100)", [
      negocioId,
      catRows.find((c) => c.nombre === 'Segunda').id,
    ]);

    const res = await handler({ queryStringParameters: { negocio_id: String(negocioId) } });
    const body = JSON.parse(res.body);
    assert.deepEqual(body.categorias.map((c) => c.nombre), ['Primera', 'Segunda']);
    assert.deepEqual(
      body.categorias.find((c) => c.nombre === 'Primera').productos.map((p) => p.nombre),
      ['Producto A', 'Producto B']
    );
  } finally {
    await pool.end();
  }
});

test('an invalid negocio_id returns 400 instead of crashing', async () => {
  const res = await handler({ queryStringParameters: { negocio_id: 'abc' } });
  assert.equal(res.statusCode, 400);
});

test('a negocio_id outside the valid integer range returns 500 JSON instead of throwing', async () => {
  const res = await handler({ queryStringParameters: { negocio_id: '99999999999' } });
  assert.equal(res.statusCode, 500);
  assert.doesNotThrow(() => JSON.parse(res.body));
});

test('/api/catalogo now includes negocio shipping/discount/horarios config and per-product repartoOpciones', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { negocioId } = await seed(pool);
    await pool.query(
      'UPDATE negocios SET envio_costo = 500, envio_gratis_desde = 10000, descuento_pago_pct = 10, horario_corte = $1 WHERE id = $2',
      ['20:00', negocioId]
    );

    const res = await handler({ queryStringParameters: { negocio_id: String(negocioId) } });
    const body = JSON.parse(res.body);

    assert.equal(body.negocio.envio_costo, 500);
    assert.equal(body.negocio.envio_gratis_desde, 10000);
    assert.equal(body.negocio.descuento_pago_pct, 10);
    assert.equal(body.negocio.horario_corte, '20:00');
    assert.ok(Array.isArray(body.negocio.horarios_atencion));
    assert.ok(body.negocio.horarios_atencion.length >= 7);
    assert.ok(Array.isArray(body.negocio.dias_bloqueados));
    assert.equal(body.negocio.franja_minutos, 120);
    assert.equal(body.negocio.tiempo_retiro, 'franja');
    assert.equal(body.negocio.tiempo_envio, 'franja');
    assert.equal(body.negocio.anticipacion_minutos, 0);

    const torta = body.categorias.flatMap((c) => c.productos).find((p) => p.nombre.startsWith('Torta'));
    assert.equal(torta.max_opciones, 2);
    assert.equal(torta.reparto_opciones, 'independiente');
    const sorrentinos = body.categorias.flatMap((c) => c.productos).find((p) => p.nombre.includes('Sorrentinos'));
    assert.equal(sorrentinos.reparto_opciones, 'conjunto');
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
