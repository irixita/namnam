import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-productos.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { conIp, crearNegocio, ipNueva } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
const patch = (id, cuerpo, headers = { cookie }) =>
  handler({ httpMethod: 'PATCH', headers, queryStringParameters: { id: String(id) }, body: JSON.stringify(cuerpo) });
const listar = async () => JSON.parse((await handler({ httpMethod: 'GET', headers: { cookie } })).body).categorias;

const post = async (cuerpo) => {
  const res = await handler({ httpMethod: 'POST', headers: { cookie }, body: JSON.stringify(cuerpo) });
  return { statusCode: res.statusCode, ...JSON.parse(res.body) };
};
const enTienda = async (negocioId) =>
  JSON.parse((await catalogo({ queryStringParameters: { negocio_id: String(negocioId) } })).body).categorias;
// Un negocio propio, que es el del panel mientras corre la prueba.
async function conNegocio(probar) {
  const pool = getPool();
  try {
    const negocio = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
    await probar({ pool, ...negocio });
  } finally {
    await pool.end();
  }
}

test('admin-productos lista por categoría, solo lo propio, con lo oculto y las categorías vacías', () =>
  conNegocio(async ({ pool, negocioId, categoriaId, productoId }) => {
    await crearNegocio(pool);
    const { rows: vacia } = await pool.query("INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, 'Vacía', 1) RETURNING id", [negocioId]);
    const { rows } = await pool.query(
      `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, disponible, oculto, descuento_pct, orden)
       VALUES ($1, $2, 'Otro', 2500.5, false, true, 12.5, 1) RETURNING id`,
      [negocioId, categoriaId]
    );
    assert.equal((await handler({ httpMethod: 'GET', headers: {} })).statusCode, 401);
    const comun = { fotos: [], unidades: null, descuento_pct: null, oculto: false, maximo: null, opciones: [] };
    assert.deepEqual(await listar(), [
      {
        id: categoriaId,
        nombre: 'General',
        productos: [
          { ...comun, id: productoId, nombre: 'Simple', precio: 1000, disponible: true },
          { ...comun, id: rows[0].id, nombre: 'Otro', precio: 2500.5, disponible: false, oculto: true, descuento_pct: 12.5 },
        ],
      },
      { id: vacia[0].id, nombre: 'Vacía', productos: [] },
    ]);
    // En la tienda no se ve ni lo oculto ni la categoría sin nada.
    assert.deepEqual((await enTienda(negocioId)).map((c) => [c.nombre, c.productos.map((p) => p.nombre)]), [['General', ['Simple']]]);
  }));

const NUEVO = { nombre: ' Ñoquis ', precio: 9000, descuento_pct: 10, disponible: true, oculto: false, opciones: ['Papa', ' Calabaza '], maximo: 1 };

test('agregar un producto con categoría nueva y opciones lo muestra en la tienda, y se puede pedir', () =>
  conNegocio(async ({ negocioId, categoriaId }) => {
    const res = await post({ ...NUEVO, categoria_nueva: 'Pastas' });
    assert.equal(res.statusCode, 201);
    const [, pastas] = await enTienda(negocioId);
    assert.equal(pastas.nombre, 'Pastas');
    const [p] = pastas.productos;
    assert.deepEqual([p.id, p.nombre, p.precio, p.precio_con_descuento], [res.id, 'Ñoquis', 9000, 8100]);
    assert.deepEqual(p.opciones.map((o) => o.nombre), ['Papa', 'Calabaza']);
    assert.deepEqual([p.max_opciones, p.reparto_opciones], [1, 'conjunto']);

    // La categoría escrita de otra forma es la misma.
    const { id } = await post({ ...NUEVO, nombre: 'Ravioles', categoria_nueva: ' pastas ', opciones: [], maximo: null });
    const categorias = await listar();
    assert.deepEqual(categorias.map((c) => c.nombre), ['General', 'Pastas']);
    assert.deepEqual(categorias[1].productos.map((x) => x.id), [res.id, id], 'el nuevo va al final');
    assert.equal((await post({ ...NUEVO, categoria_id: categoriaId })).statusCode, 201);
  }));

const pedir = async (negocioId, item) => {
  const manana = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const res = await pedidos({
    headers: conIp(ipNueva()),
    body: JSON.stringify({
      negocio_id: negocioId, cliente_nombre: 'Mora', cliente_telefono: `11${randomInt(1e8, 1e9)}`, tipo_entrega: 'retiro',
      fecha_entrega: manana, hora_entrega: '11:00', items: [item],
    }),
  });
  return { statusCode: res.statusCode, ...JSON.parse(res.body) };
};

test('una promo de 4 se reparte entre los sabores: se pide justa, y se cobra por promo', () =>
  conNegocio(async ({ pool, negocioId, categoriaId }) => {
    const { id } = await post({ nombre: 'Promo 4 burritos', precio: 22000, categoria_id: categoriaId, opciones: ['Carne', 'Verduras', 'Bondiola'], unidades: 4 });
    const [{ productos }] = await enTienda(negocioId);
    const promo = productos.find((p) => p.id === id);
    assert.deepEqual([promo.unidades, promo.max_opciones, promo.reparto_opciones], [4, 3, 'conjunto']);
    const [carne, verduras, bondiola] = promo.opciones.map((o) => o.id);

    const malas = [
      [1, { [carne]: 1 }], [1, { [carne]: 3, [bondiola]: 2 }], [2, { [carne]: 4 }], [2, { [carne]: 5, [bondiola]: 3 }],
      [1, { [carne]: 5, [bondiola]: -1 }], [1, { [carne]: 2.5, [bondiola]: 1.5 }], [1, { [carne]: '4' }], [1, [carne, carne, carne, carne]], [1, {}], [1, undefined],
    ];
    for (const [cantidad, opciones] of malas) {
      const res = await pedir(negocioId, { producto_id: id, cantidad, opciones });
      assert.equal(res.statusCode, 400, JSON.stringify([cantidad, opciones]));
      assert.match(res.error, /Promo 4 burritos/);
    }
    const res = await pedir(negocioId, { producto_id: id, cantidad: 2, opciones: { [carne]: 4, [verduras]: 2, [bondiola]: 2 } });
    assert.equal(res.statusCode, 201);
    assert.equal(res.total, 44000);
    const { rows } = await pool.query(
      `SELECT po.cantidad FROM pedido_item_opciones po JOIN pedido_items i ON i.id = po.pedido_item_id WHERE i.pedido_id = $1 ORDER BY po.opcion_id`,
      [res.pedido_id]
    );
    assert.deepEqual(rows.map((r) => r.cantidad), [4, 2, 2]);
  }));

test('el tope de sabores de una promo, y sumar o quitar sabores y unidades', () =>
  conNegocio(async ({ negocioId, categoriaId }) => {
    const { id } = await post({ nombre: 'Bandeja', precio: 100, categoria_id: categoriaId, opciones: ['A', 'B', 'C'], unidades: 8, maximo: 2 });
    const ahora = async () => {
      const p = (await enTienda(negocioId))[0].productos.find((x) => x.id === id);
      const suyo = (await listar())[0].productos.find((x) => x.id === id);
      return [p.unidades, p.max_opciones, p.reparto_opciones, suyo.unidades, suyo.maximo];
    };
    assert.deepEqual(await ahora(), [8, 2, 'conjunto', 8, 2]);
    await patch(id, { maximo: null });
    assert.deepEqual(await ahora(), [8, 3, 'conjunto', 8, null]);
    await patch(id, { opciones: ['A', 'B', 'C', 'D'] });
    assert.deepEqual(await ahora(), [8, 4, 'conjunto', 8, null], 'sin tope sigue sin tope');
    await patch(id, { unidades: 24 });
    assert.deepEqual(await ahora(), [24, 4, 'conjunto', 24, null]);
    await patch(id, { unidades: null });
    assert.deepEqual(await ahora(), [null, 4, 'independiente', null, null]);
    await patch(id, { unidades: 6, opciones: ['A'] });
    assert.deepEqual(await ahora(), [null, 1, 'independiente', null, null], 'con un solo sabor no hay nada que repartir');
    for (const unidades of [1, 0, -4, 2.5, '4', 1001]) assert.equal((await patch(id, { unidades })).statusCode, 400);
  }));

test('datos inválidos no guardan nada y dicen qué falta', () =>
  conNegocio(async ({ pool, categoriaId, productoId }) => {
    const ajeno = await crearNegocio(pool);
    const bueno = { ...NUEVO, categoria_id: categoriaId };
    const casos = [
      [{ nombre: '  ' }, /nombre/],
      [{ nombre: 'x'.repeat(81) }, /nombre/],
      [{ precio: 0 }, /precio/],
      [{ precio: '9000' }, /precio/],
      [{ precio: 1e9 }, /precio/],
      [{ precio: 10.5 }, /centavos/],
      [{ descuento_pct: 100 }, /descuento/],
      [{ descuento_pct: 0 }, /descuento/],
      [{ categoria_id: ajeno.categoriaId }, /categoría/],
      [{ categoria_id: undefined }, /categoría/],
      [{ categoria_id: undefined, categoria_nueva: ' ' }, /categoría/],
      [{ opciones: ['Papa', 'papa'] }, /repetida/],
      [{ opciones: ['Papa', ''] }, /opci/],
      [{ opciones: 'Papa' }, /opci/],
      [{ maximo: 0 }, /máximo/],
      [{ oculto: 'no' }, /inválidos/],
      [{ negocio_id: 1 }, /inválidos/],
    ];
    for (const [cambio, mensaje] of casos) {
      const res = await post({ ...bueno, ...cambio });
      assert.equal(res.statusCode, 400, JSON.stringify(cambio));
      assert.match(res.error, mensaje);
    }
    assert.equal((await listar())[0].productos.length, 1);
    for (const malo of [{}, { precio: -1 }, { nombre: null }, { opciones: ['a', 'A'] }]) {
      assert.equal((await patch(productoId, malo)).statusCode, 400, JSON.stringify(malo));
    }
    assert.equal((await listar())[0].productos[0].precio, 1000);
  }));

test('editar cambia solo lo que se manda; quitar una opción no toca los pedidos que la tenían y se puede volver a poner', () =>
  conNegocio(async ({ pool, negocioId, categoriaId }) => {
    const { id } = await post({ ...NUEVO, categoria_id: categoriaId, maximo: null });
    const producto = async () => (await enTienda(negocioId))[0].productos.find((p) => p.id === id);
    const [papa, calabaza] = (await producto()).opciones;
    assert.equal((await producto()).reparto_opciones, 'independiente', 'sin máximo se combinan todas');
    const pedir = (opciones) =>
      pedidos({
        body: JSON.stringify({
          negocio_id: negocioId, cliente_nombre: 'Mora', cliente_telefono: '1155', tipo_entrega: 'retiro',
          fecha_entrega: '2029-01-10', hora_entrega: '11:00', items: [{ producto_id: id, cantidad: 1, opciones }],
        }),
      });
    assert.equal((await pedir([papa.id])).statusCode, 201);

    assert.equal((await patch(id, { opciones: ['Calabaza', 'Espinaca'] })).statusCode, 200);
    const despues = await producto();
    assert.deepEqual(despues.opciones.map((o) => o.nombre), ['Calabaza', 'Espinaca']);
    assert.equal(despues.opciones[0].id, calabaza.id);
    assert.equal(despues.nombre, 'Ñoquis');
    const rechazado = await pedir([papa.id]);
    assert.equal(rechazado.statusCode, 400);
    assert.equal(JSON.parse(rechazado.body).codigo, 'precio', 'así la tienda abierta se actualiza');
    const { rows } = await pool.query('SELECT o.nombre FROM pedido_item_opciones JOIN opciones o ON o.id = opcion_id WHERE o.producto_id = $1', [id]);
    assert.deepEqual(rows, [{ nombre: 'Papa' }]);

    await patch(id, { opciones: ['papa', 'Calabaza', 'Espinaca'], maximo: 2 });
    const [otraVez] = (await producto()).opciones;
    assert.deepEqual(otraVez, { id: papa.id, nombre: 'papa' });
    assert.deepEqual([(await producto()).max_opciones, (await producto()).reparto_opciones], [2, 'conjunto']);
    assert.equal((await listar())[0].productos.find((p) => p.id === id).maximo, 2);
    // Con dos opciones, "hasta 2" es lo mismo que todas.
    await patch(id, { opciones: ['papa', 'Calabaza'] });
    assert.equal((await listar())[0].productos.find((p) => p.id === id).maximo, null);
    await patch(id, { opciones: [] });
    assert.equal((await producto()).max_opciones, 0);

    await patch(id, { precio: 9500, descuento_pct: null, categoria_nueva: 'Pastas', nombre: 'Ñoquis caseros' });
    const [, pastas] = await listar();
    assert.deepEqual([pastas.nombre, pastas.productos[0].nombre, pastas.productos[0].precio, pastas.productos[0].descuento_pct], ['Pastas', 'Ñoquis caseros', 9500, null]);
  }));

test('un producto oculto no se ve en la tienda ni se puede pedir, y sigue en el panel', () =>
  conNegocio(async ({ negocioId, productoId }) => {
    await patch(productoId, { oculto: true });
    assert.deepEqual(await enTienda(negocioId), []);
    const res = await pedidos({
      body: JSON.stringify({
        negocio_id: negocioId, cliente_nombre: 'Mora', cliente_telefono: '1155', tipo_entrega: 'retiro',
        fecha_entrega: '2029-01-10', hora_entrega: '11:00', items: [{ producto_id: productoId, cantidad: 1 }],
      }),
    });
    assert.equal(res.statusCode, 400);
    assert.match(JSON.parse(res.body).error, /ya no está disponible/);
    assert.equal((await listar())[0].productos[0].oculto, true);
  }));

test('marcar sin stock se ve en la tienda y frena los pedidos; volver a vender lo deshace', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool);
    const ajeno = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocioId);
    const enVenta = async () => (await enTienda(negocioId))[0].productos[0].disponible;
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
    for (const malo of [{}, { disponible: 0 }, { disponible: false, precio: 0 }]) {
      assert.equal((await patch(productoId, malo)).statusCode, 400);
    }
    assert.equal((await patch('x', { disponible: false })).statusCode, 400);
    assert.equal((await patch(ajeno.productoId, { disponible: false })).statusCode, 404);
    assert.equal(await enVenta(), true);

    const res = await patch(productoId, { disponible: false });
    assert.equal(res.statusCode, 200);
    assert.equal(await enVenta(), false);
    const rechazado = await pedir();
    assert.equal(rechazado.statusCode, 400);
    assert.match(JSON.parse(rechazado.body).error, /"Simple" ya no está disponible/);

    await patch(productoId, { disponible: true });
    assert.equal(await enVenta(), true);
    assert.equal((await pedir()).statusCode, 201);
  } finally {
    await pool.end();
  }
});
