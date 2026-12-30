import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { quitarAcceso } from '../netlify/lib/mayorista.js';
import { calcularTotal, hoyEnNegocio } from '../public/pedido-reglas.js';
import { sumarDias } from '../public/admin/reglas.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { handler as cliente } from '../netlify/functions/cliente.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { conIp, crearMayorista, crearNegocio, ipNueva, telefonoNuevo } from './ayuda.js';

let pool;
before(() => (pool = getPool()));
after(() => pool.end());

const FECHA = sumarDias(hoyEnNegocio(new Date()), 2);
const json = (res) => JSON.parse(res.body);
const ver = (negocioId, cookie = '') =>
  catalogo({ httpMethod: 'GET', headers: { cookie }, queryStringParameters: { negocio_id: String(negocioId) } });

async function pedir(negocio, cuerpo, cookie = '') {
  const res = await pedidos({
    httpMethod: 'POST',
    headers: { ...conIp(ipNueva()), cookie },
    body: JSON.stringify({
      negocio_id: negocio.negocioId,
      tipo_entrega: 'retiro',
      fecha_entrega: FECHA,
      hora_entrega: '09:00',
      items: [{ producto_id: negocio.productoId, cantidad: 1 }],
      ...cuerpo,
    }),
  });
  return { ...res, json: json(res) };
}
const conCuenta = (negocio, m, extra = {}) => pedir(negocio, { como_mayorista: true, ...extra }, m.cookie);
const comun = (negocio, telefono, extra = {}) => pedir(negocio, { cliente_nombre: 'Intruso', cliente_telefono: telefono, ...extra });
const guardado = async (id) => (await pool.query('SELECT * FROM pedidos WHERE id = $1', [id])).rows[0];

test('con sesión ve su precio, el menor si hay promo, y sin descuento por pago', async () => {
  const { negocioId, categoriaId } = await crearNegocio(pool, { descuento_pago_pct: 10, minimo_mayorista: 5000 });
  await pool.query(
    `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, descuento_pct, orden)
     VALUES ($1, $2, 'Promo grande', 1000, 20, 1), ($1, $2, 'Promo chica', 1000, 10, 2)`,
    [negocioId, categoriaId]
  );
  const m = await crearMayorista(pool, negocioId, { nombre: 'Almacén Zoe' });
  const res = await ver(negocioId, m.cookie);
  const datos = json(res);
  assert.deepEqual(datos.mayorista, { nombre: 'Almacén Zoe', minimo: 5000, direcciones: [] });
  assert.deepEqual(datos.categorias[0].productos.map((p) => [p.precio, p.precio_con_descuento]).sort((a, b) => a[1] - b[1]), [
    [1000, 800],
    [1000, 850],
    [1000, 850],
  ]);
  assert.equal(datos.negocio.descuento_pago_pct, 0);
  assert.equal(res.headers['Cache-Control'], 'private, no-store');
});

test('sin sesión, con una sin acceso o de otro negocio, la respuesta es idéntica a la común', async () => {
  const { negocioId } = await crearNegocio(pool, { descuento_pago_pct: 10 });
  const comunRes = await ver(negocioId);
  const datos = json(comunRes);
  assert.equal(datos.mayorista, null);
  assert.equal(datos.negocio.descuento_pago_pct, 10);
  assert.equal(datos.categorias[0].productos[0].precio_con_descuento, 1000);
  assert.equal(comunRes.headers['Cache-Control'], 'private, no-store');

  const otro = await crearNegocio(pool);
  const ajeno = await crearMayorista(pool, otro.negocioId);
  const baja = await crearMayorista(pool, negocioId);
  await quitarAcceso(pool, baja.clienteId);
  for (const cookie of [ajeno.cookie, baja.cookie, 'namnam_mayorista=inventada']) {
    assert.deepEqual(await ver(negocioId, cookie), comunRes);
  }
});

test('guarda el pedido a su nombre y a su precio aunque el cuerpo traiga otro nombre, teléfono o precio', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId, { nombre: 'Almacén Zoe' });
  const res = await conCuenta(negocio, m, {
    cliente_nombre: 'Otro',
    cliente_telefono: telefonoNuevo(),
    items: [{ producto_id: negocio.productoId, cantidad: 2, precio: 1, precio_unitario: 1 }],
  });
  assert.equal(res.statusCode, 201);
  assert.equal(res.json.total, 1700);
  const pedido = await guardado(res.json.pedido_id);
  assert.deepEqual([pedido.cliente_id, pedido.mayorista, Number(pedido.descuento_pago_pct)], [m.clienteId, true, 0]);
  const { rows } = await pool.query(
    'SELECT i.precio_unitario::float8 AS precio, c.nombre FROM pedido_items i, clientes c WHERE i.pedido_id = $1 AND c.id = $2',
    [pedido.id, m.clienteId]
  );
  assert.deepEqual(rows, [{ precio: 850, nombre: 'Almacén Zoe' }]);
});

test('el total coincide con el que calcula la tienda, con promo, con envío y sin descuento por pago', async () => {
  const negocio = await crearNegocio(pool, { descuento_pago_pct: 10, envio_costo: 700, envio_gratis_desde: 5000 });
  await pool.query('UPDATE productos SET precio = 999, descuento_pct = 5 WHERE id = $1', [negocio.productoId]);
  const m = await crearMayorista(pool, negocio.negocioId, { descuento_pct: 12.5 });
  for (const cantidad of [3, 7]) {
    const { negocio: n, categorias } = json(await ver(negocio.negocioId, m.cookie));
    const esperado = calcularTotal({
      items: [{ precioUnitario: categorias[0].productos[0].precio_con_descuento, cantidad }],
      costoEnvio: n.envio_costo,
      envioGratisDesde: n.envio_gratis_desde,
      descuentoPagoPct: n.descuento_pago_pct,
      tipoEntrega: 'envio',
    }).total;
    const res = await conCuenta(negocio, m, {
      tipo_entrega: 'envio',
      direccion: { direccion: 'Mitre 10' },
      items: [{ producto_id: negocio.productoId, cantidad }],
    });
    assert.equal(res.json.total, esperado);
  }
  assert.deepEqual(json(await ver(negocio.negocioId, m.cookie)).mayorista.direcciones.map((d) => d.direccion), ['Mitre 10']);
});

test('sin sesión válida responde 401 con codigo sesion y no guarda nada', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId);
  const ajeno = await crearMayorista(pool, (await crearNegocio(pool)).negocioId);
  await quitarAcceso(pool, m.clienteId);
  for (const quien of [m, ajeno, { cookie: '' }]) {
    const res = await conCuenta(negocio, quien, { cliente_nombre: 'Zoe', cliente_telefono: m.telefono });
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.json, { error: 'Tu sesión se cerró. Ingresá de nuevo para seguir.', codigo: 'sesion' });
  }
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM pedidos WHERE negocio_id = $1', [negocio.negocioId]);
  assert.equal(rows[0].n, 0);
});

test('con la cookie pero sin la marca, el pedido es común', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId);
  const res = await pedir(negocio, { cliente_nombre: 'Ana', cliente_telefono: telefonoNuevo() }, m.cookie);
  assert.equal(res.json.total, 1000);
  assert.equal((await guardado(res.json.pedido_id)).mayorista, false);
});

test('justo en el mínimo entra; un peso menos, no; el envío no cuenta; al público no le afecta', async () => {
  const negocio = await crearNegocio(pool, { minimo_mayorista: 1700, envio_costo: 5000 });
  const m = await crearMayorista(pool, negocio.negocioId);
  const dos = { items: [{ producto_id: negocio.productoId, cantidad: 2 }] };
  assert.equal((await conCuenta(negocio, m, dos)).statusCode, 201);
  await pool.query('UPDATE negocios SET minimo_mayorista = 1701 WHERE id = $1', [negocio.negocioId]);
  for (const entrega of [{}, { tipo_entrega: 'envio', direccion: { direccion: 'Mitre 10' } }]) {
    const res = await conCuenta(negocio, m, { ...dos, ...entrega });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json.error, 'La compra mínima mayorista es de $1.701.');
  }
  assert.equal((await comun(negocio, telefonoNuevo())).statusCode, 201);
});

test('hace 7 pedidos seguidos sin tope por teléfono', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId);
  for (let i = 0; i < 7; i++) assert.equal((await conCuenta(negocio, m)).statusCode, 201);
});

test('un pedido sin ingresar con su teléfono, escrito de tres formas, va a precio común, no suma deuda, no cambia su nombre ni sus direcciones', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId, { nombre: 'Almacén Zoe' });
  for (const telefono of [m.telefono, `0${m.telefono}`, `+54 9 ${m.telefono}`]) {
    const res = await comun(negocio, telefono, { tipo_entrega: 'envio', direccion: { direccion: 'Trampa 666' } });
    assert.equal(res.statusCode, 201);
    assert.equal(res.json.total, 1000);
    assert.equal((await guardado(res.json.pedido_id)).mayorista, false);
  }
  const { mayorista } = json(await ver(negocio.negocioId, m.cookie));
  assert.deepEqual(mayorista, { nombre: 'Almacén Zoe', minimo: null, direcciones: [] });
});

test('sin ingresar no se puede usar una dirección guardada de un mayorista', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId);
  await conCuenta(negocio, m, { tipo_entrega: 'envio', direccion: { direccion: 'Mitre 10' } });
  const [direccion] = json(await ver(negocio.negocioId, m.cookie)).mayorista.direcciones;
  for (const telefono of [m.telefono, `0${m.telefono}`]) {
    assert.equal((await comun(negocio, telefono, { tipo_entrega: 'envio', direccion: { id: direccion.id } })).statusCode, 400);
  }
  assert.equal((await conCuenta(negocio, m, { tipo_entrega: 'envio', direccion: { id: direccion.id } })).statusCode, 201);
});

test('GET /api/cliente contesta igual por el teléfono de un mayorista que por cualquier otro, antes y después de un pedido sin ingresar', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId, { nombre: 'Almacén Zoe' });
  await conCuenta(negocio, m, { tipo_entrega: 'envio', direccion: { direccion: 'Depósito 10' } });
  const buscar = async (telefono) => {
    const res = await cliente({ httpMethod: 'GET', headers: conIp(ipNueva()), queryStringParameters: { negocio_id: String(negocio.negocioId), telefono } });
    return [res.statusCode, json(res).nombre, json(res).direcciones?.map((d) => d.direccion)];
  };
  for (const telefono of [m.telefono, telefonoNuevo()]) {
    for (const escrito of [telefono, `0${telefono}`, `+54 9 ${telefono}`, `15${telefono.slice(2)}`]) {
      assert.deepEqual(await buscar(escrito), [404, undefined, undefined]);
      await comun(negocio, escrito, { tipo_entrega: 'envio', direccion: { direccion: 'Mitre 10' } });
      assert.deepEqual(await buscar(escrito), [200, 'Intruso', ['Mitre 10']]);
    }
  }
});

test('el pedido sin ingresar queda a nombre de quien lo escribió, no del mayorista', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId);
  const { cliente_id: id } = await guardado((await comun(negocio, m.telefono)).json.pedido_id);
  assert.notEqual(id, m.clienteId);
  assert.equal((await pool.query('SELECT nombre FROM clientes WHERE id = $1', [id])).rows[0].nombre, 'Intruso');
});

test('si el total cambió desde que lo vio, rechaza con codigo precio y no guarda; con el total nuevo, entra', async () => {
  const negocio = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocio.negocioId);
  await pool.query('UPDATE mayoristas SET descuento_pct = 5 WHERE cliente_id = $1', [m.clienteId]);
  const res = await conCuenta(negocio, m, { total_visto: 850 });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json.codigo, 'precio');
  assert.equal((await comun(negocio, telefonoNuevo(), { total_visto: 999 })).statusCode, 409);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM pedidos WHERE negocio_id = $1', [negocio.negocioId]);
  assert.equal(rows[0].n, 0);
  assert.equal((await conCuenta(negocio, m, { total_visto: 950 })).statusCode, 201);
});
