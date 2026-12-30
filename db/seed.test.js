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

test('seed sets Torta to independiente splitting and leaves others conjunto, with business hours seeded', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { negocioId } = await seed(pool);

    const productos = await pool.query(
      'SELECT nombre, reparto_opciones FROM productos WHERE negocio_id = $1',
      [negocioId]
    );
    const torta = productos.rows.find((p) => p.nombre.startsWith('Torta'));
    assert.equal(torta.reparto_opciones, 'independiente');
    const otros = productos.rows.filter((p) => p !== torta);
    assert.ok(otros.length > 0);
    for (const producto of otros) {
      assert.equal(producto.reparto_opciones, 'conjunto');
    }

    const horarios = await pool.query(
      'SELECT count(*) FROM horarios_atencion WHERE negocio_id = $1',
      [negocioId]
    );
    assert.ok(Number(horarios.rows[0].count) >= 1);
  } finally {
    await pool.end();
  }
});

test('volver a sembrar no pisa lo que se editó ni repone lo que se renombró', async () => {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await runMigrations(pool);
    // En una transacción que se descarta: el negocio del seed lo usan otras pruebas.
    await client.query('BEGIN');
    const { negocioId } = await seed(client);
    await client.query("UPDATE productos SET nombre = nombre || ' X', precio = 1, max_opciones = 7 WHERE negocio_id = $1", [negocioId]);
    const leer = async () =>
      (await client.query('SELECT id, nombre, precio, max_opciones FROM productos WHERE negocio_id = $1 ORDER BY id', [negocioId])).rows;
    const antes = await leer();
    await seed(client);
    assert.deepEqual(await leer(), antes);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});
