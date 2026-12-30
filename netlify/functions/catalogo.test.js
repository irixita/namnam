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
