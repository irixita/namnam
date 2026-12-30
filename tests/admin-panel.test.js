import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { iniciarPanel } from '../public/admin/panel.js';

// 13/01/2027, 10:00 en Argentina
const ahora = () => new Date('2027-01-13T13:00:00Z');

let id = 0;
const pedido = (datos = {}) => ({
  id: ++id,
  creado_en: '2027-01-12T12:00:00Z',
  fecha_entrega: '2027-01-13',
  entrega_desde: '11:00',
  entrega_hasta: '13:00',
  tipo_entrega: 'retiro',
  direccion: null,
  estado: 'pendiente',
  canal_origen: 'publico',
  pagado: false,
  metodo_pago: null,
  subtotal: 12000,
  costo_envio: 0,
  total: 12000,
  cliente: { id: 1, nombre: 'Mora', telefono: '1122334455', frecuente: false },
  items: [{ producto_id: 1, nombre: 'Torta', cantidad: 2, opciones: [{ nombre: 'Chocolate', cantidad: 2 }] }],
  ...datos,
});

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

// Servidor de mentira: guarda los pedidos y aplica los cambios como el real.
function servidor({ pedidos = [], conSesion = true, password = 'clave' } = {}) {
  const s = { pedidos, conSesion, llamadas: [], fallar: null };
  const json = (status, cuerpo) => ({ ok: status < 400, status, json: async () => cuerpo });
  s.fetch = async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url, 'http://x');
    const cuerpo = body ? JSON.parse(body) : undefined;
    s.llamadas.push({ method, ruta: u.pathname, query: Object.fromEntries(u.searchParams), cuerpo });
    if (s.fallar) {
      const respuesta = await s.fallar({ method, ruta: u.pathname });
      if (respuesta) return json(respuesta.status, respuesta.cuerpo);
    }
    if (u.pathname === '/api/admin-login') {
      if (method === 'DELETE') s.conSesion = false;
      else if (cuerpo.password !== password) return json(401, { error: 'La contraseña no es correcta.' });
      else s.conSesion = true;
      return json(204);
    }
    if (!s.conSesion) return json(401, { error: 'Tenés que ingresar.' });
    if (method === 'PATCH') {
      const i = s.pedidos.findIndex((p) => p.id === Number(u.searchParams.get('id')));
      const { estado_anterior: _, ...cambios } = cuerpo;
      s.pedidos = s.pedidos.with(i, { ...s.pedidos[i], ...cambios });
      return json(200, { pedido: s.pedidos[i] });
    }
    return json(200, { negocio: { nombre: 'Nam Nam' }, pedidos: s.pedidos });
  };
  s.cambios = () => s.llamadas.filter((l) => l.method === 'PATCH');
  return s;
}

async function abrir(s) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost/admin/' });
  const doc = window.document;
  const root = doc.getElementById('root');
  const panel = await iniciarPanel(root, { fetch: s.fetch, ahora });
  const boton = (texto, dentro = root) => [...dentro.querySelectorAll('button, a, summary')].find((b) => b.textContent === texto);
  const tocar = async (texto, dentro) => {
    const b = boton(texto, dentro);
    assert.ok(b, `no está el botón "${texto}"`);
    b.click();
    await flush();
  };
  const tarjeta = (pedidoId) => doc.querySelector(`[data-pedido="${pedidoId}"]`);
  const ingresar = async (password) => {
    doc.querySelector('[name="password"]').value = password;
    doc.querySelector('[data-ingreso]').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    await flush();
  };
  return { window, doc, root, panel, boton, tocar, tarjeta, ingresar };
}

test('sin sesión muestra el ingreso; con la contraseña correcta muestra los pedidos', async () => {
  const p = pedido();
  const { doc, tarjeta, ingresar } = await abrir(servidor({ pedidos: [p], conSesion: false }));
  assert.ok(doc.querySelector('[data-ingreso]'));
  assert.equal(tarjeta(p.id), null);
  await ingresar('clave');
  assert.equal(doc.querySelector('[data-ingreso]'), null);
  assert.ok(tarjeta(p.id));
});

test('una contraseña incorrecta, un 429 y un corte de red muestran su mensaje en español', async () => {
  const s = servidor({ conSesion: false });
  const { doc, ingresar } = await abrir(s);
  const error = () => doc.querySelector('[data-ingreso] [role="alert"]').textContent;
  await ingresar('mala');
  assert.equal(error(), 'La contraseña no es correcta.');
  s.fallar = () => ({ status: 429, cuerpo: { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' } });
  await ingresar('mala');
  assert.match(error(), /Demasiados intentos/);
  s.fallar = () => Promise.reject(new TypeError('fetch failed'));
  await ingresar('clave');
  assert.match(error(), /conexión/);
});

test('pide los pedidos de 30 días atrás a 60 adelante, y los abiertos de cualquier fecha', async () => {
  const s = servidor();
  await abrir(s);
  assert.deepEqual(s.llamadas[0].query, { desde: '2026-12-14', hasta: '2027-03-14', abiertos: '1' });
});

test('la tarjeta muestra franja, productos con opciones, total y pago; un pedido sin franja dice "En el día"', async () => {
  const conFranja = pedido({ cliente: { id: 1, nombre: 'Mora', telefono: '1', frecuente: true } });
  const sinFranja = pedido({
    entrega_desde: null,
    entrega_hasta: null,
    tipo_entrega: 'envio',
    direccion: 'Calle Falsa 123',
    pagado: true,
    metodo_pago: 'transferencia',
  });
  const { tarjeta } = await abrir(servidor({ pedidos: [conFranja, sinFranja] }));
  const texto = tarjeta(conFranja.id).textContent;
  for (const parte of ['Mora', '⭐', '11:00 a 13:00', 'Retira', '2 × Torta', '2 Chocolate', '12.000', 'Pendiente', 'Sin pagar']) {
    assert.ok(texto.includes(parte), parte);
  }
  const otro = tarjeta(sinFranja.id).textContent;
  for (const parte of ['En el día', 'Calle Falsa 123', 'Pagado con transferencia']) assert.ok(otro.includes(parte), parte);
  assert.ok(!otro.includes('⭐'));
});

test('arriba muestra lo que falta preparar hoy, y se actualiza al marcar un pedido listo', async () => {
  const p = pedido({ estado: 'en_preparacion' });
  const manana = pedido({ fecha_entrega: '2027-01-14', items: [{ producto_id: 2, nombre: 'Alfajor', cantidad: 6, opciones: [] }] });
  const { doc, tocar, tarjeta } = await abrir(servidor({ pedidos: [p, manana] }));
  const resumen = () => doc.querySelector('[data-resumen-hoy]').textContent;
  assert.match(resumen(), /2 × Torta.*2 Chocolate/);
  assert.ok(!resumen().includes('Alfajor'));
  assert.match(doc.querySelector('[data-grupo="2027-01-14"]').textContent, /Mañana.*6 × Alfajor/s);
  await tocar('Marcar listo', tarjeta(p.id));
  assert.match(resumen(), /Nada pendiente/);
});

test('un nombre y una dirección con <img onerror> se ven como texto', async () => {
  const malo = '<img src=x onerror=alert(1)>';
  const p = pedido({ tipo_entrega: 'envio', direccion: malo, cliente: { id: 1, nombre: malo, telefono: '1', frecuente: false } });
  const { doc, tarjeta } = await abrir(servidor({ pedidos: [p] }));
  assert.equal(doc.querySelector('img'), null);
  assert.equal(tarjeta(p.id).textContent.split(malo).length - 1, 2);
});

test('un toque en el botón principal manda PATCH con el siguiente estado y actualiza la tarjeta', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { tocar, tarjeta } = await abrir(s);
  await tocar('Empezar a preparar', tarjeta(p.id));
  assert.deepEqual(s.cambios()[0].query, { id: String(p.id) });
  assert.deepEqual(s.cambios()[0].cuerpo, { estado: 'en_preparacion', estado_anterior: 'pendiente' });
  assert.match(tarjeta(p.id).textContent, /En preparación/);
});

test('mientras se guarda un cambio, un segundo toque no manda otro', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { boton, tarjeta } = await abrir(s);
  boton('Empezar a preparar', tarjeta(p.id)).click();
  boton('Empezar a preparar', tarjeta(p.id))?.click();
  await flush();
  assert.equal(s.cambios().length, 1);
});

test('si el PATCH falla, la tarjeta conserva el estado anterior y muestra el error', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { tocar, tarjeta } = await abrir(s);
  s.fallar = ({ method }) => (method === 'PATCH' ? Promise.reject(new TypeError('fetch failed')) : null);
  await tocar('Empezar a preparar', tarjeta(p.id));
  assert.match(tarjeta(p.id).textContent, /Pendiente/);
  assert.match(tarjeta(p.id).querySelector('[role="alert"]').textContent, /conexión/);
  s.fallar = null;
  await tocar('Empezar a preparar', tarjeta(p.id));
  assert.match(tarjeta(p.id).textContent, /En preparación/);
  assert.equal(tarjeta(p.id).querySelector('[role="alert"]'), null);
});

test('si otra persona ya cambió el pedido, muestra cómo quedó y lo explica', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { tocar, tarjeta } = await abrir(s);
  s.fallar = ({ method }) =>
    method === 'PATCH'
      ? { status: 409, cuerpo: { error: 'Otra persona ya cambió este pedido. Fijate cómo quedó.', pedido: { ...p, estado: 'listo' } } }
      : null;
  await tocar('Empezar a preparar', tarjeta(p.id));
  assert.match(tarjeta(p.id).querySelector('[role="alert"]').textContent, /Otra persona/);
  assert.match(tarjeta(p.id).textContent, /Marcar entregado/);
});

test('si la sesión venció al cambiar un estado, vuelve al ingreso', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { doc, tocar, tarjeta } = await abrir(s);
  s.conSesion = false;
  await tocar('Empezar a preparar', tarjeta(p.id));
  assert.ok(doc.querySelector('[data-ingreso]'));
});

test('un pedido listo ofrece avisar por WhatsApp; uno pendiente no', async () => {
  const listo = pedido({ estado: 'listo' });
  const pendiente = pedido();
  const { boton, tarjeta } = await abrir(servidor({ pedidos: [listo, pendiente] }));
  const link = boton('Avisar por WhatsApp', tarjeta(listo.id));
  assert.match(link.href, /^https:\/\/wa\.me\/5491122334455\?text=Hola%20Mora/);
  assert.match(decodeURIComponent(link.href), /Nam Nam/);
  assert.equal(boton('Avisar por WhatsApp', tarjeta(pendiente.id)), undefined);
});

test('marcar pagado pide elegir efectivo o transferencia, y se puede deshacer', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { tocar, tarjeta } = await abrir(s);
  await tocar('Marcar pagado', tarjeta(p.id));
  assert.equal(s.cambios().length, 0);
  await tocar('Efectivo', tarjeta(p.id));
  assert.deepEqual(s.cambios()[0].cuerpo, { pagado: true, metodo_pago: 'efectivo' });
  assert.match(tarjeta(p.id).textContent, /Pagado con efectivo/);
  await tocar('Marcar como no pagado', tarjeta(p.id));
  assert.deepEqual(s.cambios()[1].cuerpo, { pagado: false });
});

test('cancelar pide confirmación antes de mandar el PATCH', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { window, tocar, tarjeta } = await abrir(s);
  const preguntas = [];
  window.confirm = (texto) => (preguntas.push(texto), preguntas.length > 1);
  await tocar('Cancelar pedido', tarjeta(p.id));
  assert.equal(s.cambios().length, 0);
  await tocar('Cancelar pedido', tarjeta(p.id));
  assert.match(preguntas[0], /Mora/);
  assert.equal(s.cambios()[0].cuerpo.estado, 'cancelado');
});

test('se puede corregir un estado eligiendo cualquier otro', async () => {
  const p = pedido({ estado: 'entregado' });
  const s = servidor({ pedidos: [p] });
  const { tocar, tarjeta } = await abrir(s);
  await tocar('Volver a Listo', tarjeta(p.id));
  assert.deepEqual(s.cambios()[0].cuerpo, { estado: 'listo', estado_anterior: 'entregado' });
});

test('sin pedidos muestra "Todavía no hay pedidos."', async () => {
  const { root } = await abrir(servidor());
  assert.match(root.textContent, /Todavía no hay pedidos\./);
});

test('si la primera carga falla, ofrece reintentar', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  s.fallar = () => ({ status: 500, cuerpo: { error: 'error interno' } });
  const { root, tocar, tarjeta } = await abrir(s);
  assert.match(root.textContent, /No pudimos cargar/);
  s.fallar = null;
  await tocar('Reintentar');
  assert.ok(tarjeta(p.id));
});

test('recargar trae los pedidos nuevos sin cerrar el menú abierto; si falla, conserva la lista y lo avisa', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { root, panel, tarjeta } = await abrir(s);
  tarjeta(p.id).querySelector('[data-menu]').open = true;
  const nuevo = pedido();
  s.pedidos = [p, nuevo];
  await panel.recargar();
  assert.ok(tarjeta(nuevo.id));
  assert.equal(tarjeta(p.id).querySelector('[data-menu]').open, true);
  s.fallar = () => Promise.reject(new TypeError('fetch failed'));
  await panel.recargar();
  assert.ok(tarjeta(nuevo.id));
  assert.match(root.querySelector('[data-aviso]').textContent, /No pudimos actualizar/);
});

test('recargar con un cambio en curso no muestra el estado viejo', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { boton, panel, tarjeta } = await abrir(s);
  let soltar;
  s.fallar = ({ method }) => (method === 'PATCH' ? new Promise((r) => (soltar = () => r(null))) : null);
  boton('Empezar a preparar', tarjeta(p.id)).click();
  const recarga = panel.recargar();
  await flush();
  soltar();
  await recarga;
  await flush();
  assert.match(tarjeta(p.id).textContent, /En preparación/);
});

test('al volver a mirar la pantalla se actualiza sola', async () => {
  const s = servidor();
  const { window, doc, tarjeta } = await abrir(s);
  const nuevo = pedido();
  s.pedidos = [nuevo];
  Object.defineProperty(doc, 'visibilityState', { value: 'visible', configurable: true });
  doc.dispatchEvent(new window.Event('visibilitychange'));
  await flush();
  assert.ok(tarjeta(nuevo.id));
});

test('la cuenta se abre arriba con la opción de cerrar sesión, y se cierra al tocar afuera o con Escape', async () => {
  const { window, doc } = await abrir(servidor());
  const cuenta = doc.querySelector('.encabezado details');
  assert.equal(cuenta.open, false);
  assert.equal(cuenta.querySelector('summary').getAttribute('aria-label'), 'Tu cuenta');
  assert.equal(doc.querySelector('.encabezado button').textContent, 'Cerrar sesión');
  const toque = (nodo) => nodo.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  cuenta.open = true;
  toque(cuenta.querySelector('button'));
  assert.equal(cuenta.open, true);
  toque(doc.querySelector('main'));
  assert.equal(cuenta.open, false);
  cuenta.open = true;
  cuenta.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(cuenta.open, false);
});

test('Cerrar sesión vuelve al ingreso', async () => {
  const s = servidor();
  const { doc, tocar } = await abrir(s);
  await tocar('Cerrar sesión');
  assert.equal(s.llamadas.at(-1).method, 'DELETE');
  assert.ok(doc.querySelector('[data-ingreso]'));
});

test('una recarga de fondo no borra el error de un cambio que falló; el próximo intento sí', async () => {
  const p = pedido();
  const s = servidor({ pedidos: [p] });
  const { boton, panel, tarjeta, tocar } = await abrir(s);
  const alerta = () => tarjeta(p.id).querySelector('[role="alert"]');
  s.fallar = ({ method }) => (method === 'PATCH' ? Promise.reject(new TypeError('fetch failed')) : null);
  const recarga = panel.recargar();
  boton('Empezar a preparar', tarjeta(p.id)).click();
  await recarga;
  await flush();
  assert.match(alerta().textContent, /conexión/);
  await panel.recargar();
  assert.match(alerta().textContent, /conexión/);
  s.fallar = null;
  await tocar('Empezar a preparar', tarjeta(p.id));
  assert.equal(alerta(), null);
});
