import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { handler as adminProductos } from '../netlify/functions/admin-productos.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { handler as foto } from '../netlify/functions/foto.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { crearNegocio } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const headers = { cookie: crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0] };
const jpeg = (relleno = 'uno', largo = 0) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(relleno), Buffer.alloc(largo)]).toString('base64');
const guardar = async (cuerpo, id) => {
  const res = await adminProductos({ httpMethod: id ? 'PATCH' : 'POST', headers, queryStringParameters: id && { id: String(id) }, body: JSON.stringify(cuerpo) });
  return { statusCode: res.statusCode, ...JSON.parse(res.body) };
};
const bajar = (url) => foto({ httpMethod: 'GET', headers: {}, queryStringParameters: Object.fromEntries(new URL(url, 'http://x').searchParams) });

async function conNegocio(probar) {
  const pool = getPool();
  try {
    const negocio = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
    const enTienda = async (id = negocio.productoId) =>
      JSON.parse((await catalogo({ queryStringParameters: { negocio_id: String(negocio.negocioId) } })).body)
        .categorias.flatMap((c) => c.productos).find((p) => p.id === id).fotos;
    const cuantas = async () => (await pool.query('SELECT count(*)::int AS n FROM fotos WHERE negocio_id = $1', [negocio.negocioId])).rows[0].n;
    await probar({ pool, ...negocio, enTienda, cuantas });
  } finally {
    await pool.end();
  }
}

test('la foto se guarda con el producto, se ve en la tienda y se puede guardar en caché para siempre', () =>
  conNegocio(async ({ categoriaId, enTienda }) => {
    const { id, statusCode } = await guardar({ nombre: 'Ñoquis', precio: 9000, categoria_id: categoriaId, fotos: [jpeg()] });
    assert.equal(statusCode, 201);
    const [url, ...otras] = await enTienda(id);
    assert.deepEqual(otras, []);
    assert.match(url, /^\/api\/foto\?id=[0-9a-f-]{36}$/);
    const res = await bajar(url);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, jpeg());
    assert.equal(res.isBase64Encoded, true);
    assert.equal(res.headers['Content-Type'], 'image/jpeg');
    assert.match(res.headers['Cache-Control'], /public.*immutable/);
    const { categorias } = JSON.parse((await adminProductos({ httpMethod: 'GET', headers })).body);
    assert.deepEqual(categorias[0].productos.find((p) => p.id === id).fotos, [url]);
  }));

test('sumar, reordenar y quitar fotos: quedan las de la lista, en ese orden, y las demás se borran', () =>
  conNegocio(async ({ productoId, enTienda, cuantas }) => {
    assert.deepEqual(await enTienda(), []);
    await guardar({ fotos: [jpeg('uno'), jpeg('dos')] }, productoId);
    const [uno, dos] = await enTienda();
    assert.equal((await bajar(dos)).body, jpeg('dos'));
    await guardar({ precio: 1500 }, productoId);
    assert.deepEqual(await enTienda(), [uno, dos]);
    await guardar({ fotos: [dos, jpeg('tres'), uno] }, productoId);
    const [primera, tres, ultima] = await enTienda();
    assert.deepEqual([primera, ultima], [dos, uno]);
    assert.equal((await bajar(tres)).body, jpeg('tres'));
    await guardar({ fotos: [tres] }, productoId);
    assert.deepEqual(await enTienda(), [tres]);
    assert.equal((await bajar(uno)).statusCode, 404);
    assert.equal(await cuantas(), 1);
    await guardar({ fotos: [] }, productoId);
    assert.deepEqual(await enTienda(), []);
    assert.equal(await cuantas(), 0);
  }));

test('algo que no es una foto, pesa demasiado, se repite o es de otro producto no se guarda', () =>
  conNegocio(async ({ productoId, categoriaId, enTienda, cuantas }) => {
    const otro = await guardar({ nombre: 'Otro', precio: 1, categoria_id: categoriaId, fotos: [jpeg()] });
    const [ajena] = await enTienda(otro.id);
    await guardar({ fotos: [jpeg('mia')] }, productoId);
    const [mia] = await enTienda();
    const malas = ['', 5, null, 'no es base64 ñ', 'https://otro.sitio/foto.jpg', Buffer.from('<svg onload=alert(1)>').toString('base64'), jpeg('', 1024 * 1024)];
    const listas = [...malas.map((m) => [m]), 'x', null, Array(6).fill(jpeg()), [ajena], [mia, mia], [mia, ajena]];
    for (const fotos of listas) {
      const res = await guardar({ fotos, precio: 1 }, productoId);
      assert.equal(res.statusCode, 400, JSON.stringify(fotos)?.slice(0, 80));
      assert.match(res.error, /foto/);
    }
    assert.deepEqual(await enTienda(), [mia]);
    assert.equal(await cuantas(), 2);
    for (const id of [undefined, 'x', '1', "' OR 1=1"]) assert.equal((await foto({ httpMethod: 'GET', headers: {}, queryStringParameters: { id } })).statusCode, 404);
  }));
