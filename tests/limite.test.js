import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { superaLimite } from '../netlify/lib/limite.js';
import { handler as cliente } from '../netlify/functions/cliente.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { conIp, crearNegocio, ipNueva } from './ayuda.js';

test('superaLimite permite max intentos y frena el siguiente, por ip y por clave', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const ip = ipNueva();
    const intento = (extra = {}) => superaLimite(pool, { clave: 'prueba', ip, max: 3, minutos: 15, ...extra });
    assert.deepEqual([await intento(), await intento(), await intento(), await intento()], [false, false, false, true]);
    assert.equal(await intento({ ip: ipNueva() }), false);
    assert.equal(await intento({ clave: 'otra' }), false);
    assert.equal(await intento({ ip: undefined }), false);
  } finally {
    await pool.end();
  }
});

test('superaLimite no cuenta los intentos anteriores a la ventana, y borra los de más de un día', async () => {
  const pool = getPool();
  try {
    await runMigrations(pool);
    const ip = ipNueva();
    await pool.query(
      `INSERT INTO intentos (clave, ip, creado_en) VALUES
        ('prueba', $1, now() - interval '16 minutes'), ('prueba', $1, now() - interval '2 days')`,
      [ip]
    );
    assert.equal(await superaLimite(pool, { clave: 'prueba', ip, max: 1, minutos: 15 }), false);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM intentos WHERE ip = $1', [ip]);
    assert.equal(rows[0].n, 2);
  } finally {
    await pool.end();
  }
});

test('GET /api/cliente responde 429 después de 30 consultas en 15 minutos desde la misma ip', async () => {
  const pool = getPool();
  await runMigrations(pool);
  await pool.end();
  const event = { headers: conIp(ipNueva()), queryStringParameters: { negocio_id: '1', telefono: '0000000001' } };
  for (let i = 0; i < 30; i++) assert.notEqual((await cliente(event)).statusCode, 429);
  const res = await cliente(event);
  assert.equal(res.statusCode, 429);
  assert.match(JSON.parse(res.body).error, /Demasiados intentos/);
});

test('POST /api/pedidos responde 429 después de 60 intentos en 15 minutos desde la misma ip', async () => {
  const pool = getPool();
  await runMigrations(pool);
  await pool.end();
  const event = { headers: conIp(ipNueva()), body: '{}' };
  for (let i = 0; i < 60; i++) assert.equal((await pedidos(event)).statusCode, 400);
  assert.equal((await pedidos(event)).statusCode, 429);
});

test('POST /api/pedidos acepta 5 pedidos cada 15 minutos por teléfono, sin frenar a otros de la misma conexión', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool);
    const headers = conIp(ipNueva());
    const pedir = (extra = {}) =>
      pedidos({
        headers,
        body: JSON.stringify({
          negocio_id: negocioId,
          cliente_nombre: 'Mora',
          cliente_telefono: '11 2233-4455',
          tipo_entrega: 'retiro',
          fecha_entrega: '2029-01-10',
          hora_entrega: '11:00',
          items: [{ producto_id: productoId, cantidad: 1 }],
          ...extra,
        }),
      });
    const guardados = async () =>
      (await pool.query('SELECT count(*)::int AS n FROM pedidos WHERE negocio_id = $1', [negocioId])).rows[0].n;

    // Un intento rechazado por otro motivo no gasta el cupo del teléfono.
    assert.equal((await pedir({ hora_entrega: '03:00' })).statusCode, 400);
    // Simultáneos y con el número escrito distinto: igual entran solo 5.
    const respuestas = await Promise.all(
      Array.from({ length: 7 }, (_, i) => pedir({ cliente_telefono: i % 2 ? '1122334455' : '11 2233-4455' }))
    );
    assert.deepEqual(respuestas.map((r) => r.statusCode).sort(), [201, 201, 201, 201, 201, 429, 429]);
    assert.equal(await guardados(), 5);
    const frenado = await pedir({ cliente_nombre: 'Otra persona' });
    assert.equal(frenado.statusCode, 429);
    assert.match(JSON.parse(frenado.body).error, /varios pedidos con este teléfono/);
    const { rows } = await pool.query('SELECT nombre FROM clientes WHERE negocio_id = $1', [negocioId]);
    assert.deepEqual(rows, [{ nombre: 'Mora' }]);

    assert.equal((await pedir({ cliente_telefono: '1166667777' })).statusCode, 201);

    // Un cliente de confianza (un mayorista) no tiene tope por teléfono.
    const confianza = (valor) =>
      pool.query("UPDATE clientes SET de_confianza = $2 WHERE negocio_id = $1 AND telefono = '1122334455'", [negocioId, valor]);
    await confianza(true);
    assert.equal((await pedir()).statusCode, 201);
    await confianza(false);
    assert.equal((await pedir()).statusCode, 429);

    await pool.query("UPDATE pedidos SET creado_en = now() - interval '16 minutes' WHERE negocio_id = $1", [negocioId]);
    assert.equal((await pedir()).statusCode, 201);
  } finally {
    await pool.end();
  }
});
