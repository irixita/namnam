import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { sesionMayorista } from '../netlify/lib/mayorista.js';
import { handler } from '../netlify/functions/admin-mayoristas.js';
import { handler as ajustes } from '../netlify/functions/admin-ajustes.js';
import { handler as clientes } from '../netlify/functions/admin-clientes.js';
import { handler as pedidos } from '../netlify/functions/admin-pedidos.js';
import { handler as ingreso } from '../netlify/functions/mayorista-ingreso.js';
import { handler as solicitudes } from '../netlify/functions/mayorista-solicitud.js';
import { handler as invitacion } from '../netlify/functions/mayorista-invitacion.js';
import { conIp, crearCliente, crearMayorista, crearNegocio, crearPedido, ipNueva, telefonoNuevo } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
let pool;
before(() => (pool = getPool()));
after(() => pool.end());

const llamar = (fn, httpMethod, { query = {}, cuerpo, headers = { cookie } } = {}) =>
  fn({ httpMethod, headers, queryStringParameters: query, body: cuerpo && JSON.stringify(cuerpo) });
const json = (res) => JSON.parse(res.body);
const listar = async () => json(await llamar(handler, 'GET')).mayoristas;
const registrar = (cuerpo) => llamar(handler, 'POST', { cuerpo });
const cambiar = (id, cuerpo) => llamar(handler, 'PATCH', { query: { id: String(id) }, cuerpo });
const invitar = (id) => llamar(handler, 'POST', { query: { id: String(id), accion: 'invitar' } });

async function negocio(columnas) {
  const n = await crearNegocio(pool, columnas);
  process.env.ADMIN_NEGOCIO_ID = String(n.negocioId);
  return n;
}

test('cada operación sin sesión responde 401, y no toca mayoristas de otro negocio', async () => {
  const otro = await crearNegocio(pool);
  const ajeno = await crearMayorista(pool, otro.negocioId);
  await negocio();
  for (const metodo of ['GET', 'POST', 'PATCH']) {
    assert.equal((await llamar(handler, metodo, { headers: {} })).statusCode, 401);
    assert.equal((await llamar(handler, metodo, { headers: { cookie: ajeno.cookie } })).statusCode, 401);
  }
  assert.equal((await cambiar(ajeno.clienteId, { descuento_pct: 50 })).statusCode, 404);
  assert.equal((await cambiar(ajeno.clienteId, { activo: false })).statusCode, 404);
  assert.equal((await invitar(ajeno.clienteId)).statusCode, 404);
  assert.deepEqual(await listar(), []);
  assert.ok(await sesionMayorista(pool, { headers: { cookie: ajeno.cookie } }, otro.negocioId));
});

test('registrar junta lo que ese teléfono ya tenía, escrito de cualquier forma, y repetirlo da 409', async () => {
  const { negocioId } = await negocio();
  const tel = telefonoNuevo();
  const formas = [`0${tel}`, tel, `15${tel.slice(2)}`];
  for (const telefono of formas) {
    const id = await crearCliente(pool, negocioId, { nombre: 'zoe', telefono });
    const d = await pool.query("INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion) VALUES ($1, 'Casa', $2) RETURNING id", [id, telefono]);
    await crearPedido(pool, negocioId, { cliente_id: id, tipo_entrega: 'envio', direccion_id: d.rows[0].id });
  }
  await crearCliente(pool, negocioId, { nombre: 'Otro', telefono: telefonoNuevo() });
  const res = await registrar({ nombre: ' Almacén Zoe ', telefono: `+54 9 ${tel}`, descuento_pct: 12.5 });
  assert.equal(res.statusCode, 201);
  const { id } = json(res);
  assert.deepEqual(await listar(), [
    {
      id, nombre: 'Almacén Zoe', telefono: `+549${tel}`, descuento_pct: 12.5, activo: true, acceso: 'sin_invitar',
      debe: 0, debe_pedidos: 0, en_camino: 0, en_camino_pedidos: 0,
    },
  ]);
  const suyos = async (tabla) => (await pool.query(`SELECT count(*)::int AS n FROM ${tabla} WHERE cliente_id = $1`, [id])).rows[0].n;
  assert.deepEqual([await suyos('pedidos'), await suyos('direcciones_cliente')], [3, 3]);
  assert.deepEqual(json(await llamar(clientes, 'GET')).clientes.map((c) => c.nombre), ['Otro'], 'no se repite en la lista de clientes');
  const repetido = await registrar({ nombre: 'Otro', telefono: tel, descuento_pct: 5 });
  assert.equal(repetido.statusCode, 409);
  assert.match(json(repetido).error, /ya es de un mayorista/);
  assert.equal((await listar())[0].nombre, 'Almacén Zoe');
});

test('corregir el nombre conserva el acceso; corregir el teléfono lo corta y pide otra invitación', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId);
  const otro = await crearMayorista(pool, negocioId, { nombre: 'Ocupado' });
  const sesion = () => sesionMayorista(pool, { headers: { cookie: m.cookie } }, negocioId);
  const { token } = json(await invitar(m.clienteId));
  const suyo = async () => (await listar()).find((x) => x.id === m.clienteId);

  assert.equal((await cambiar(m.clienteId, { nombre: ' Zoe ', telefono: `0${m.telefono}`, descuento_pct: 20 })).statusCode, 200);
  assert.deepEqual([(await suyo()).nombre, (await suyo()).descuento_pct, (await suyo()).acceso], ['Zoe', 20, 'invitado']);
  assert.ok(await sesion());

  assert.equal((await cambiar(m.clienteId, { nombre: 'No', telefono: otro.telefono })).statusCode, 409);
  assert.equal((await suyo()).nombre, 'Zoe', 'si el teléfono no se puede, no cambia nada');
  for (const malo of [{ nombre: ' ' }, { telefono: '123' }, { nombre: 'x', activo: false }]) {
    assert.equal((await cambiar(m.clienteId, malo)).statusCode, 400);
  }

  const nuevo = telefonoNuevo();
  assert.equal((await cambiar(m.clienteId, { telefono: nuevo })).statusCode, 200);
  assert.deepEqual([(await suyo()).telefono, (await suyo()).acceso], [`+549${nuevo}`, 'sin_invitar']);
  assert.equal(await sesion(), null);
  assert.equal((await invitacion({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ token }) })).statusCode, 410);
});

test('rechaza descuentos, nombres y teléfonos inválidos', async () => {
  await negocio();
  const bien = { nombre: 'Zoe', telefono: telefonoNuevo(), descuento_pct: 15 };
  for (const malo of [
    { descuento_pct: 0 }, { descuento_pct: 100 }, { descuento_pct: -5 }, { descuento_pct: '15' }, { descuento_pct: null },
    { nombre: '  ' }, { nombre: 5 }, { telefono: '' }, { telefono: '12345' }, { telefono: 1122334455 },
  ]) {
    assert.equal((await registrar({ ...bien, ...malo })).statusCode, 400, JSON.stringify(malo));
  }
  assert.deepEqual(await listar(), []);
});

test('invitar, quitar el acceso y volver a darlo', async () => {
  const { negocioId } = await negocio();
  const { id } = json(await registrar({ nombre: 'Zoe', telefono: telefonoNuevo(), descuento_pct: 15 }));
  const acceso = async () => (await listar())[0].acceso;
  const { token } = json(await invitar(id));
  assert.equal(await acceso(), 'invitado');
  const res = await invitacion({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ token, password: 'fideos con tuco' }) });
  assert.equal(await acceso(), 'listo');
  await invitar(id);
  assert.equal(await acceso(), 'listo', 'una invitación nueva no le saca la contraseña que ya tiene');

  assert.equal((await cambiar(id, { activo: false })).statusCode, 200);
  assert.equal(await sesionMayorista(pool, { headers: { cookie: res.headers['Set-Cookie'].split(';')[0] } }, negocioId), null);
  assert.equal((await listar())[0].activo, false);
  assert.equal((await invitar(id)).statusCode, 409);
  await cambiar(id, { activo: true });
  assert.equal(await acceso(), 'sin_invitar');
  assert.equal((await cambiar(id, { descuento_pct: 20 })).statusCode, 200);
  assert.equal((await listar())[0].descuento_pct, 20);
  for (const malo of [{}, { descuento_pct: 100 }, { activo: 'no' }, { otra: 'x' }]) assert.equal((await cambiar(id, malo)).statusCode, 400);
});

test('debe suma lo entregado sin pagar; en camino, lo no entregado; por_cobrar trae esos pedidos y pagarlos baja la deuda', async () => {
  const { negocioId } = await negocio();
  const { clienteId } = await crearMayorista(pool, negocioId);
  const pedido = (total, estado, extra = {}) =>
    crearPedido(pool, negocioId, { cliente_id: clienteId, total, estado, mayorista: true, ...extra });
  const entregado = await pedido(1000, 'entregado', { fecha_entrega: '2028-02-02' });
  const pendiente = await pedido(500, 'pendiente', { fecha_entrega: '2028-02-01' });
  await pedido(300, 'cancelado');
  await pedido(200, 'entregado', { pagado: true, metodo_pago: 'efectivo' });
  await pedido(700, 'entregado', { mayorista: false });
  const saldo = async () => {
    const [{ debe, debe_pedidos, en_camino, en_camino_pedidos }] = await listar();
    return { debe, debe_pedidos, en_camino, en_camino_pedidos };
  };
  assert.deepEqual(await saldo(), { debe: 1000, debe_pedidos: 1, en_camino: 500, en_camino_pedidos: 1 });

  const porCobrar = async () => json(await llamar(pedidos, 'GET', { query: { por_cobrar: String(clienteId) } })).pedidos;
  assert.deepEqual((await porCobrar()).map((p) => [p.id, p.mayorista]), [[pendiente, true], [entregado, true]]);
  await llamar(pedidos, 'PATCH', { query: { id: String(entregado) }, cuerpo: { pagado: true, metodo_pago: 'transferencia' } });
  assert.deepEqual(await saldo(), { debe: 0, debe_pedidos: 0, en_camino: 500, en_camino_pedidos: 1 });
  assert.deepEqual((await porCobrar()).map((p) => p.id), [pendiente]);
  assert.equal((await llamar(pedidos, 'GET', { query: { por_cobrar: 'x' } })).statusCode, 400);
});

test('ordena por lo que deben', async () => {
  const { negocioId } = await negocio();
  await crearMayorista(pool, negocioId, { nombre: 'Ana' });
  const zoe = await crearMayorista(pool, negocioId, { nombre: 'Zoe' });
  await crearPedido(pool, negocioId, { cliente_id: zoe.clienteId, estado: 'entregado', mayorista: true });
  assert.deepEqual((await listar()).map((m) => m.nombre), ['Zoe', 'Ana']);
});

test('Ajustes guarda la compra mínima y el WhatsApp del negocio, los borra con null y rechaza lo inválido', async () => {
  await negocio();
  const guardar = async (cuerpo) => {
    const res = await llamar(ajustes, 'PATCH', { cuerpo });
    return res.statusCode === 200 ? json(res) : res.statusCode;
  };
  const inicial = json(await llamar(ajustes, 'GET'));
  assert.deepEqual([inicial.minimo_mayorista, inicial.telefono], [null, null]);
  assert.equal((await guardar({ minimo_mayorista: 50000 })).minimo_mayorista, 50000);
  assert.equal((await guardar({ telefono: '011 15 2233-4455' })).telefono, '5491122334455');
  const vacio = await guardar({ minimo_mayorista: null, telefono: null });
  assert.deepEqual([vacio.minimo_mayorista, vacio.telefono], [null, null]);
  for (const malo of [{ minimo_mayorista: 0 }, { minimo_mayorista: '5' }, { minimo_mayorista: -1 }, { telefono: '123' }, { telefono: 5 }, { telefono: '' }]) {
    assert.equal(await guardar(malo), 400, JSON.stringify(malo));
  }
});

const pedirAcceso = (cuerpo, headers = conIp(ipNueva())) => llamar(solicitudes, 'POST', { cuerpo, headers });
const pendientes = async () => json(await llamar(handler, 'GET')).solicitudes;

test('pedir acceso no crea ninguna cuenta: queda pendiente hasta que el negocio la autoriza', async () => {
  const { negocioId } = await negocio();
  const telefono = telefonoNuevo();
  assert.equal((await pedirAcceso({ negocio_id: negocioId, nombre: ' Kiosco ', telefono })).statusCode, 200);
  assert.equal((await pedirAcceso({ negocio_id: negocioId, nombre: 'Kiosco Lu', telefono: `+54 9 ${telefono}` })).statusCode, 200);
  const [suya, ...otras] = await pendientes();
  assert.deepEqual([suya.nombre, otras.length], ['Kiosco Lu', 0]);
  assert.deepEqual(await listar(), []);
  const entrar = await llamar(ingreso, 'POST', { cuerpo: { negocio_id: negocioId, telefono, password: '' }, headers: conIp(ipNueva()) });
  assert.equal(entrar.statusCode, 401);

  assert.equal((await registrar({ nombre: suya.nombre, telefono: suya.telefono, descuento_pct: 15 })).statusCode, 201);
  assert.deepEqual(await pendientes(), []);
  assert.deepEqual((await listar()).map((m) => [m.nombre, m.acceso]), [['Kiosco Lu', 'sin_invitar']]);

  // Quien ya es mayorista recibe la misma respuesta, y no queda otra pendiente.
  const repetida = await pedirAcceso({ negocio_id: negocioId, nombre: 'Curioso', telefono });
  assert.deepEqual([repetida.statusCode, json(repetida)], [200, { ok: true }]);
  assert.deepEqual(await pendientes(), []);
});

test('rechazar una solicitud la saca de la lista; la de otro negocio no se toca', async () => {
  const otro = await negocio();
  await pedirAcceso({ negocio_id: otro.negocioId, nombre: 'Ajena', telefono: telefonoNuevo() });
  const [ajena] = await pendientes();
  const { negocioId } = await negocio();
  await pedirAcceso({ negocio_id: negocioId, nombre: 'Propia', telefono: telefonoNuevo() });
  const [propia] = await pendientes();
  const rechazar = (id, resto) => llamar(handler, 'DELETE', { query: { solicitud: String(id) }, ...resto });
  assert.equal((await rechazar(propia.id, { headers: {} })).statusCode, 401);
  assert.equal((await rechazar('x')).statusCode, 400);
  await rechazar(ajena.id);
  await rechazar(propia.id);
  assert.deepEqual(await pendientes(), []);
  process.env.ADMIN_NEGOCIO_ID = String(otro.negocioId);
  assert.equal((await pendientes()).length, 1);
});

test('pedir acceso rechaza datos inválidos y frena a quien insiste', async () => {
  const { negocioId } = await negocio();
  const bien = { negocio_id: negocioId, nombre: 'Kiosco', telefono: telefonoNuevo() };
  for (const mal of [{ nombre: ' ' }, { nombre: 'x'.repeat(81) }, { telefono: '123' }, { telefono: 5 }, { negocio_id: 'x' }]) {
    assert.equal((await pedirAcceso({ ...bien, ...mal })).statusCode, 400, JSON.stringify(mal).slice(0, 40));
  }
  assert.deepEqual(await pendientes(), []);
  const ip = conIp(ipNueva());
  for (let i = 0; i < 5; i++) assert.equal((await pedirAcceso(bien, ip)).statusCode, 200);
  assert.equal((await pedirAcceso(bien, ip)).statusCode, 429);
});

test('un teléfono mal escrito dice cuántos números tiene, y equivocarse no gasta intentos', async () => {
  const negocio = await crearNegocio(pool);
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
  const headers = conIp(ipNueva());
  const pedir = (telefono) => pedirAcceso({ negocio_id: negocio.negocioId, nombre: 'Kiosco', telefono }, headers);
  for (let i = 0; i < 6; i++) {
    const res = await pedir('381 555 123');
    assert.equal(res.statusCode, 400);
    assert.match(json(res).error, /son 10 números en total, y pusiste 9\./);
  }
  assert.match(json(await pedir('0555 123 4567')).error, /Revisá el código de área/);
  for (const [i, telefono] of ['381 15 5551234', '(381) 555-1234', '+54 9 381 555 1234'].entries()) {
    assert.equal((await pedir(telefono)).statusCode, 200, telefono);
    assert.equal((await pendientes()).length, 1, `es la misma persona (${i})`);
  }
});
