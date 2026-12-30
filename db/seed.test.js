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
