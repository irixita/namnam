import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { handler as clientes } from '../netlify/functions/admin-clientes.js';
import { handler as pedidos } from '../netlify/functions/admin-pedidos.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { iniciarPanel } from '../public/admin/panel.js';
import { hoyEnNegocio, sumarDias } from '../public/pedido-reglas.js';
import * as ayuda from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
const FUNCIONES = { '/api/admin-pedidos': pedidos, '/api/admin-clientes': clientes };
const HOY = hoyEnNegocio(new Date());

const pool = getPool();
test.after(() => pool.end());

// El panel de verdad contra las funciones de verdad, con un negocio propio.
async function abrir({ columnas, preparar } = {}) {
  const negocio = await ayuda.crearNegocio(pool, columnas);
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
  const { rows } = await pool.query(
    `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, max_opciones, reparto_opciones, disponible, orden)
     VALUES ($1, $2, 'Torta', 2000, 2, 'independiente', false, 1) RETURNING id`,
    [negocio.negocioId, negocio.categoriaId]
  );
  const torta = rows[0].id;
  await pool.query("INSERT INTO opciones (producto_id, nombre, orden) VALUES ($1, 'Chocolate', 0), ($1, 'Vainilla', 1)", [torta]);
  const extra = await preparar?.({ ...negocio, torta });

  const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost/admin/' });
  const doc = window.document;
  const root = doc.getElementById('root');
  let enCurso = 0;
  const p = { ...negocio, torta, extra, doc, root, window, llamadas: [], confirma: true };
  window.scrollTo = () => {};
  window.confirm = () => p.confirma;
  await iniciarPanel(root, {
    ahora: () => new Date(),
    fetch: async (url, { method = 'GET', body } = {}) => {
      const u = new URL(url, 'http://x');
      p.llamadas.push(method);
      enCurso++;
      try {
        const res = await FUNCIONES[u.pathname]({ httpMethod: method, headers: { cookie }, queryStringParameters: Object.fromEntries(u.searchParams), body });
        return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
      } finally {
        enCurso--;
      }
    },
  });
  const quieto = async () => {
    for (let n = 0; n < 5; n = enCurso ? 0 : n + 1) await new Promise((r) => setTimeout(r, 2));
  };
  p.quieto = quieto;
  p.q = (selector) => doc.querySelector(selector);
  p.tocar = async (que, dentro = root) => {
    const b = que.startsWith('[') ? dentro.querySelector(que) : [...dentro.querySelectorAll('button, a')].find((x) => [x.textContent.trim(), x.getAttribute('aria-label')].includes(que));
    assert.ok(b, `no está "${que}"`);
    b.click();
    await quieto();
  };
  p.escribir = async (nombre, valor) => {
    const control = p.q(`[name="${nombre}"]`);
    assert.ok(control, `no está el campo ${nombre}`);
    control.value = valor;
    for (const tipo of ['input', 'change']) control.dispatchEvent(new window.Event(tipo, { bubbles: true }));
    await quieto();
  };
  p.guardar = async () => {
    p.q('form.ajustes').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    await quieto();
  };
  p.producto = (id) => p.q(`[data-producto="${id}"]`);
  p.error = () => p.q('form.ajustes > [role="alert"]').textContent;
  p.total = () => p.q('.cuenta--total span:last-child').textContent;
  p.guardados = async () =>
    (await pool.query(
      `SELECT p.total::float8 AS total, p.canal_origen, p.pagado, p.metodo_pago, p.tipo_entrega, to_char(p.fecha_entrega, 'YYYY-MM-DD') AS fecha,
         to_char(p.entrega_desde, 'HH24:MI') AS desde, c.nombre, c.telefono FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
       WHERE p.negocio_id = $1 ORDER BY p.id`,
      [negocio.negocioId]
    )).rows;
  await quieto();
  await p.tocar('Cargar pedido');
  return p;
}

test('carga un pedido de alguien nuevo sin teléfono, y avisa lo que falta antes de guardar', async () => {
  const p = await abrir();
  await p.guardar();
  assert.equal(p.error(), 'Falta para quién es.');
  await p.tocar('[data-nuevo]');
  await p.escribir('nombre', 'Mora');
  await p.guardar();
  assert.equal(p.error(), 'Falta elegir qué pidió.');
  await p.tocar('[data-mas]', p.producto(p.productoId));
  await p.tocar('[data-mas]', p.producto(p.productoId));
  assert.equal(p.total(), '$2.000');
  await p.tocar('Envío');
  await p.guardar();
  assert.equal(p.error(), 'Falta la dirección.');
  assert.deepEqual(await p.guardados(), []);
  await p.tocar('Retira');
  await p.tocar('Efectivo');
  await p.escribir('fecha', sumarDias(HOY, 1));
  await p.escribir('hora', '09:00');
  await p.guardar();
  assert.deepEqual(await p.guardados(), [
    { total: 2000, canal_origen: 'administrador', pagado: true, metodo_pago: 'efectivo', tipo_entrega: 'retiro', fecha: sumarDias(HOY, 1), desde: '09:00', nombre: 'Mora', telefono: null },
  ]);
  // Vuelve a la lista, con el pedido puesto y sin nada de WhatsApp.
  assert.match(p.q('[data-recien]').textContent, /Pedido guardado/);
  assert.match(p.q('[data-pedido]').textContent, /Mora.*Cargado a mano.*Pagado con efectivo/s);
  assert.equal(p.root.querySelector('a[href*="wa.me"]'), null);
  await p.tocar('Cerrar este aviso');
  assert.equal(p.q('[data-recien]'), null);
});

test('un cliente conocido trae su dirección y se puede repetir lo último; algo sin stock también', async () => {
  const p = await abrir({
    preparar: async ({ negocioId, torta }) => {
      const id = await ayuda.crearCliente(pool, negocioId, { nombre: 'Rosa Díaz', telefono: '1155550003' });
      await pool.query("INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion) VALUES ($1, 'Casa', 'Mitre 10')", [id]);
      const pedidoId = await ayuda.crearPedido(pool, negocioId, { cliente_id: id });
      const { rows } = await pool.query('INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES ($1, $2, 2, 1) RETURNING id', [pedidoId, torta]);
      await pool.query('INSERT INTO pedido_item_opciones (pedido_item_id, unidad_indice, opcion_id, cantidad) SELECT $1, 1 + orden, id, 1 FROM opciones WHERE producto_id = $2', [rows[0].id, torta]);
    },
  });
  await p.escribir('busca', 'diaz');
  await p.tocar('[data-elegir-cliente]');
  assert.match(p.q('.repetir').textContent, /Su último pedido: 2 × Torta \(1 Chocolate \+ 1 Vainilla\)/);
  await p.tocar('Repetir ese pedido');
  assert.match(p.producto(p.torta).textContent, /Sin stock/);
  assert.equal(p.producto(p.torta).querySelector('.contador__valor').textContent, '2');
  assert.equal(p.total(), '$4.000');
  await p.tocar('Envío');
  assert.equal(p.q('[name="direccion"]').value, 'Mitre 10');
  await p.guardar();
  assert.equal((await p.guardados()).length, 2);
  const link = new URL(p.q('[data-recien] a').href);
  assert.equal(link.origin + link.pathname, 'https://wa.me/5491155550003');
  assert.match(link.searchParams.get('text'), /^¡Hola, Rosa Díaz! Anotamos tu pedido:\n2 × Torta \(1 Chocolate \+ 1 Vainilla\)\n.*\nEnvío a Mitre 10\nTotal: \$4\.000$/);
});

test('a un mayorista le pone su precio, y al cambiar de persona vuelve al común', async () => {
  const p = await abrir({ preparar: ({ negocioId }) => ayuda.crearMayorista(pool, negocioId, { nombre: 'Almacén', descuento_pct: 15 }) });
  await p.tocar('[data-mas]', p.producto(p.productoId));
  assert.equal(p.total(), '$1.000');
  await p.tocar('[data-elegir-cliente]');
  assert.match(p.q('[data-cliente-elegido]').textContent, /Mayorista, 15% menos/);
  assert.equal(p.total(), '$850');
  await p.tocar('Cambiar');
  assert.equal(p.total(), '$1.000');
  await p.tocar('[data-elegir-cliente]');
  await p.guardar();
  assert.equal((await p.guardados())[0].total, 850);
});

test('el mensaje pegado arma el pedido y dice qué falta mirar', async () => {
  const p = await abrir({ preparar: ({ negocioId }) => ayuda.crearCliente(pool, negocioId, { nombre: 'Mora', telefono: '1155550004' }) });
  await p.tocar('Armar el pedido');
  assert.match(p.q('.paso__pegar [role="status"]').textContent, /Pegá el mensaje/);
  await p.escribir('mensaje', 'Hola! soy Mora, quiero 2 tortas de chocolate para mañana con envío, y 3 budines');
  await p.tocar('Armar el pedido');
  const leido = p.q('.paso__pegar [role="status"]').textContent;
  assert.match(leido, /Encontré 2 × Torta\. Falta ver: "3 budines"\./);
  assert.ok(p.q('[data-cliente-elegido]'));
  assert.equal(p.q('[name="fecha"]').value, sumarDias(HOY, 1));
  assert.equal(p.total(), '$4.000');
  await p.escribir('direccion', 'Mitre 10');
  await p.guardar();
  assert.deepEqual((await p.guardados()).map((x) => [x.nombre, x.total, x.tipo_entrega]), [['Mora', 4000, 'envio']]);
});

test('el tachito saca todas las unidades de un producto', async () => {
  const p = await abrir();
  const input = p.producto(p.productoId).querySelector('input');
  const tacho = p.producto(p.productoId).querySelector('[data-tacho]');
  assert.equal(tacho.disabled, true);
  input.value = '10';
  input.dispatchEvent(new p.window.Event('input', { bubbles: true }));
  assert.equal(p.total(), '$10.000');
  tacho.click();
  assert.equal(input.value, '0');
  assert.equal(tacho.disabled, true);
  assert.doesNotMatch(p.q('[data-cuenta]').textContent, /Simple/);
});

test('un teléfono que ya está guardado ofrece a esa persona', async () => {
  const p = await abrir({ preparar: ({ negocioId }) => ayuda.crearCliente(pool, negocioId, { nombre: 'Rosa', telefono: '1155550005' }) });
  await p.tocar('[data-nuevo]');
  await p.escribir('nombre', 'Rosita');
  await p.escribir('telefono', '011 15 5555-0005');
  assert.match(p.q('.paso__quien').textContent, /ya está guardado/);
  await p.tocar('[data-elegir-cliente]');
  assert.match(p.q('[data-cliente-elegido]').textContent, /Rosa/);
});

test('si cambió un precio mientras se cargaba, muestra el nuevo y no guarda hasta confirmar', async () => {
  const p = await abrir();
  await p.tocar('[data-nuevo]');
  await p.escribir('nombre', 'Mora');
  await p.tocar('[data-mas]', p.producto(p.productoId));
  await pool.query('UPDATE productos SET precio = 1200 WHERE id = $1', [p.productoId]);
  await p.guardar();
  assert.match(p.error(), /Cambiaron los precios/);
  assert.equal(p.total(), '$1.200');
  assert.equal(p.q('[name="nombre"]').value, 'Mora');
  assert.deepEqual(await p.guardados(), []);
  await p.guardar();
  assert.equal((await p.guardados())[0].total, 1200);
});

test('un día cerrado se avisa pero se puede; volver pide confirmar si ya hay algo cargado', async () => {
  const manana = sumarDias(HOY, 1);
  const p = await abrir({ preparar: ({ negocioId }) => pool.query('INSERT INTO dias_bloqueados (negocio_id, fecha) VALUES ($1, $2)', [negocioId, manana]) });
  const aviso = [...p.root.querySelectorAll('.ojo')].find((x) => /figura cerrado/.test(x.textContent));
  assert.equal(aviso.hidden, true);
  await p.escribir('fecha', manana);
  assert.equal(aviso.hidden, false);
  await p.tocar('[data-mas]', p.producto(p.productoId));
  p.confirma = false;
  await p.tocar('Volver');
  assert.ok(p.q('form.ajustes'));
  p.confirma = true;
  await p.tocar('Volver');
  assert.equal(p.q('form.ajustes'), null);
  assert.deepEqual(await p.guardados(), []);
});

test('"atrás" en el celular pregunta antes de perder un pedido a medio cargar', async () => {
  const p = await abrir();
  const atras = async () => {
    p.window.history.back();
    await new Promise((r) => setTimeout(r, 25));
    await p.quieto();
  };
  await p.tocar('[data-mas]', p.producto(p.productoId));
  p.confirma = false;
  await atras();
  assert.equal(p.total(), '$1.000');
  p.confirma = true;
  await atras();
  assert.equal(p.q('.pantalla'), null);
  assert.ok(p.q('.cargar-pedido'));
});
