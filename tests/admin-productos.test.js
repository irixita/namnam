import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-productos.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { renderProductos } from '../public/admin/productos.js';
import { crearNegocio } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
const patch = (id, cuerpo, headers = { cookie }) =>
  handler({ httpMethod: 'PATCH', headers, queryStringParameters: { id: String(id) }, body: JSON.stringify(cuerpo) });
const listar = async () => JSON.parse((await handler({ httpMethod: 'GET', headers: { cookie } })).body).categorias;

test('admin-productos lista por categoría, solo lo propio y sin categorías vacías', async () => {
  const pool = getPool();
  try {
    const { negocioId, categoriaId, productoId } = await crearNegocio(pool);
    await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocioId);
    await pool.query("INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, 'Vacía', 1)", [negocioId]);
    const { rows } = await pool.query(
      `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, disponible, orden)
       VALUES ($1, $2, 'Otro', 2500.5, false, 1) RETURNING id`,
      [negocioId, categoriaId]
    );
    assert.equal((await handler({ httpMethod: 'GET', headers: {} })).statusCode, 401);
    assert.deepEqual(await listar(), [
      {
        id: categoriaId,
        nombre: 'General',
        productos: [
          { id: productoId, nombre: 'Simple', precio: 1000, disponible: true },
          { id: rows[0].id, nombre: 'Otro', precio: 2500.5, disponible: false },
        ],
      },
    ]);
  } finally {
    await pool.end();
  }
});

test('marcar sin stock se ve en la tienda y frena los pedidos; volver a vender lo deshace', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool);
    const ajeno = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocioId);
    const enTienda = async () =>
      JSON.parse((await catalogo({ queryStringParameters: { negocio_id: String(negocioId) } })).body).categorias[0].productos[0]
        .disponible;
    const pedir = () =>
      pedidos({
        body: JSON.stringify({
          negocio_id: negocioId,
          cliente_nombre: 'Mora',
          cliente_telefono: '1155',
          tipo_entrega: 'retiro',
          fecha_entrega: '2029-01-10',
          hora_entrega: '11:00',
          items: [{ producto_id: productoId, cantidad: 1 }],
        }),
      });

    assert.equal((await patch(productoId, { disponible: false }, {})).statusCode, 401);
    for (const malo of [{}, { disponible: 0 }, { disponible: false, precio: 1 }]) {
      assert.equal((await patch(productoId, malo)).statusCode, 400);
    }
    assert.equal((await patch('x', { disponible: false })).statusCode, 400);
    assert.equal((await patch(ajeno.productoId, { disponible: false })).statusCode, 404);
    assert.equal(await enTienda(), true);

    const res = await patch(productoId, { disponible: false });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { disponible: false });
    assert.equal(await enTienda(), false);
    const rechazado = await pedir();
    assert.equal(rechazado.statusCode, 400);
    assert.match(JSON.parse(rechazado.body).error, /"Simple" ya no está disponible/);

    await patch(productoId, { disponible: true });
    assert.equal(await enTienda(), true);
    assert.equal((await pedir()).statusCode, 201);
  } finally {
    await pool.end();
  }
});

test('la pantalla Productos marca sin stock y vuelve a vender, con los nombres como texto', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  const categorias = [
    {
      id: 1,
      nombre: 'Pastas',
      productos: [
        { id: 5, nombre: '<img src=x>', precio: 6500, disponible: true },
        { id: 6, nombre: 'Ñoquis', precio: 9000, disponible: false },
      ],
    },
  ];
  const enviados = [];
  const cambiar = async (...args) => {
    enviados.push(args);
    return args[1];
  };
  await renderProductos(root, { api: async () => ({ categorias }), cambiar });
  const [malo, noquis] = root.querySelectorAll('[data-producto]');
  assert.equal(root.querySelector('h2').textContent, 'Pastas');
  assert.equal(root.querySelector('img'), null);
  assert.match(malo.textContent, /<img src=x>.*\$\s?6\.500/);
  const estado = (fila) => [fila.querySelector('.sin-stock').hidden, fila.querySelector('button').textContent];
  assert.deepEqual(estado(malo), [true, 'Marcar sin stock']);
  assert.deepEqual(estado(noquis), [false, 'Volver a vender']);
  for (const fila of [malo, noquis]) fila.querySelector('button').click();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(enviados, [
    ['/api/admin-productos?id=5', { disponible: false }],
    ['/api/admin-productos?id=6', { disponible: true }],
  ]);
  assert.deepEqual(estado(malo), [false, 'Volver a vender']);
  assert.deepEqual(estado(noquis), [true, 'Marcar sin stock']);
});

test('sin productos lo dice', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  await renderProductos(doc.getElementById('root'), { api: async () => ({ categorias: [] }) });
  assert.match(doc.getElementById('root').textContent, /Todavía no hay productos\./);
});
