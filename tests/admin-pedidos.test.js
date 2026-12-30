import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-pedidos.js';
import * as ayuda from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];

let pool;
let negocio;
test.before(async () => {
  pool = getPool();
  negocio = await ayuda.crearNegocio(pool);
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
});
test.after(() => pool.end());

const crearCliente = (negocioId = negocio.negocioId, nombre) => ayuda.crearCliente(pool, negocioId, { nombre });
const crearPedido = ({ negocio_id = negocio.negocioId, ...datos } = {}) => ayuda.crearPedido(pool, negocio_id, datos);

const get = (query, headers = { cookie }) => handler({ httpMethod: 'GET', headers, queryStringParameters: query });
const patch = (id, body, headers = { cookie }) =>
  handler({ httpMethod: 'PATCH', headers, queryStringParameters: { id: String(id) }, body: JSON.stringify(body) });
const json = (res) => JSON.parse(res.body);

test('GET y PATCH sin sesión responden 401 y no modifican nada', async () => {
  const id = await crearPedido();
  assert.equal((await get({ desde: '2028-01-10', hasta: '2028-01-10' }, {})).statusCode, 401);
  assert.equal((await patch(id, { estado: 'listo' }, {})).statusCode, 401);
  const { rows } = await pool.query('SELECT estado FROM pedidos WHERE id = $1', [id]);
  assert.equal(rows[0].estado, 'pendiente');
});

test('GET devuelve los pedidos del rango por horario, los de solo día al final, con opciones sumadas por nombre', async () => {
  const dia = '2028-02-01';
  const soloDia = await crearPedido({ fecha_entrega: dia });
  const tarde = await crearPedido({ fecha_entrega: dia, entrega_desde: '15:00', entrega_hasta: '17:00' });
  const clienteId = await crearCliente(negocio.negocioId, 'Rosa');
  const direccion = await pool.query(
    "INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion) VALUES ($1, 'Casa', 'Calle Falsa 123') RETURNING id",
    [clienteId]
  );
  const temprano = await crearPedido({
    fecha_entrega: dia,
    entrega_desde: '09:00',
    entrega_hasta: '11:00',
    cliente_id: clienteId,
    tipo_entrega: 'envio',
    direccion_id: direccion.rows[0].id,
    costo_envio: 500,
    total: 1500,
  });
  await crearPedido({ fecha_entrega: '2028-02-02' });

  const opciones = await pool.query(
    "INSERT INTO opciones (producto_id, nombre, orden) VALUES ($1, 'Chocolate', 0), ($1, 'Vainilla', 1) RETURNING id",
    [negocio.productoId]
  );
  const [chocolate, vainilla] = opciones.rows.map((r) => r.id);
  const item = await pool.query(
    'INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES ($1, $2, 3, 1000) RETURNING id',
    [temprano, negocio.productoId]
  );
  await pool.query(
    `INSERT INTO pedido_item_opciones (pedido_item_id, unidad_indice, opcion_id, cantidad)
     VALUES ($1, 1, $2, 1), ($1, 2, $3, 1), ($1, 3, $2, 1)`,
    [item.rows[0].id, chocolate, vainilla]
  );

  const res = await get({ desde: dia, hasta: dia });
  assert.equal(res.statusCode, 200);
  const { negocio: datosNegocio, pedidos } = json(res);
  assert.match(datosNegocio.nombre, /^Prueba /);
  assert.deepEqual(pedidos.map((p) => p.id), [temprano, tarde, soloDia]);

  const { creado_en, cliente, ...resto } = pedidos[0];
  assert.ok(!Number.isNaN(Date.parse(creado_en)));
  assert.equal(cliente.nombre, 'Rosa');
  assert.equal(cliente.frecuente, false);
  assert.deepEqual(resto, {
    id: temprano,
    fecha_entrega: dia,
    entrega_desde: '09:00',
    entrega_hasta: '11:00',
    tipo_entrega: 'envio',
    direccion: 'Calle Falsa 123',
    estado: 'pendiente',
    canal_origen: 'publico',
    mayorista: false,
    pagado: false,
    metodo_pago: null,
    subtotal: 1000,
    costo_envio: 500,
    total: 1500,
    items: [
      {
        producto_id: negocio.productoId,
        nombre: 'Simple',
        cantidad: 3,
        opciones: [
          { nombre: 'Chocolate', cantidad: 2 },
          { nombre: 'Vainilla', cantidad: 1 },
        ],
      },
    ],
  });
  assert.equal(pedidos[2].entrega_desde, null);
  assert.deepEqual(pedidos[2].items, []);
});

test('GET rechaza con 400 fechas inexistentes, desde > hasta y rangos de más de 100 días', async () => {
  for (const [desde, hasta] of [
    ['2028-02-30', '2028-03-01'],
    [undefined, '2028-03-01'],
    ['2028-03-02', '2028-03-01'],
    ['2028-01-01', '2028-04-11'],
  ]) {
    assert.equal((await get({ desde, hasta })).statusCode, 400, `${desde} a ${hasta}`);
  }
  assert.equal((await get({ desde: '2028-01-01', hasta: '2028-04-10' })).statusCode, 200);
});

test('GET no devuelve pedidos de otro negocio', async () => {
  const otro = await ayuda.crearNegocio(pool);
  await crearPedido({ negocio_id: otro.negocioId, fecha_entrega: '2028-05-01' });
  assert.deepEqual(json(await get({ desde: '2028-05-01', hasta: '2028-05-01' })).pedidos, []);
});

test('un cliente es frecuente desde el tercer pedido no cancelado', async () => {
  const cliente_id = await crearCliente();
  const fecha_entrega = '2028-06-01';
  const frecuente = async () => json(await get({ desde: fecha_entrega, hasta: fecha_entrega })).pedidos[0].cliente.frecuente;
  await crearPedido({ cliente_id, fecha_entrega });
  await crearPedido({ cliente_id, fecha_entrega });
  await crearPedido({ cliente_id, fecha_entrega, estado: 'cancelado' });
  assert.equal(await frecuente(), false);
  await crearPedido({ cliente_id, fecha_entrega });
  assert.equal(await frecuente(), true);
});

test('PATCH cambia el estado y devuelve el pedido, y rechaza con 400 un estado desconocido o un cuerpo sin cambios', async () => {
  const id = await crearPedido();
  const res = await patch(id, { estado: 'en_preparacion', estado_anterior: 'pendiente' });
  assert.equal(res.statusCode, 200);
  assert.equal(json(res).pedido.id, id);
  assert.equal(json(res).pedido.estado, 'en_preparacion');
  for (const cuerpo of [{ estado: 'volando' }, {}, null, { estado: null }]) {
    assert.equal((await patch(id, cuerpo)).statusCode, 400, JSON.stringify(cuerpo));
  }
});

test('PATCH responde 409 con el pedido actual si otra persona ya lo cambió, y no lo pisa', async () => {
  const id = await crearPedido({ estado: 'listo' });
  const res = await patch(id, { estado: 'en_preparacion', estado_anterior: 'pendiente' });
  assert.equal(res.statusCode, 409);
  assert.equal(json(res).pedido.estado, 'listo');
  assert.ok(json(res).error);
  const { rows } = await pool.query('SELECT estado FROM pedidos WHERE id = $1', [id]);
  assert.equal(rows[0].estado, 'listo');
});

test('PATCH pagado exige efectivo o transferencia, y desmarcarlo borra el método', async () => {
  const id = await crearPedido();
  assert.equal((await patch(id, { pagado: true })).statusCode, 400);
  assert.equal((await patch(id, { pagado: true, metodo_pago: 'trueque' })).statusCode, 400);
  assert.equal((await patch(id, { pagado: 'si', metodo_pago: 'efectivo' })).statusCode, 400);
  const pago = json(await patch(id, { pagado: true, metodo_pago: 'transferencia' })).pedido;
  assert.deepEqual([pago.pagado, pago.metodo_pago, pago.estado], [true, 'transferencia', 'pendiente']);
  const impago = json(await patch(id, { pagado: false })).pedido;
  assert.deepEqual([impago.pagado, impago.metodo_pago], [false, null]);
});

test('PATCH de un pedido de otro negocio o inexistente responde 404, y un id inválido 400', async () => {
  const otro = await ayuda.crearNegocio(pool);
  const ajeno = await crearPedido({ negocio_id: otro.negocioId });
  assert.equal((await patch(ajeno, { estado: 'listo' })).statusCode, 404);
  assert.equal((await patch(2147483647, { estado: 'listo' })).statusCode, 404);
  for (const id of ['abc', '99999999999']) assert.equal((await patch(id, { estado: 'listo' })).statusCode, 400);
});

test('GET con abiertos=1 suma los pedidos sin cerrar de cualquier fecha, sin repetir ni traer cerrados de afuera', async () => {
  const propio = await ayuda.crearNegocio(pool);
  const anterior = process.env.ADMIN_NEGOCIO_ID;
  process.env.ADMIN_NEGOCIO_ID = String(propio.negocioId);
  try {
    const nuevo = (fecha_entrega, estado = 'pendiente') => crearPedido({ negocio_id: propio.negocioId, fecha_entrega, estado });
    const viejo = await nuevo('2026-01-01', 'listo');
    await nuevo('2026-01-02', 'entregado');
    const adentro = await nuevo('2028-03-01');
    const cerrado = await nuevo('2028-03-01', 'cancelado');
    const lejano = await nuevo('2029-06-01');
    await nuevo('2029-06-02', 'cancelado');
    const ids = async (extra) => json(await get({ desde: '2028-03-01', hasta: '2028-03-01', ...extra })).pedidos.map((p) => p.id);
    assert.deepEqual(await ids({ abiertos: '1' }), [viejo, adentro, cerrado, lejano]);
    assert.deepEqual(await ids(), [adentro, cerrado]);
  } finally {
    process.env.ADMIN_NEGOCIO_ID = anterior;
  }
});
