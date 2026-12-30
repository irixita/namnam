import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-clientes.js';
import { renderClientes } from '../public/admin/clientes.js';
import { crearCliente, crearNegocio, crearPedido } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];

const soloClientes = (clientes) => async (ruta) =>
  ruta === '/api/admin-clientes' ? { clientes } : { negocio: { nombre: 'Prueba' }, mayoristas: [], solicitudes: [] };

test('admin-clientes sin sesión responde 401; con sesión ordena por cantidad y no cuenta cancelados ni otro negocio', async () => {
  const pool = getPool();
  try {
    const { negocioId } = await crearNegocio(pool);
    const otro = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocioId);
    assert.equal((await handler({ httpMethod: 'GET', headers: {} })).statusCode, 401);

    const pocos = await crearCliente(pool, negocioId, { nombre: 'Ana', telefono: '1' });
    const muchos = await crearCliente(pool, negocioId, { nombre: 'Zoe', telefono: '2' });
    await crearPedido(pool, otro.negocioId);
    for (const estado of ['pendiente', 'cancelado', 'cancelado']) {
      await crearPedido(pool, negocioId, { cliente_id: pocos, estado, creado_en: '2027-01-05T12:00:00Z' });
    }
    for (const dia of ['01', '02', '03']) {
      // 01:00 UTC todavía es el día anterior en Argentina
      await crearPedido(pool, negocioId, { cliente_id: muchos, creado_en: `2027-02-${dia}T01:00:00Z` });
    }

    const res = await handler({ httpMethod: 'GET', headers: { cookie } });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body).clientes, [
      { id: muchos, nombre: 'Zoe', telefono: '2', pedidos: 3, ultimo_pedido: '2027-02-02', frecuente: true, de_confianza: false },
      { id: pocos, nombre: 'Ana', telefono: '1', pedidos: 1, ultimo_pedido: '2027-01-05', frecuente: false, de_confianza: false },
    ]);
  } finally {
    await pool.end();
  }
});

test('la vista de clientes marca a los frecuentes, enlaza a su WhatsApp y muestra los nombres como texto', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  const clientes = [
    { id: 1, nombre: 'Zoe', telefono: '1122334455', pedidos: 3, ultimo_pedido: '2027-02-02', frecuente: true },
    { id: 2, nombre: '<img src=x>', telefono: '1', pedidos: 1, ultimo_pedido: '2027-01-05', frecuente: false },
    { id: 3, nombre: 'Leo', telefono: '2', pedidos: 0, ultimo_pedido: null, frecuente: false },
  ];
  await renderClientes(root, { api: soloClientes(clientes) });
  const [zoe, malo, leo] = root.querySelectorAll('[data-cliente]');
  assert.match(zoe.textContent, /Zoe ⭐.*3 pedidos.*02\/02\/2027/);
  assert.equal(zoe.querySelector('a').href, 'https://wa.me/5491122334455');
  assert.match(malo.textContent, /<img src=x>.*1 pedido /);
  assert.ok(!malo.textContent.includes('⭐'));
  assert.equal(root.querySelector('img'), null);
  assert.match(leo.textContent, /Sin pedidos/);
});

test('sin clientes lo dice', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  await renderClientes(doc.getElementById('root'), { api: soloClientes([]) });
  assert.match(doc.getElementById('root').textContent, /Todavía no hay clientes\./);
});

test('PATCH marca y desmarca de confianza, solo con sesión, datos válidos y clientes propios; los marcados van primero', async () => {
  const pool = getPool();
  try {
    const { negocioId } = await crearNegocio(pool);
    const otro = await crearNegocio(pool);
    process.env.ADMIN_NEGOCIO_ID = String(negocioId);
    const conPedido = await crearCliente(pool, negocioId, { nombre: 'Ana' });
    await crearPedido(pool, negocioId, { cliente_id: conPedido });
    const mayorista = await crearCliente(pool, negocioId, { nombre: 'Zoe' });
    const ajeno = await crearCliente(pool, otro.negocioId);
    const patch = (id, cuerpo, headers = { cookie }) =>
      handler({ httpMethod: 'PATCH', headers, queryStringParameters: { id: String(id) }, body: JSON.stringify(cuerpo) });
    const lista = async () => JSON.parse((await handler({ httpMethod: 'GET', headers: { cookie } })).body).clientes;

    assert.equal((await patch(mayorista, { de_confianza: true }, {})).statusCode, 401);
    for (const malo of [{}, { de_confianza: 'si' }, { nombre: 'x', de_confianza: true }]) {
      assert.equal((await patch(mayorista, malo)).statusCode, 400);
    }
    assert.equal((await patch('abc', { de_confianza: true })).statusCode, 400);
    assert.equal((await patch('99999999999', { de_confianza: true })).statusCode, 400);
    assert.equal((await patch(ajeno, { de_confianza: true })).statusCode, 404);
    assert.ok((await lista()).every((c) => !c.de_confianza));

    const res = await patch(mayorista, { de_confianza: true });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { de_confianza: true });
    assert.deepEqual((await lista()).map((c) => [c.nombre, c.de_confianza]), [['Zoe', true], ['Ana', false]]);
    await patch(mayorista, { de_confianza: false });
    assert.deepEqual((await lista()).map((c) => c.nombre), ['Ana', 'Zoe']);
  } finally {
    await pool.end();
  }
});

test('el botón marca de confianza, lo muestra, y si falla lo dice y permite reintentar', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  const cliente = { id: 7, nombre: 'Zoe', telefono: '1', pedidos: 0, ultimo_pedido: null, frecuente: false, de_confianza: false };
  const enviados = [];
  let falla = null;
  const cambiar = async (...args) => {
    enviados.push(args);
    if (falla) throw falla;
    return args[1];
  };
  await renderClientes(root, { api: soloClientes([cliente]), cambiar });
  const boton = () => root.querySelector('[data-cliente] button');
  const tocar = async () => {
    boton().click();
    assert.equal(boton().disabled, true);
    await new Promise((r) => setImmediate(r));
    assert.equal(boton().disabled, false);
  };
  assert.equal(boton().textContent, 'Marcar de confianza');
  assert.equal(root.querySelector('.confianza').hidden, true);

  falla = new Error('No hay conexión.');
  await tocar();
  assert.equal(root.querySelector('[data-cliente] [role="alert"]').textContent, 'No hay conexión.');
  assert.equal(boton().textContent, 'Marcar de confianza');

  falla = null;
  await tocar();
  assert.deepEqual(enviados.at(-1), ['/api/admin-clientes?id=7', { de_confianza: true }]);
  assert.equal(root.querySelector('[data-cliente] [role="alert"]').textContent, '');
  assert.equal(root.querySelector('.confianza').hidden, false);
  assert.equal(boton().textContent, 'Quitar confianza');
  await tocar();
  assert.deepEqual(enviados.at(-1), ['/api/admin-clientes?id=7', { de_confianza: false }]);
  assert.equal(boton().textContent, 'Marcar de confianza');
});
