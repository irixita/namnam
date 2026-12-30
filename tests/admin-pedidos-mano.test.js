import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-pedidos.js';
import { handler as clientes } from '../netlify/functions/admin-clientes.js';
import { hoyEnNegocio, sumarDias } from '../public/pedido-reglas.js';
import * as ayuda from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
const MANANA = sumarDias(hoyEnNegocio(new Date()), 1);

let pool;
let negocio;
let torta;
let sabores;
test.before(async () => {
  pool = getPool();
  negocio = await ayuda.crearNegocio(pool, { envio_costo: 500 });
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
  const { rows } = await pool.query(
    `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, max_opciones, reparto_opciones)
     VALUES ($1, $2, 'Torta', 2000, 2, 'independiente') RETURNING id`,
    [negocio.negocioId, negocio.categoriaId]
  );
  torta = rows[0].id;
  sabores = (await pool.query("INSERT INTO opciones (producto_id, nombre, orden) VALUES ($1, 'Chocolate', 0), ($1, 'Vainilla', 1) RETURNING id", [torta])).rows.map((r) => r.id);
});
test.after(() => pool.end());

const json = (res) => JSON.parse(res.body);
const get = (funcion, query, headers = { cookie }) => funcion({ httpMethod: 'GET', headers, queryStringParameters: query });
const cargar = async (datos = {}, headers = { cookie }) => {
  const res = await handler({
    httpMethod: 'POST',
    headers,
    body: JSON.stringify({
      cliente: { nombre: 'Mora' },
      items: [{ producto_id: negocio.productoId, cantidad: 2, opciones: {} }],
      tipo_entrega: 'retiro',
      fecha_entrega: MANANA,
      hora_entrega: null,
      metodo_pago: null,
      ...datos,
    }),
  });
  return { status: res.statusCode, ...json(res) };
};
const cuantos = async () => (await pool.query('SELECT count(*)::int AS n FROM pedidos WHERE negocio_id = $1', [negocio.negocioId])).rows[0].n;

test('cargar un pedido sin sesión responde 401 y no guarda nada', async () => {
  const antes = await cuantos();
  assert.equal((await cargar({}, {})).status, 401);
  assert.equal(await cuantos(), antes);
});

test('un pedido a mano, sin teléfono ni horario, queda como los demás y dice que se cargó a mano', async () => {
  const { status, pedido } = await cargar({ metodo_pago: 'efectivo' });
  assert.equal(status, 201);
  assert.deepEqual(
    [pedido.canal_origen, pedido.estado, pedido.fecha_entrega, pedido.entrega_desde, pedido.pagado, pedido.metodo_pago, pedido.total],
    ['administrador', 'pendiente', MANANA, null, true, 'efectivo', 2000]
  );
  assert.deepEqual([pedido.cliente.nombre, pedido.cliente.telefono], ['Mora', null]);
  // Dos personas sin teléfono con el mismo nombre no son la misma.
  const otro = await cargar();
  assert.notEqual(otro.pedido.cliente.id, pedido.cliente.id);
  assert.equal(otro.pedido.pagado, false);
});

test('con horario, envío y sabores; la dirección queda guardada para la próxima', async () => {
  const { status, pedido } = await cargar({
    cliente: { nombre: ' Tomi ', telefono: '11 5555-0001' },
    items: [{ producto_id: torta, cantidad: 2, opciones: [sabores[0], sabores[1]] }],
    tipo_entrega: 'envio',
    direccion: { direccion: 'Mitre 10' },
    hora_entrega: '09:00',
  });
  assert.equal(status, 201);
  assert.deepEqual([pedido.entrega_desde, pedido.direccion, pedido.costo_envio, pedido.total], ['09:00', 'Mitre 10', 500, 4500]);
  assert.deepEqual([pedido.cliente.nombre, pedido.cliente.telefono], ['Tomi', '1155550001']);
  assert.deepEqual(pedido.items[0].opciones, [{ nombre: 'Chocolate', cantidad: 1 }, { nombre: 'Vainilla', cantidad: 1 }]);

  const detalle = json(await get(clientes, { id: String(pedido.cliente.id) }));
  assert.deepEqual(detalle.direcciones, ['Mitre 10']);
  assert.deepEqual(detalle.ultimo_pedido, {
    fecha: MANANA,
    items: [
      {
        producto_id: torta,
        nombre: 'Torta',
        cantidad: 2,
        opciones: [
          { id: sabores[0], nombre: 'Chocolate', cantidad: 1 },
          { id: sabores[1], nombre: 'Vainilla', cantidad: 1 },
        ],
      },
    ],
  });

  // Elegido de la lista, la misma dirección no se repite.
  const segundo = await cargar({ cliente: { id: pedido.cliente.id }, tipo_entrega: 'envio', direccion: { direccion: 'Mitre 10' } });
  assert.equal(segundo.pedido.cliente.id, pedido.cliente.id);
  assert.deepEqual(json(await get(clientes, { id: String(pedido.cliente.id) })).direcciones, ['Mitre 10']);
});

test('un teléfono que ya está guardado, escrito de cualquier forma, no crea a otra persona', async () => {
  const antes = await cuantos();
  await ayuda.crearCliente(pool, negocio.negocioId, { nombre: 'Rosa', telefono: '1155550002' });
  const mayorista = await ayuda.crearMayorista(pool, negocio.negocioId, { nombre: 'Almacén Zoe' });
  const con = (telefono) => cargar({ cliente: { nombre: 'Otra', telefono } });
  const rosa = await con('+54 9 11 5555-0002');
  assert.deepEqual([rosa.status, rosa.error], [409, 'Ese teléfono ya está guardado a nombre de Rosa. Buscalo en tus clientes.']);
  assert.match((await con(`0${mayorista.telefono}`)).error, /Almacén Zoe/);
  assert.equal(await cuantos(), antes);
});

test('a un mayorista se le cobra su precio, sin compra mínima', async () => {
  await pool.query('UPDATE negocios SET minimo_mayorista = 50000, descuento_pago_pct = 10 WHERE id = $1', [negocio.negocioId]);
  const { clienteId } = await ayuda.crearMayorista(pool, negocio.negocioId, { descuento_pct: 15 });
  const { status, pedido } = await cargar({ cliente: { id: clienteId } });
  const comun = await cargar();
  await pool.query('UPDATE negocios SET minimo_mayorista = NULL, descuento_pago_pct = NULL WHERE id = $1', [negocio.negocioId]);
  assert.deepEqual([status, pedido.total, pedido.mayorista], [201, 1700, true]);
  assert.equal(comun.pedido.total, 1800);
  // Sin acceso, vuelve a ser un cliente común.
  await pool.query('UPDATE mayoristas SET activo = false WHERE cliente_id = $1', [clienteId]);
  const { pedido: despues } = await cargar({ cliente: { id: clienteId } });
  assert.deepEqual([despues.total, despues.mayorista], [2000, false]);
});

test('se puede cargar algo sin stock, para hoy, o para un día cerrado; no algo oculto', async () => {
  await pool.query('INSERT INTO dias_bloqueados (negocio_id, fecha) VALUES ($1, $2)', [negocio.negocioId, MANANA]);
  await pool.query('UPDATE negocios SET anticipacion_minutos = 5000 WHERE id = $1', [negocio.negocioId]);
  await pool.query('UPDATE productos SET disponible = false WHERE id = $1', [negocio.productoId]);
  const [manana, hoy] = [await cargar({ hora_entrega: '09:00' }), await cargar({ fecha_entrega: hoyEnNegocio(new Date()) })];
  await pool.query('UPDATE productos SET oculto = true WHERE id = $1', [negocio.productoId]);
  const oculto = await cargar();
  await pool.query('UPDATE productos SET disponible = true, oculto = false WHERE id = $1', [negocio.productoId]);
  await pool.query('UPDATE negocios SET anticipacion_minutos = 0 WHERE id = $1', [negocio.negocioId]);
  await pool.query('DELETE FROM dias_bloqueados WHERE negocio_id = $1', [negocio.negocioId]);
  assert.deepEqual([manana.status, hoy.status, oculto.status], [201, 201, 400]);
});

test('datos que no van se rechazan con un mensaje claro y no guardan nada', async () => {
  const antes = await cuantos();
  const ajeno = await ayuda.crearNegocio(pool);
  const deOtro = await ayuda.crearCliente(pool, ajeno.negocioId);
  const casos = [
    [{ cliente: undefined }, /para quién es/],
    [{ cliente: { nombre: '  ' } }, /para quién es/],
    [{ cliente: { nombre: 'x'.repeat(101) } }, /nombre/],
    [{ cliente: { nombre: 'Mora', telefono: 'abc' } }, /teléfono/],
    [{ cliente: { id: deOtro } }, /cliente/],
    [{ cliente: { id: 'x' } }, /cliente/],
    [{ items: [] }, /qué pidió/],
    [{ items: [{ producto_id: ajeno.productoId, cantidad: 1 }] }, /producto/],
    [{ items: [{ producto_id: torta, cantidad: 1, opciones: [] }] }, /opciones de "Torta"/],
    [{ items: [{ producto_id: negocio.productoId, cantidad: 1000 }] }, /999/],
    [{ tipo_entrega: 'otro' }, /entrega/],
    [{ tipo_entrega: 'envio' }, /dirección/],
    [{ tipo_entrega: 'envio', direccion: { direccion: '  ' } }, /dirección/],
    [{ fecha_entrega: '2027-02-30' }, /día/],
    [{ fecha_entrega: sumarDias(MANANA, -2) }, /día/],
    [{ fecha_entrega: sumarDias(MANANA, 90) }, /día/],
    [{ hora_entrega: '03:00' }, /horario/],
    [{ metodo_pago: 'cheque' }, /pagó/],
  ];
  for (const [datos, mensaje] of casos) {
    const { status, error } = await cargar(datos);
    assert.equal(status, 400, JSON.stringify(datos));
    assert.match(error, mensaje);
  }
  assert.equal((await cargar({ total_visto: 1 })).status, 409);
  assert.equal(await cuantos(), antes);
});

test('lo que hace falta para cargar trae los productos con sus sabores, y a todos los clientes', async () => {
  const rosa = await ayuda.crearCliente(pool, negocio.negocioId, { nombre: 'Rosario', telefono: ayuda.telefonoNuevo() });
  const mayorista = await ayuda.crearMayorista(pool, negocio.negocioId, { nombre: 'Kiosco', descuento_pct: 20 });
  assert.equal((await get(handler, { para_cargar: '1' }, {})).statusCode, 401);
  const datos = json(await get(handler, { para_cargar: '1' }));
  assert.equal(datos.negocio.envio_costo, 500);
  assert.equal(datos.negocio.horarios_atencion.length, 7);
  const productos = datos.categorias.flatMap((c) => c.productos);
  assert.deepEqual(productos.find((p) => p.id === torta).opciones.map((o) => o.nombre), ['Chocolate', 'Vainilla']);
  assert.ok('descuento_pct' in productos[0]);
  const de = (id) => datos.clientes.find((c) => c.id === id);
  assert.deepEqual([de(rosa).nombre, de(rosa).descuento_mayorista, de(rosa).frecuente], ['Rosario', null, false]);
  assert.equal(de(mayorista.clienteId).descuento_mayorista, 20);
});

test('el detalle de un cliente sin pedidos viene vacío; el de otro negocio no aparece', async () => {
  const id = await ayuda.crearCliente(pool, negocio.negocioId);
  assert.deepEqual(json(await get(clientes, { id: String(id) })), { direcciones: [], ultimo_pedido: null });
  const ajeno = await ayuda.crearNegocio(pool);
  assert.equal((await get(clientes, { id: String(await ayuda.crearCliente(pool, ajeno.negocioId)) })).statusCode, 404);
  assert.equal((await get(clientes, { id: 'x' })).statusCode, 400);
});
