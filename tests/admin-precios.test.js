import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { handler as precios } from '../netlify/functions/admin-precios.js';
import { handler as productos } from '../netlify/functions/admin-productos.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { crearNegocio } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const headers = { cookie: crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0] };
const leer = (res) => ({ statusCode: res.statusCode, ...JSON.parse(res.body) });
const aplicar = async (cambios) => leer(await precios({ httpMethod: 'POST', headers, body: JSON.stringify({ cambios }) }));
const deshacer = async (id) => leer(await precios({ httpMethod: 'DELETE', headers, queryStringParameters: { id: String(id) } }));
const ver = async () => {
  const { categorias, ultimo_cambio } = leer(await productos({ httpMethod: 'GET', headers }));
  return { precios: categorias.flatMap((c) => c.productos).map((p) => p.precio), ultimo: ultimo_cambio };
};

async function conDosProductos(probar) {
  const pool = getPool();
  try {
    const { negocioId, categoriaId, productoId: a } = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocioId);
    const { rows } = await pool.query(
      "INSERT INTO productos (negocio_id, categoria_id, nombre, precio, orden) VALUES ($1, $2, 'Otro', 2000, 1) RETURNING id",
      [negocioId, categoriaId]
    );
    await probar({ pool, a, b: rows[0].id });
  } finally {
    await pool.end();
  }
}

test('cambiar varios precios los guarda como se vieron, y deshacer los devuelve una sola vez', () =>
  conDosProductos(async ({ a, b }) => {
    assert.equal((await precios({ httpMethod: 'POST', headers: {}, body: '{}' })).statusCode, 401);
    assert.equal((await ver()).ultimo, null);
    const res = await aplicar([{ id: a, antes: 1000, despues: 1100 }, { id: b, antes: 2000, despues: 2200 }]);
    assert.equal(res.statusCode, 200);
    const { precios: ahora, ultimo } = await ver();
    assert.deepEqual(ahora, [1100, 2200]);
    assert.deepEqual([ultimo.id, ultimo.cantidad], [res.id, 2]);
    assert.ok(Date.now() - Date.parse(ultimo.creado_en) < 60000);

    assert.deepEqual(await deshacer(res.id), { statusCode: 200, devueltos: 2, editados: 0 });
    assert.deepEqual(await ver(), { precios: [1000, 2000], ultimo: null });
    assert.equal((await deshacer(res.id)).statusCode, 409);
  }));

test('si un precio cambió mientras se miraba, no guarda ninguno', () =>
  conDosProductos(async ({ pool, a, b }) => {
    await pool.query('UPDATE productos SET precio = 2500 WHERE id = $1', [b]);
    const res = await aplicar([{ id: a, antes: 1000, despues: 1100 }, { id: b, antes: 2000, despues: 2200 }]);
    assert.equal(res.statusCode, 409);
    assert.match(res.error, /cambi/);
    assert.deepEqual(await ver(), { precios: [1000, 2500], ultimo: null });
    // Dos veces el mismo toque: la segunda no suma otro aumento.
    const doble = await Promise.all([1, 2].map(() => aplicar([{ id: a, antes: 1000, despues: 1100 }])));
    assert.deepEqual(doble.map((r) => r.statusCode).sort(), [200, 409]);
  }));

test('datos inválidos o de otro negocio no cambian nada', () =>
  conDosProductos(async ({ pool, a }) => {
    const ajeno = await crearNegocio(pool);
    const malos = [undefined, [], 'x', [null], [{ id: a, antes: 1000, despues: 0 }], [{ id: a, antes: 1000, despues: '5' }], [{ id: a, antes: 1000, despues: 1000 }],
      [{ id: a, antes: 1000, despues: 1100 }, { id: a, antes: 1000, despues: 1200 }]];
    for (const cambios of malos) assert.equal((await aplicar(cambios)).statusCode, 400, JSON.stringify(cambios));
    assert.equal((await aplicar([{ id: ajeno.productoId, antes: 1000, despues: 1 }])).statusCode, 409);
    assert.equal((await deshacer('x')).statusCode, 400);
    assert.deepEqual((await ver()).precios, [1000, 2000]);
  }));

test('deshacer respeta un precio editado después, solo vale para el último cambio y por 24 horas', () =>
  conDosProductos(async ({ pool, a, b }) => {
    const primero = await aplicar([{ id: a, antes: 1000, despues: 1100 }]);
    const segundo = await aplicar([{ id: a, antes: 1100, despues: 1300 }, { id: b, antes: 2000, despues: 2200 }]);
    assert.equal((await deshacer(primero.id)).statusCode, 409);
    await pool.query('UPDATE productos SET precio = 5000 WHERE id = $1', [b]);
    assert.deepEqual(await deshacer(segundo.id), { statusCode: 200, devueltos: 1, editados: 1 });
    assert.deepEqual(await ver(), { precios: [1100, 5000], ultimo: null });

    const tercero = await aplicar([{ id: a, antes: 1100, despues: 1200 }]);
    await pool.query("UPDATE cambios_precio SET creado_en = now() - interval '25 hours' WHERE id = $1", [tercero.id]);
    assert.equal((await ver()).ultimo, null);
    assert.equal((await deshacer(tercero.id)).statusCode, 409);

    const ajeno = await crearNegocio(pool);
    const cuarto = await aplicar([{ id: a, antes: 1200, despues: 1250 }]);
    process.env.ADMIN_NEGOCIO_ID = String(ajeno.negocioId);
    assert.equal((await deshacer(cuarto.id)).statusCode, 409);
  }));
