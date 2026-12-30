import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seed } from '../db/seed.js';
import { handler } from '../netlify/functions/cliente.js';

test('GET /api/cliente returns the saved direcciones for a known telefono, 404 for unknown', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { negocioId } = await seed(pool);
    const { rows } = await pool.query(
      `INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3)
       ON CONFLICT (negocio_id, telefono) DO UPDATE SET nombre = EXCLUDED.nombre
       RETURNING id`,
      [negocioId, 'Mora', '5500001111']
    );
    const clienteId = rows[0].id;
    await pool.query('DELETE FROM direcciones_cliente WHERE cliente_id = $1', [clienteId]);
    await pool.query(
      'INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion) VALUES ($1, $2, $3)',
      [clienteId, 'Casa', 'Calle Falsa 123']
    );

    const found = await handler({
      queryStringParameters: { negocio_id: String(negocioId), telefono: '5500001111' },
    });
    assert.equal(found.statusCode, 200);
    const body = JSON.parse(found.body);
    assert.equal(body.nombre, 'Mora');
    assert.deepEqual(body.direcciones.map((d) => d.direccion), ['Calle Falsa 123']);

    const missing = await handler({
      queryStringParameters: { negocio_id: String(negocioId), telefono: '0000000000' },
    });
    assert.equal(missing.statusCode, 404);
  } finally {
    await pool.end();
  }
});
