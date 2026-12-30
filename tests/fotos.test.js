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
    const urlEnTienda = async (id = negocio.productoId) =>
      JSON.parse((await catalogo({ queryStringParameters: { negocio_id: String(negocio.negocioId) } })).body)
        .categorias.flatMap((c) => c.productos).find((p) => p.id === id).foto_url;
    const cuantas = async () => (await pool.query('SELECT count(*)::int AS n FROM fotos WHERE negocio_id = $1', [negocio.negocioId])).rows[0].n;
    await probar({ pool, ...negocio, urlEnTienda, cuantas });
  } finally {
    await pool.end();
  }
}

test('la foto se guarda con el producto, se ve en la tienda y se puede guardar en caché para siempre', () =>
  conNegocio(async ({ categoriaId, urlEnTienda }) => {
    const { id, statusCode } = await guardar({ nombre: 'Ñoquis', precio: 9000, categoria_id: categoriaId, foto: jpeg() });
    assert.equal(statusCode, 201);
    const url = await urlEnTienda(id);
    assert.match(url, /^\/api\/foto\?id=[0-9a-f-]{36}$/);
    const res = await bajar(url);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, jpeg());
    assert.equal(res.isBase64Encoded, true);
    assert.equal(res.headers['Content-Type'], 'image/jpeg');
    assert.match(res.headers['Cache-Control'], /public.*immutable/);
    const { categorias } = JSON.parse((await adminProductos({ httpMethod: 'GET', headers })).body);
    assert.equal(categorias[0].productos.find((p) => p.id === id).foto_url, url);
  }));

test('cambiar la foto usa otra dirección y borra la anterior; quitarla y editar otra cosa hacen lo suyo', () =>
  conNegocio(async ({ productoId, urlEnTienda, cuantas }) => {
    await guardar({ foto: jpeg('uno') }, productoId);
    const primera = await urlEnTienda();
    await guardar({ precio: 1500 }, productoId);
    assert.equal(await urlEnTienda(), primera);
    await guardar({ foto: jpeg('dos') }, productoId);
    const segunda = await urlEnTienda();
    assert.notEqual(segunda, primera);
    assert.equal((await bajar(primera)).statusCode, 404);
    assert.equal(await cuantas(), 1);
    await guardar({ foto: null }, productoId);
    assert.equal(await urlEnTienda(), null);
    assert.equal(await cuantas(), 0);
  }));

test('algo que no es una foto, o pesa demasiado, no se guarda', () =>
  conNegocio(async ({ productoId, cuantas }) => {
    const malas = ['', 5, 'no es base64 ñ', Buffer.from('<svg onload=alert(1)>').toString('base64'), jpeg('', 1024 * 1024)];
    for (const mala of malas) {
      const res = await guardar({ foto: mala, precio: 1 }, productoId);
      assert.equal(res.statusCode, 400);
      assert.match(res.error, /foto/);
    }
    assert.equal(await cuantas(), 0);
    for (const id of [undefined, 'x', '1', "' OR 1=1"]) assert.equal((await foto({ httpMethod: 'GET', headers: {}, queryStringParameters: { id } })).statusCode, 404);
  }));
