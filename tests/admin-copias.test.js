import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getPool } from '../db/client.js';
import { handler as copias } from '../netlify/functions/admin-copias.js';
import { handler as productos } from '../netlify/functions/admin-productos.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { handler as foto } from '../netlify/functions/foto.js';
import { handler as lista } from '../netlify/functions/admin-lista.js';
import { handler as precios } from '../netlify/functions/admin-precios.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { conIp, crearNegocio, crearPedido, ipNueva } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
let pool;
before(() => (pool = getPool()));
after(() => pool.end());

const usar = (handler) => async (httpMethod, query = {}, cuerpo, headers = { cookie }) => {
  const res = await handler({ httpMethod, headers, queryStringParameters: query, body: cuerpo && JSON.stringify(cuerpo) });
  return { statusCode: res.statusCode, ...(res.isBase64Encoded ? {} : JSON.parse(res.body)) };
};
const deProductos = usar(productos);
const deCopias = usar(copias);
const jpeg = () => Buffer.from([0xff, 0xd8, 0xff, ...Array.from({ length: 8 }, () => randomInt(256))]).toString('base64');

async function negocioDelPanel() {
  const negocio = await crearNegocio(pool);
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
  return negocio;
}
const enPanel = async () => (await deProductos('GET')).categorias;
const nombres = (categorias) => categorias.flatMap((c) => c.productos.map((p) => p.nombre));
const enTienda = async (negocioId) => (await usar(catalogo)('GET', { negocio_id: String(negocioId) })).categorias;

test('borrar un producto lo saca de todos lados sin tocar los pedidos, y se puede deshacer', async () => {
  const { negocioId, productoId } = await negocioDelPanel();
  const id = String(productoId);
  const pedidoId = await crearPedido(pool, negocioId);
  await pool.query('INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES ($1, $2, 1, 1000)', [pedidoId, productoId]);

  assert.equal((await deProductos('DELETE', { id }, undefined, {})).statusCode, 401);
  assert.equal((await deProductos('DELETE', { id: 'x' })).statusCode, 400);
  assert.equal((await deProductos('DELETE', { id })).statusCode, 200);
  assert.deepEqual([nombres(await enPanel()), nombres(await enTienda(negocioId))], [[], []]);
  assert.equal((await deProductos('PATCH', { id }, { precio: 5 })).statusCode, 404);
  assert.equal((await deProductos('DELETE', { id })).statusCode, 404);
  assert.equal((await usar(precios)('POST', {}, { cambios: [{ id: productoId, antes: 1000, despues: 1100 }] })).statusCode, 409);
  assert.notEqual((await usar(lista)('GET')).statusCode, 200, 'no queda nada para la lista de precios');
  const pedido = {
    negocio_id: negocioId, nombre: 'Mora', telefono: `11${randomInt(1e7, 1e8)}`, tipo_entrega: 'retiro',
    items: [{ producto_id: productoId, cantidad: 1, opciones: {} }],
  };
  assert.equal((await usar(pedidos)('POST', {}, pedido, conIp(ipNueva()))).statusCode, 400);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM pedido_items WHERE pedido_id = $1', [pedidoId]);
  assert.equal(rows[0].n, 1);

  assert.equal((await deProductos('PATCH', { id }, { borrado: false })).statusCode, 200);
  assert.deepEqual([nombres(await enPanel()), nombres(await enTienda(negocioId))], [['Simple'], ['Simple']]);
});

test('no se borra ni se recupera un producto de otro negocio', async () => {
  const ajeno = await crearNegocio(pool);
  await negocioDelPanel();
  assert.equal((await deProductos('DELETE', { id: String(ajeno.productoId) })).statusCode, 404);
  assert.equal((await deProductos('PATCH', { id: String(ajeno.productoId) }, { borrado: false })).statusCode, 404);
});

test('volver a una copia deja los productos como estaban: precios, sabores, fotos, borrados y nuevos', async () => {
  const { categoriaId, productoId } = await negocioDelPanel();
  const { id: promo } = await deProductos('POST', {}, {
    nombre: 'Promo', precio: 9000, descuento_pct: 10, categoria_id: categoriaId, opciones: ['Carne', 'Pollo'], unidades: 4, fotos: [jpeg(), jpeg()],
  });
  const { id: combo } = await deProductos('POST', {}, {
    nombre: 'Combo', precio: 20000, categoria_nueva: 'Combos', oculto: true,
    partes: [{ nombre: 'Pizzas', unidades: 2, opciones: ['Jamón', 'Muzza'] }, { nombre: 'Tartas', unidades: 1, opciones: ['Choclo'] }],
  });
  const antes = await enPanel();

  assert.equal((await deCopias('POST', {}, undefined, {})).statusCode, 401);
  const { id: copia, statusCode } = await deCopias('POST');
  assert.equal(statusCode, 201);
  const [suya] = (await deCopias('GET')).copias;
  assert.deepEqual([suya.id, suya.cantidad, suya.automatica], [copia, 3, false]);

  await deProductos('DELETE', { id: String(productoId) });
  const fotos = antes[0].productos.find((p) => p.id === promo).fotos;
  await deProductos('PATCH', { id: String(promo) }, { nombre: 'Otra', precio: 1, descuento_pct: null, opciones: ['Pollo', 'Verdura'], fotos: [jpeg(), fotos[1]] });
  await deProductos('PATCH', { id: String(combo) }, { partes: null, opciones: [], oculto: false, categoria_id: categoriaId });
  await deProductos('POST', {}, { nombre: 'Nuevo', precio: 5, categoria_id: categoriaId });
  const despues = await enPanel();

  const vuelta = await deCopias('POST', { volver: String(copia) });
  assert.equal(vuelta.statusCode, 200);
  assert.deepEqual(await enPanel(), antes);
  for (const f of fotos) assert.equal((await foto({ queryStringParameters: { id: f.split('=')[1] } })).statusCode, 200);

  // Volver también guarda lo que había, por si fue sin querer.
  const [automatica] = (await deCopias('GET')).copias;
  assert.deepEqual([automatica.automatica, automatica.cantidad], [true, 3]);
  assert.equal((await deCopias('POST', { volver: String(automatica.id) })).statusCode, 200);
  assert.deepEqual(await enPanel(), despues);
});

test('una copia es solo de su negocio, y no toca a los demás', async () => {
  const uno = await negocioDelPanel();
  const { id } = await deCopias('POST');
  const otro = await negocioDelPanel();
  assert.deepEqual((await deCopias('GET')).copias, []);
  assert.equal((await deCopias('POST', { volver: String(id) })).statusCode, 404);
  assert.equal((await deCopias('POST', { volver: 'x' })).statusCode, 400);
  process.env.ADMIN_NEGOCIO_ID = String(uno.negocioId);
  assert.equal((await deCopias('POST', { volver: String(id) })).statusCode, 200);
  assert.deepEqual(nombres(await enTienda(otro.negocioId)), ['Simple']);
});

test('unir las dos categorías de miga ordena por tipo y tamaño, y una copia de antes las devuelve', async () => {
  const { negocioId } = await negocioDelPanel();
  const crear = (categoria, nombre) => deProductos('POST', {}, { nombre, precio: 10, categoria_nueva: categoria });
  for (const n of ['Clásicos x 8', 'Ternera x 8', 'Especiales x 8', 'Surtido']) await crear('Sándwiches de miga', n);
  for (const n of ['Clásicos x 24', 'Ternera x 24', 'Clásicos x 100', 'Ternera x 100', 'Veganos x 24']) await crear('Miga por cantidad', n);
  const antes = await enPanel();
  const { id } = await deCopias('POST');

  await pool.query(readFileSync(new URL('../db/migrations/017_miga_en_una_categoria.sql', import.meta.url), 'utf8'));
  const deMiga = (await enTienda(negocioId)).filter((c) => /miga/i.test(c.nombre));
  assert.deepEqual(deMiga.map((c) => c.nombre), ['Sándwiches de miga']);
  assert.deepEqual(nombres(deMiga), [
    'Clásicos x 8', 'Clásicos x 24', 'Clásicos x 100', 'Ternera x 8', 'Ternera x 24', 'Ternera x 100', 'Especiales x 8', 'Surtido', 'Veganos x 24',
  ]);
  assert.equal((await enPanel()).some((c) => c.nombre === 'Miga por cantidad'), false);

  assert.equal((await deCopias('POST', { volver: String(id) })).statusCode, 200);
  assert.deepEqual(await enPanel(), antes);
});

test('separar pizzas y sfijas aprovecha la categoría Pizzas que ya estaba, y no pierde ningún producto', async () => {
  const { negocioId } = await negocioDelPanel();
  await pool.query("INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, 'Pizzas', 9)", [negocioId]);
  for (const nombre of ['Pizza de muzzarella', 'Sfijas x 6', 'Pizza especial', 'Sfijas x 12']) {
    await deProductos('POST', {}, { nombre, precio: 10, oculto: true, categoria_nueva: 'Pizzas y sfijas' });
  }
  await deProductos('POST', {}, { nombre: 'Tarta', precio: 10, categoria_nueva: 'Tartas' });
  await pool.query(readFileSync(new URL('../db/migrations/018_pizzas_y_sfijas.sql', import.meta.url), 'utf8'));
  assert.deepEqual((await enPanel()).map((c) => [c.nombre, c.productos.map((p) => p.nombre)]), [
    ['General', ['Simple']],
    ['Pizzas', ['Pizza de muzzarella', 'Pizza especial']],
    ['Sfijas', ['Sfijas x 6', 'Sfijas x 12']],
    ['Tartas', ['Tarta']],
  ]);
});
