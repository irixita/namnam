import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { superaLimite } from '../netlify/lib/limite.js';
import { handler as cliente } from '../netlify/functions/cliente.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { conIp, ipNueva } from './ayuda.js';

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

test('POST /api/pedidos responde 429 después de 15 pedidos en 15 minutos desde la misma ip', async () => {
  const pool = getPool();
  await runMigrations(pool);
  await pool.end();
  const event = { headers: conIp(ipNueva()), body: '{}' };
  for (let i = 0; i < 15; i++) assert.equal((await pedidos(event)).statusCode, 400);
  assert.equal((await pedidos(event)).statusCode, 429);
});
