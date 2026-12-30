import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { generateVAPIDKeys } from 'web-push';
import { getPool } from '../db/client.js';
import { avisarPedidoNuevo } from '../netlify/lib/avisos.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-avisos.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { crearNavegador } from '../public/admin/avisos.js';
import { iniciarPanel } from '../public/admin/panel.js';
import { crearNegocio } from './ayuda.js';

const claves = generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = claves.publicKey;
process.env.VAPID_PRIVATE_KEY = claves.privateKey;
process.env.URL = 'https://ejemplo.test';
process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];

let pool;
test.before(() => (pool = getPool()));
test.after(() => pool.end());

const llamar = (httpMethod, body, headers = { cookie }) => handler({ httpMethod, headers, body: JSON.stringify(body) });
const suscripcion = (endpoint = `https://push.test/${randomUUID()}`) => ({
  endpoint,
  // Una clave pública P-256 válida y un secreto de 16 bytes, como los que da el navegador.
  keys: { p256dh: claves.publicKey, auth: 'AAAAAAAAAAAAAAAAAAAAAA' },
});
async function negocioNuevo(cantidad = 0) {
  const negocio = await crearNegocio(pool);
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
  const suscripciones = [];
  for (let i = 0; i < cantidad; i++) {
    suscripciones.push(suscripcion());
    assert.equal((await llamar('POST', suscripciones[i])).statusCode, 204);
  }
  return { ...negocio, endpoints: suscripciones.map((s) => s.endpoint) };
}
const guardadas = async (negocioId) =>
  (await pool.query('SELECT endpoint FROM suscripciones_push WHERE negocio_id = $1 ORDER BY id', [negocioId])).rows.map((r) => r.endpoint);
const datos = { pedidoId: 7, clienteNombre: 'Mora', cuando: '15/01/2027, de 11:00 a 13:00 hs', total: 12000 };

test('avisarPedidoNuevo manda el aviso a todas las suscripciones del negocio y borra las vencidas (410)', async () => {
  const otro = await negocioNuevo(1);
  const { negocioId, endpoints } = await negocioNuevo(3);
  const enviados = [];
  await avisarPedidoNuevo(pool, negocioId, datos, {
    enviar: async (destino, mensaje) => {
      enviados.push(destino.endpoint);
      const { titulo, cuerpo, pedido_id: pedidoId } = JSON.parse(mensaje);
      assert.equal(titulo, 'Pedido nuevo');
      assert.match(cuerpo, /Mora.*15\/01\/2027.*12\.000/s);
      assert.equal(pedidoId, 7);
      if (destino.endpoint === endpoints[1]) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (destino.endpoint === endpoints[2]) throw Object.assign(new Error('caído'), { statusCode: 503 });
    },
  });
  assert.deepEqual(enviados.sort(), [...endpoints].sort());
  assert.deepEqual(await guardadas(negocioId), [endpoints[0], endpoints[2]]);
  assert.equal((await guardadas(otro.negocioId)).length, 1);
});

test('avisarPedidoNuevo no lanza si el envío o la base fallan, y termina a tiempo si el envío nunca responde', async () => {
  const { negocioId, endpoints } = await negocioNuevo(1);
  const inicio = Date.now();
  await avisarPedidoNuevo(pool, negocioId, datos, { enviar: () => new Promise(() => {}), timeoutMs: 50 });
  assert.ok(Date.now() - inicio < 1000);
  await avisarPedidoNuevo(pool, negocioId, datos, {
    enviar: () => {
      throw new Error('fallo inmediato');
    },
  });
  assert.deepEqual(await guardadas(negocioId), endpoints);
  await avisarPedidoNuevo({ query: async () => Promise.reject(new Error('sin base')) }, negocioId, datos, {});
});

test('al cambiar la contraseña dejan de recibir avisos los dispositivos anteriores', async () => {
  const { negocioId } = await negocioNuevo(1);
  const anterior = process.env.ADMIN_PASSWORD;
  let enviados = 0;
  const enviar = async () => void enviados++;
  try {
    process.env.ADMIN_PASSWORD = 'otra clave';
    await avisarPedidoNuevo(pool, negocioId, datos, { enviar });
    assert.equal(enviados, 0);
  } finally {
    process.env.ADMIN_PASSWORD = anterior;
  }
  await avisarPedidoNuevo(pool, negocioId, datos, { enviar });
  assert.equal(enviados, 1);
});

test('sin claves configuradas no manda nada y admin-avisos lo informa', async () => {
  const { negocioId } = await negocioNuevo(1);
  delete process.env.VAPID_PRIVATE_KEY;
  try {
    await avisarPedidoNuevo(pool, negocioId, datos, { enviar: () => assert.fail('no debía enviar') });
    assert.deepEqual(JSON.parse((await llamar('GET')).body), { clave_publica: null });
  } finally {
    process.env.VAPID_PRIVATE_KEY = claves.privateKey;
  }
  assert.deepEqual(JSON.parse((await llamar('GET')).body), { clave_publica: claves.publicKey });
});

test('POST /api/pedidos intenta avisar, y responde 201 con el pedido guardado aunque el aviso falle', async () => {
  const { negocioId, productoId } = await negocioNuevo();
  let intentos = 0;
  const servicio = createServer((socket) => {
    intentos++;
    socket.destroy();
  });
  await new Promise((r) => servicio.listen(0, '127.0.0.1', r));
  try {
    await llamar('POST', suscripcion(`https://127.0.0.1:${servicio.address().port}/aviso`));
    const res = await pedidos({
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
    assert.equal(res.statusCode, 201);
    assert.equal(intentos, 1);
    const { rows } = await pool.query('SELECT id FROM pedidos WHERE negocio_id = $1', [negocioId]);
    assert.deepEqual(rows, [{ id: JSON.parse(res.body).pedido_id }]);
  } finally {
    servicio.close();
  }
});

test('admin-avisos sin sesión responde 401; suscribir dos veces el mismo dispositivo deja una sola fila; DELETE la borra', async () => {
  const { negocioId } = await negocioNuevo();
  const s = suscripcion();
  for (const metodo of ['GET', 'POST', 'DELETE']) assert.equal((await llamar(metodo, s, {})).statusCode, 401);
  await llamar('POST', s);
  await llamar('POST', s);
  assert.deepEqual(await guardadas(negocioId), [s.endpoint]);
  assert.equal((await llamar('DELETE', { endpoint: s.endpoint })).statusCode, 204);
  assert.deepEqual(await guardadas(negocioId), []);
});

test('admin-avisos rechaza con 400 una suscripción incompleta o que no es https', async () => {
  await negocioNuevo();
  const { keys } = suscripcion();
  for (const malo of [{}, { endpoint: 'http://push.test/1', keys }, { endpoint: 'nada', keys }, { endpoint: 'https://push.test/1' }]) {
    assert.equal((await llamar('POST', malo)).statusCode, 400, JSON.stringify(malo));
  }
});

// --- Panel ---

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

async function abrirPanel({ clave = 'clave-publica', visible = 'visible', responder = () => null, ...navegador } = {}) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost/admin/' });
  const doc = window.document;
  Object.defineProperty(doc, 'visibilityState', { get: () => estado.visible });
  const estado = { visible, llamadas: [], alLlegar: null, campanas: 0, permiso: 'default', suscripcion: null };
  const fetch = async (ruta, { method = 'GET', body } = {}) => {
    estado.llamadas.push({ ruta, method, body: body && JSON.parse(body) });
    const especial = responder({ ruta, method });
    if (especial) return { ok: false, status: especial, json: async () => ({ error: 'no' }) };
    const cuerpo = ruta === '/api/admin-avisos' ? { clave_publica: clave } : { negocio: { nombre: 'N' }, pedidos: [] };
    return { ok: true, status: method === 'GET' ? 200 : 204, json: async () => cuerpo };
  };
  const base = {
    soporta: () => true,
    faltaInstalar: () => false,
    // Como un navegador real: recuerda el permiso y la suscripción.
    permiso: () => estado.permiso,
    pedirPermiso: async () => (estado.permiso = 'granted'),
    suscripcion: async () => estado.suscripcion,
    suscribir: async () => (estado.suscripcion = { endpoint: 'https://push.test/x', keys: {} }),
    desuscribir: async () => {},
    alLlegarAviso: (fn) => (estado.alLlegar = fn),
    sonar: async () => {
      estado.campanas++;
    },
    sonidoHabilitado: () => true,
  };
  await iniciarPanel(doc.getElementById('root'), {
    fetch,
    ahora: () => new Date('2027-01-13T13:00:00Z'),
    navegador: { ...base, ...navegador },
  });
  await flush();
  return {
    estado,
    doc,
    cargas: () => estado.llamadas.filter((l) => l.ruta.startsWith('/api/admin-pedidos')).length,
    texto: () => doc.querySelector('[data-avisos]').textContent,
    boton: (t) => [...doc.querySelectorAll('button')].find((b) => b.textContent === t),
  };
}

test('activar los avisos pide permiso, guarda la suscripción y quita el cartel', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { estado, boton, texto, cargas } = await abrirPanel();
  boton('Activar avisos con sonido').click();
  await flush();
  const envio = estado.llamadas.find((l) => l.ruta === '/api/admin-avisos' && l.method === 'POST');
  assert.equal(envio.body.endpoint, 'https://push.test/x');
  assert.equal(texto(), '');
  assert.equal(boton('Activar avisos con sonido'), undefined);
  const antes = cargas();
  t.mock.timers.tick(180000);
  await flush();
  assert.equal(cargas(), antes, 'con avisos activos no consulta por las dudas');
});

test('si no se acepta el permiso o la suscripción falla, el botón sigue disponible', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const ignorado = await abrirPanel({ pedirPermiso: async () => 'default' });
  ignorado.boton('Activar avisos con sonido').click();
  await flush();
  assert.equal(ignorado.boton('Activar avisos con sonido').disabled, false);
  const fallido = await abrirPanel({ suscribir: async () => Promise.reject(new Error('sin servicio')) });
  t.mock.method(console, 'error', () => {});
  fallido.boton('Activar avisos con sonido').click();
  await flush();
  assert.match(fallido.texto(), /No se pudieron activar/);
  assert.equal(fallido.boton('Activar avisos con sonido').disabled, false);
});

test('sin permiso, el panel recarga cada 60 segundos solo mientras está visible', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { estado, texto, cargas } = await abrirPanel({ permiso: () => 'denied' });
  assert.match(texto(), /bloqueados.*cada minuto/s);
  assert.equal(cargas(), 1);
  t.mock.timers.tick(60000);
  await flush();
  assert.equal(cargas(), 2);
  estado.visible = 'hidden';
  t.mock.timers.tick(300000);
  await flush();
  assert.equal(cargas(), 2);
});

test('al salir se dejan de recibir avisos en ese dispositivo y se corta la recarga', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let desuscripta = false;
  const { estado, boton, cargas } = await abrirPanel({
    permiso: () => 'granted',
    suscripcion: async () => ({ endpoint: 'https://push.test/x', keys: {} }),
    desuscribir: async () => void (desuscripta = true),
  });
  boton('Cerrar sesión').click();
  await flush();
  assert.equal(desuscripta, true);
  assert.ok(estado.llamadas.some((l) => l.ruta === '/api/admin-avisos' && l.method === 'DELETE' && l.body.endpoint === 'https://push.test/x'));
  const antes = cargas();
  t.mock.timers.tick(180000);
  await flush();
  assert.equal(cargas(), antes);
});

test('el dispositivo deja de recibir avisos aunque el servidor falle al salir, y también si la sesión venció', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.mock.method(console, 'error', () => {});
  const activo = (extra) => {
    const quitadas = [];
    return {
      quitadas,
      permiso: () => 'granted',
      suscripcion: async () => ({ endpoint: 'https://push.test/x', keys: {} }),
      desuscribir: async () => void quitadas.push(1),
      ...extra,
    };
  };
  for (const status of [500, 401]) {
    const caso = activo({ responder: ({ ruta, method }) => (ruta === '/api/admin-avisos' && method === 'DELETE' ? status : null) });
    const { doc, boton } = await abrirPanel(caso);
    boton('Cerrar sesión').click();
    await flush();
    assert.ok(caso.quitadas.length >= 1, `con ${status}`);
    assert.ok(doc.querySelector('[data-ingreso]'));
  }
  const vencida = activo({ responder: () => 401 });
  const { doc } = await abrirPanel(vencida);
  assert.ok(doc.querySelector('[data-ingreso]'));
  assert.equal(vencida.quitadas.length, 1);
});

test('en iPhone sin instalar explica cómo agregarlo; sin claves del servidor avisa que falta configurar', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const iphone = await abrirPanel({ soporta: () => false, faltaInstalar: () => true });
  assert.match(iphone.texto(), /Agregar a inicio/);
  const sinClaves = await abrirPanel({ clave: null });
  assert.match(sinClaves.texto(), /configurados/);
  assert.equal(sinClaves.boton('Activar avisos con sonido'), undefined);
});

test('cuando llega un aviso con el panel abierto, suena y recarga la lista', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { estado, cargas } = await abrirPanel({
    permiso: () => 'granted',
    suscripcion: async () => ({ endpoint: 'https://push.test/x', keys: {} }),
  });
  const antes = cargas();
  estado.alLlegar(true);
  await flush();
  assert.equal(estado.campanas, 1);
  assert.equal(cargas(), antes + 1);
  // Con varios paneles abiertos suena uno solo; los demás se actualizan.
  estado.alLlegar(false);
  await flush();
  assert.equal(estado.campanas, 1);
  assert.equal(cargas(), antes + 2);
});

test('el sonido se prueba desde Ajustes; en el resto solo se avisa si falta tocar la pantalla', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const activos = { permiso: () => 'granted', suscripcion: async () => ({ endpoint: 'https://push.test/x', keys: {} }) };
  const listo = await abrirPanel(activos);
  assert.equal(listo.texto(), '');
  assert.equal(listo.boton('Probar sonido'), undefined);
  listo.boton('Ajustes').click();
  await flush();
  listo.boton('Probar sonido').click();
  assert.equal(listo.estado.campanas, 1);
  assert.match(listo.doc.querySelector('main').textContent, /volumen multimedia/);

  const recien = await abrirPanel({ ...activos, sonidoHabilitado: () => false });
  assert.match(recien.texto(), /Tocá la pantalla/);
  recien.doc.body.click();
  assert.equal(recien.texto(), '');
});

// Una página que ya se tocó: el navegador le permite usar el audio.
function paginaConAudio({ visible, tardaMs = 0 }) {
  const tonos = [];
  const parametro = () => ({ setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} });
  const nodo = (extra) => ({ connect: (otro) => otro, ...extra });
  class AudioContext {
    currentTime = 0;
    resume = () => new Promise((listo) => setTimeout(listo, tardaMs));
    close = async () => {};
    createOscillator = () => nodo({ frequency: {}, start: (t) => tonos.push(t), stop: () => {} });
    createGain = () => nodo({ gain: parametro() });
  }
  const window = { navigator: {}, document: { visibilityState: visible ? 'visible' : 'hidden' }, AudioContext };
  return { tonos, sonar: crearNavegador(window).sonar };
}

test('el panel suena también con la pantalla bloqueada, y ahí insiste más', async () => {
  const aLaVista = paginaConAudio({ visible: true });
  const bloqueada = paginaConAudio({ visible: false });
  await Promise.all([aLaVista.sonar(), bloqueada.sonar()]);
  assert.equal(aLaVista.tonos.length, 4);
  assert.equal(bloqueada.tonos.length, 12);
});

test('si el navegador recién libera el audio más tarde, ya no suena', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { tonos, sonar } = paginaConAudio({ visible: true, tardaMs: 60000 });
  const fin = sonar();
  t.mock.timers.tick(60000);
  await fin;
  assert.deepEqual(tonos, []);
});

test('de varios paneles abiertos suena uno solo: el que está a la vista, si hay', async () => {
  let recibir;
  const mensajes = [];
  const panel = (nombre, visibilityState) => ({ url: 'https://x/admin/', visibilityState, postMessage: (m) => mensajes.push([nombre, m.suena]) });
  let ventanas = [panel('a', 'hidden'), panel('b', 'visible')];
  const self = {
    addEventListener: (tipo, fn) => tipo === 'push' && (recibir = fn),
    registration: { showNotification: async () => {} },
    clients: { matchAll: async () => ventanas },
  };
  vm.runInNewContext(readFileSync(new URL('../public/admin/sw.js', import.meta.url), 'utf8'), { self, URL });
  const llegar = () => new Promise((listo) => recibir({ data: null, waitUntil: (p) => p.then(listo) }));
  await llegar();
  assert.deepEqual(mensajes.splice(0), [['a', false], ['b', true]]);
  ventanas = [panel('a', 'hidden'), panel('b', 'hidden')];
  await llegar();
  assert.deepEqual(mensajes, [['a', true], ['b', false]]);
});

test('el service worker muestra la notificación, avisa a los paneles abiertos y al tocarla abre el panel', async () => {
  const oyentes = {};
  const mostradas = [];
  const mensajes = [];
  const abiertas = [];
  let ventanas = [{ url: 'https://x/admin/', postMessage: (m) => mensajes.push(m), focus: async () => abiertas.push('foco') }];
  const self = {
    addEventListener: (tipo, fn) => (oyentes[tipo] = fn),
    skipWaiting: () => {},
    registration: { showNotification: async (titulo, opciones) => mostradas.push([titulo, opciones.body, opciones.tag]) },
    clients: { claim: async () => {}, matchAll: async () => ventanas, openWindow: async (u) => abiertas.push(u) },
  };
  vm.runInNewContext(readFileSync(new URL('../public/admin/sw.js', import.meta.url), 'utf8'), { self, URL });
  const disparar = async (tipo, evento) => {
    let espera;
    oyentes[tipo]({ waitUntil: (p) => (espera = p), ...evento });
    await espera;
  };
  await disparar('push', { data: { json: () => ({ titulo: 'Pedido nuevo', cuerpo: 'Mora', pedido_id: 7 }) } });
  assert.deepEqual(mostradas, [['Pedido nuevo', 'Mora', 'pedido-7']]);
  assert.equal(mensajes.length, 1);
  await disparar('push', { data: null });
  assert.equal(mostradas[1][0], 'Pedido nuevo');

  const notification = { close: () => {} };
  const tienda = { url: 'https://x/', postMessage: () => assert.fail('no es el panel'), focus: async () => abiertas.push('tienda') };
  ventanas = [tienda, ...ventanas];
  await disparar('notificationclick', { notification });
  ventanas = [tienda];
  await disparar('push', { data: null });
  await disparar('notificationclick', { notification });
  assert.deepEqual(abiertas, ['foco', '/admin/']);
});
