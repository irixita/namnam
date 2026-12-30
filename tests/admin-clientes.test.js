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
      { id: muchos, nombre: 'Zoe', telefono: '2', pedidos: 3, ultimo_pedido: '2027-02-02', frecuente: true },
      { id: pocos, nombre: 'Ana', telefono: '1', pedidos: 1, ultimo_pedido: '2027-01-05', frecuente: false },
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
  await renderClientes(root, { api: async () => ({ clientes }) });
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
  await renderClientes(doc.getElementById('root'), { api: async () => ({ clientes: [] }) });
  assert.match(doc.getElementById('root').textContent, /Todavía no hay clientes\./);
});
