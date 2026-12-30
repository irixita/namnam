import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { crearInvitacion, quitarAcceso } from '../netlify/lib/mayorista.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { handler as ingreso } from '../netlify/functions/mayorista-ingreso.js';
import { handler as invitacion } from '../netlify/functions/mayorista-invitacion.js';
import { handler as solicitud } from '../netlify/functions/mayorista-solicitud.js';
import { handler as pedidos } from '../netlify/functions/pedidos.js';
import { sumarDias } from '../public/admin/reglas.js';
import { iniciarInvitacion } from '../public/mayorista/invitacion.js';
import { hoyEnNegocio } from '../public/pedido-reglas.js';
import { iniciarTienda } from '../public/tienda.js';
import { conIp, crearMayorista, crearNegocio, ipNueva } from './ayuda.js';

let pool;
before(() => (pool = getPool()));
after(() => pool.end());

const CLAVE = 'fideos con tuco';
const FECHA = sumarDias(hoyEnNegocio(new Date()), 2);
const FUNCIONES = {
  '/api/catalogo': catalogo,
  '/api/mayorista-ingreso': ingreso,
  '/api/mayorista-invitacion': invitacion,
  '/api/mayorista-solicitud': solicitud,
  '/api/pedidos': pedidos,
};

// Un navegador contra las funciones reales: guarda la cookie como lo haría uno.
function navegador(archivo) {
  const { window } = new JSDOM(readFileSync(new URL(`../public/${archivo}`, import.meta.url)), { url: 'https://tienda.test/' });
  const n = { window, doc: window.document, cookie: '', sinRed: false, llamadas: [], enCurso: 0 };
  const ip = ipNueva();
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url, 'https://tienda.test');
    n.llamadas.push({ method, ruta: u.pathname, cuerpo: body && JSON.parse(body) });
    if (n.sinRed) throw new TypeError('sin red');
    n.enCurso++;
    try {
      const res = await FUNCIONES[u.pathname]({
        httpMethod: method,
        headers: { ...conIp(ip), cookie: n.cookie },
        queryStringParameters: Object.fromEntries(u.searchParams),
        body,
      });
      if (res.headers['Set-Cookie']) n.cookie = res.headers['Set-Cookie'].split(';')[0];
      return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
    } finally {
      n.enCurso--;
    }
  };
  n.quieto = async () => {
    for (let tranquilo = 0; tranquilo < 5; tranquilo = n.enCurso ? 0 : tranquilo + 1) await new Promise((r) => setTimeout(r, 2));
  };
  n.q = (selector) => n.doc.querySelector(selector);
  n.tocar = async (texto) => {
    const b = [...n.doc.querySelectorAll('button')].find((x) => x.textContent === texto);
    assert.ok(b, `no está el botón "${texto}"`);
    b.click();
    await n.quieto();
  };
  n.escribir = async (nombre, valor) => {
    const campo = n.q(`[name="${nombre}"]`);
    campo.value = valor;
    for (const tipo of ['input', 'change']) campo.dispatchEvent(new window.Event(tipo, { bubbles: true }));
    await n.quieto();
  };
  n.texto = () => n.doc.body.textContent;
  return n;
}

async function escenario({ columnas, ...datos } = {}) {
  const negocio = await crearNegocio(pool, columnas);
  const m = await crearMayorista(pool, negocio.negocioId, { nombre: 'Almacén Zoe', ...datos });
  const token = await crearInvitacion(pool, m.clienteId);
  await invitacion({ httpMethod: 'POST', headers: conIp(ipNueva()), body: JSON.stringify({ token, password: CLAVE }) });
  const n = navegador('index.html');
  n.window.history.replaceState(null, '', '/tienda/');
  const abrir = (instalador, extra) => iniciarTienda(n.doc, { negocioId: negocio.negocioId, instalador, ...extra });
  const ingresar = async (password = CLAVE) => {
    if (!n.q('[data-ingreso]')) await n.tocar('Ingresar como mayorista');
    await n.escribir('ingreso_telefono', m.telefono);
    await n.escribir('ingreso_password', password);
    await n.tocar('Ingresar');
  };
  const total = () => n.q('[data-total]').textContent;
  return { ...n, n, negocio, m, abrir, ingresar, total };
}

test('ingresar mal muestra el error y conserva el teléfono; sin conexión lo dice; bien, cierra y muestra sus precios', async () => {
  const { n, m, abrir, ingresar } = await escenario();
  await abrir();
  assert.doesNotMatch(n.texto(), /Precios mayoristas/);
  await ingresar('otra cosa');
  assert.match(n.q('[data-ingreso] [role="alert"]').textContent, /no son correctos/);
  assert.equal(n.q('[name="ingreso_telefono"]').value, m.telefono);
  n.sinRed = true;
  await n.tocar('Ingresar');
  assert.match(n.q('[data-ingreso] [role="alert"]').textContent, /No hay conexión/);
  n.sinRed = false;
  await ingresar();
  assert.equal(n.q('[data-ingreso]'), null);
  assert.match(n.q('[data-cartel]').textContent, /Precios mayoristas · Almacén Zoe/);
  assert.equal(n.q('.card__precio-ahora').textContent, '$850');
  assert.doesNotMatch(n.texto(), /Ingresar como mayorista/);
});

test('ingresar con productos en el carrito los pasa al precio mayorista; salir los vuelve al común', async () => {
  const { n, abrir, ingresar, total } = await escenario();
  await abrir();
  await n.tocar('+');
  await n.tocar('+');
  assert.equal(n.doc.querySelectorAll('[data-item]').length, 1);
  assert.equal(total(), '$2.000');
  await ingresar();
  assert.equal(total(), '$1.700');
  await n.tocar('Salir');
  assert.equal(total(), '$2.000');
  assert.match(n.texto(), /Ingresar como mayorista/);
  assert.equal(n.q('.card__precio').textContent, '$1.000');
});

test('un producto que se quedó sin stock sale del carrito con aviso', async () => {
  const { n, negocio, abrir, ingresar } = await escenario();
  await abrir();
  await n.tocar('+');
  await pool.query('UPDATE productos SET disponible = false WHERE id = $1', [negocio.productoId]);
  await ingresar();
  assert.equal(n.q('[data-item]'), null);
  assert.match(n.q('[data-aviso-tienda]').textContent, /ya no está disponible: Simple\./);
});

test('el pedido mayorista no pide datos personales, ofrece sus direcciones y manda como_mayorista sin precio', async () => {
  const { n, m, abrir, ingresar } = await escenario();
  await abrir();
  await n.tocar('+');
  await ingresar();
  await n.tocar('Confirmar pedido');
  assert.equal(n.q('.carrito-form [name="nombre"]'), null);
  assert.equal(n.q('.carrito-form [name="telefono"]'), null);
  assert.match(n.q('.carrito-form').textContent, /Almacén Zoe/);
  await n.escribir('fecha', FECHA);
  await n.escribir('hora', '09:00');
  await n.escribir('tipo_entrega', 'envio');
  await n.escribir('direccion', 'Mitre 10');
  await n.tocar('Enviar pedido');
  assert.match(n.q('[data-confirmacion]').textContent, /Total: \$850/);
  const { cuerpo } = n.llamadas.findLast((l) => l.ruta === '/api/pedidos');
  assert.equal(cuerpo.como_mayorista, true);
  assert.equal('cliente_nombre' in cuerpo || 'cliente_telefono' in cuerpo, false);
  assert.equal(cuerpo.total_visto, 850);
  assert.doesNotMatch(JSON.stringify(cuerpo), /precio/);
  const { rows } = await pool.query('SELECT mayorista FROM pedidos WHERE cliente_id = $1', [m.clienteId]);
  assert.deepEqual(rows, [{ mayorista: true }]);

  await abrir();
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  assert.equal(n.q('[data-direccion-guardada]').textContent, 'Dirección: Mitre 10');
});

test('los datos recordados en el celular no se mezclan con la cuenta del mayorista', async () => {
  const { n, abrir, ingresar } = await escenario();
  await abrir();
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  const telefono = `11${Math.floor(1e7 + Math.random() * 8e7)}`;
  const entrega = { fecha: FECHA, hora: '09:00', tipo_entrega: 'envio' };
  for (const [k, v] of Object.entries({ nombre: 'Ana', telefono, ...entrega, direccion: 'San Juan 5' })) await n.escribir(k, v);
  await n.tocar('Enviar pedido');
  await n.tocar('Hacer otro pedido');
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  assert.equal(n.q('[name="telefono"]').value, telefono);
  await ingresar();
  assert.equal(n.q('[data-recordado]'), null);
  assert.equal(n.q('[name="direccion"]').value, '', 'la dirección personal no pasa a la cuenta');
  for (const [k, v] of Object.entries({ ...entrega, direccion: 'Mitre 10' })) await n.escribir(k, v);
  await n.tocar('Enviar pedido');
  assert.ok(n.q('[data-confirmacion]'), n.q('[data-checkout-error]')?.textContent);
  await n.tocar('Hacer otro pedido');
  await n.tocar('Salir');
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  assert.deepEqual(['nombre', 'telefono', 'direccion'].map((c) => n.q(`[name="${c}"]`).value), ['Ana', telefono, 'San Juan 5']);
});

test('bajo el mínimo no deja enviar y dice cuánto falta; al llegar, deja; al público no le aparece', async () => {
  const { n, abrir, ingresar } = await escenario({ columnas: { minimo_mayorista: 1700 } });
  await abrir();
  await n.tocar('+');
  assert.equal(n.q('[data-minimo]'), null);
  await ingresar();
  assert.equal(n.q('[data-minimo]').textContent, 'Te faltan $850 para la compra mínima de $1.700.');
  await n.tocar('Confirmar pedido');
  await n.escribir('fecha', FECHA);
  await n.escribir('hora', '09:00');
  assert.equal(n.q('[data-submit]').disabled, true);
  n.q('[data-item] [data-mas]').click();
  assert.equal(n.q('[data-product] input').value, '2', 'la tarjeta acompaña');
  assert.equal(n.q('[data-minimo]'), null);
  assert.equal(n.q('[data-submit]').disabled, false);
});

test('si la sesión se cerró, abre el ingreso, conserva lo cargado, y después de ingresar se puede enviar', async () => {
  const { n, m, negocio, abrir, ingresar, total } = await escenario();
  await abrir();
  await ingresar();
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  for (const [k, v] of Object.entries({ fecha: FECHA, hora: '09:00', tipo_entrega: 'envio', direccion: 'Mitre 10' })) await n.escribir(k, v);
  await pool.query('DELETE FROM mayorista_sesiones WHERE cliente_id = $1', [m.clienteId]);
  await n.tocar('Enviar pedido');
  assert.ok(n.q('[data-ingreso]'));
  assert.match(n.q('[data-hoja]').textContent, /Tu sesión se cerró/);
  await ingresar();
  assert.equal(n.q('[data-ingreso]'), null);
  assert.deepEqual(['fecha', 'hora', 'tipo_entrega', 'direccion'].map((c) => n.q(`[name="${c}"]`).value), [FECHA, '09:00', 'envio', 'Mitre 10']);
  assert.equal(total(), '$850');
  await n.tocar('Enviar pedido');
  assert.ok(n.q('[data-confirmacion]'));
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM pedidos WHERE negocio_id = $1', [negocio.negocioId]);
  assert.equal(rows[0].n, 1);
});

test('si cambió el descuento con la tienda abierta, muestra el total nuevo y pide confirmar otra vez', async () => {
  const { n, m, abrir, ingresar, total } = await escenario({ columnas: { minimo_mayorista: 100 } });
  await abrir();
  await ingresar();
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  await n.escribir('fecha', FECHA);
  await n.escribir('hora', '09:00');
  await pool.query('UPDATE mayoristas SET descuento_pct = 5 WHERE cliente_id = $1', [m.clienteId]);
  await n.tocar('Enviar pedido');
  assert.equal(n.q('[data-confirmacion]'), null);
  assert.match(n.q('[data-checkout-error]').textContent, /Cambiaron los precios/);
  assert.equal(total(), '$950');
  assert.equal(n.q('[name="hora"]').value, '09:00');
  await n.tocar('Enviar pedido');
  assert.match(n.q('[data-confirmacion]').textContent, /Total: \$950/);
});

test('con el acceso quitado, salir lo devuelve a la tienda común con su carrito', async () => {
  const { n, m, abrir, ingresar, total } = await escenario();
  await abrir();
  await ingresar();
  await n.tocar('+');
  await quitarAcceso(pool, m.clienteId);
  await n.tocar('Salir');
  assert.equal(total(), '$1.000');
});

async function abrirInvitacion(token) {
  const n = navegador('mayorista/index.html');
  let listo = 0;
  await iniciarInvitacion(n.q('#invitacion'), { token, onListo: () => listo++ });
  return Object.assign(n, { listo: () => listo });
}

test('la invitación saluda, avisa si las contraseñas no coinciden o son cortas sin llamar al servidor, y crea la contraseña', async () => {
  const { negocioId } = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocioId, { nombre: '<b>Zoe</b>' });
  const n = await abrirInvitacion(await crearInvitacion(pool, m.clienteId));
  assert.match(n.texto(), /Hola, <b>Zoe<\/b>/);
  const intentar = async (a, b) => {
    await n.escribir('password', a);
    await n.escribir('repetida', b);
    await n.tocar('Crear contraseña');
    return n.q('[role="alert"]').textContent;
  };
  const antes = n.llamadas.length;
  assert.match(await intentar('corta', 'corta'), /8 caracteres/);
  assert.match(await intentar(CLAVE, `${CLAVE}!`), /no coinciden/);
  assert.equal(n.llamadas.length, antes);
  n.sinRed = true;
  assert.match(await intentar(CLAVE, CLAVE), /No hay conexión/);
  n.sinRed = false;
  assert.equal(await intentar(CLAVE, CLAVE), '');
  assert.equal(n.listo(), 1);
  assert.match(n.cookie, /^namnam_mayorista=./);
});

test('una invitación que ya no sirve lo dice y no muestra el formulario; sin conexión deja reintentar', async () => {
  for (const [token, texto] of [['inventada', /ya no sirve/]]) {
    const n = await abrirInvitacion(token);
    assert.match(n.texto(), texto);
    assert.equal(n.q('form'), null);
  }
  const { negocioId } = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocioId);
  const n = navegador('mayorista/index.html');
  n.sinRed = true;
  await iniciarInvitacion(n.q('#invitacion'), { token: await crearInvitacion(pool, m.clienteId), onListo() {} });
  assert.match(n.texto(), /No hay conexión/);
  n.sinRed = false;
  await n.tocar('Reintentar');
  assert.ok(n.q('form'));
});

const manifiesto = (n) => n.q('link[rel="manifest"]')?.getAttribute('href');

test('solo a un mayorista se le ofrece instalar la tienda; al salir deja de ofrecerse', async () => {
  const { n, abrir, ingresar, total } = await escenario();
  await abrir({ comoApp: () => false, modo: () => 'boton', alCambiar() {} });
  assert.equal(manifiesto(n), undefined);
  assert.doesNotMatch(n.texto(), /Instalar/);
  await n.tocar('+');
  let subio = 0;
  n.q('[data-cartel]').scrollIntoView = () => subio++;
  await ingresar();
  assert.equal(subio, 1, 'el ingreso está al pie: hay que subir para ver el cartel');
  assert.equal(manifiesto(n), '/tienda/manifest.webmanifest');
  assert.equal(n.window.location.pathname, '/tienda/');
  assert.match(n.q('[data-instalar]').textContent, /Instalar la app/);
  assert.equal(total(), '$850');
  await n.tocar('Salir');
  assert.equal(manifiesto(n), undefined);
  assert.doesNotMatch(n.texto(), /Instalar/);
});

test('la app instalada abre el ingreso si no hay sesión; con sesión va directo a los precios', async () => {
  const { n, abrir, ingresar } = await escenario();
  const app = { comoApp: () => true, modo: () => null, alCambiar() {} };
  await abrir(app);
  assert.ok(n.q('[data-ingreso]'));
  await ingresar();
  await abrir(app);
  assert.equal(n.q('[data-ingreso]'), null);
  assert.match(n.q('[data-cartel]').textContent, /Precios mayoristas/);
});

const ponerProducto = (negocio, columna, valor) => pool.query(`UPDATE productos SET ${columna} = $2 WHERE id = $1`, [negocio.productoId, valor]);

test('quien ingresó como mayorista tiene el enlace para bajar su lista; los demás no', async () => {
  const { n, abrir, ingresar, negocio } = await escenario();
  await abrir();
  assert.equal(n.q('a[download]'), null);
  await ingresar();
  assert.equal(n.q('#cartel-mayorista a[download]').getAttribute('href'), `/api/mayorista-lista?negocio_id=${negocio.negocioId}`);
});

test('si el dueño marca sin stock con la tienda abierta, al tocar Agregar se entera, lo saca del carrito y lo avisa', async () => {
  const { n, negocio, abrir } = await escenario();
  await abrir(null, { revisarCada: 0 });
  await ponerProducto(negocio, 'disponible', false);
  await n.tocar('+');
  assert.equal(n.q('[data-total]'), null);
  assert.match(n.q('.card__no-disponible').textContent, /No disponible/);
  assert.match(n.q('#aviso-tienda').textContent, /Quitamos del carrito lo que ya no está disponible/);

  // El cartel queda a la vista un rato y se va al seguir usando la tienda.
  n.doc.body.click();
  assert.notEqual(n.q('#aviso-tienda').textContent, '');
  const real = Date.now;
  Date.now = () => real() + 6000;
  try {
    n.doc.body.click();
  } finally {
    Date.now = real;
  }
  assert.equal(n.q('#aviso-tienda').textContent, '');
  await n.quieto();

  // Vuelve a venderlo: se entera al volver a mirar la página.
  await ponerProducto(negocio, 'disponible', true);
  Object.defineProperty(n.doc, 'visibilityState', { value: 'visible' });
  n.doc.dispatchEvent(new n.window.Event('visibilitychange'));
  await n.quieto();
  assert.equal(n.q('.card__no-disponible'), null);
});

test('la tienda abierta avisa si cambió un precio, y no redibuja ni consulta de más si no cambió nada', async () => {
  const { n, negocio, abrir, total } = await escenario();
  await abrir(null, { revisarCada: 0 });
  await n.tocar('+');
  const tarjeta = n.q('[data-product]');
  n.doc.body.click();
  await n.quieto();
  assert.equal(n.q('[data-product]'), tarjeta);
  await ponerProducto(negocio, 'precio', 1200);
  n.doc.body.click();
  await n.quieto();
  assert.equal(total(), '$1.200');
  assert.match(n.q('#aviso-tienda').textContent, /Cambiaron los precios/);

  const otra = await escenario();
  await otra.abrir();
  const antes = otra.n.llamadas.length;
  await otra.n.tocar('+');
  assert.equal(otra.n.llamadas.length, antes, 'recién cargada no hace falta');
});

test('si se envía un pedido con algo que quedó sin stock, se rechaza, se saca del carrito y se avisa', async () => {
  const { n, negocio, abrir } = await escenario();
  await abrir();
  await n.tocar('+');
  await n.tocar('Confirmar pedido');
  await n.escribir('nombre', 'Mora');
  await n.escribir('telefono', '3815550000');
  await n.escribir('fecha', FECHA);
  await n.escribir('hora', '09:00');
  await ponerProducto(negocio, 'disponible', false);
  n.q('[data-submit]').click();
  await n.quieto();
  assert.equal(n.q('[data-confirmacion]'), null);
  assert.equal(n.q('[data-total]'), null);
  assert.match(n.q('#aviso-tienda').textContent, /ya no está disponible/);
});

test('la tienda común no nombra a los mayoristas ni ofrece ingresar', async () => {
  const { n, abrir } = await escenario();
  n.window.history.replaceState(null, '', '/');
  await abrir({ comoApp: () => false, modo: () => 'boton', alCambiar() {} });
  assert.equal(n.window.location.pathname, '/');
  assert.doesNotMatch(n.texto(), /mayorista/i);
  assert.equal(n.q('#pie').children.length, 0);
});

test('en el link de mayoristas se puede ingresar, o pedir el acceso sin ver ningún precio', async () => {
  const { negocio, m } = await escenario();
  const n = navegador('mayorista/index.html');
  let listo = 0;
  const abrir = (pedir) => iniciarInvitacion(n.q('#invitacion'), { token: '', negocioId: negocio.negocioId, pedir, onListo: () => listo++ });
  await abrir(false);
  await n.escribir('ingreso_telefono', m.telefono);
  await n.escribir('ingreso_password', CLAVE);
  await n.tocar('Ingresar');
  assert.equal(listo, 1);
  await n.tocar('Todavía no tengo cuenta');
  assert.ok(n.q('[name="nombre"]'));
  await n.tocar('Ya tengo cuenta');
  assert.ok(n.q('[data-ingreso]'));

  n.cookie = '';
  await abrir(true);
  await n.escribir('nombre', 'Kiosco Lu');
  await n.escribir('telefono', '123');
  await n.tocar('Pedir acceso');
  assert.match(n.q('[role="alert"]').textContent, /código de área/);
  assert.equal(n.q('[name="nombre"]').value, 'Kiosco Lu');
  await n.escribir('telefono', '1155550001');
  await n.tocar('Pedir acceso');
  assert.match(n.texto(), /Recibimos tu pedido/);
  assert.equal(n.cookie, '');
  assert.equal(listo, 1);
});

test('"atrás" en el celular cierra el ingreso y el pedido abierto, sin salir de la tienda', async () => {
  const { n, abrir, ingresar } = await escenario();
  const atras = async () => {
    n.window.history.back();
    await new Promise((r) => setTimeout(r, 25));
  };
  await abrir();
  await n.tocar('Ingresar como mayorista');
  await atras();
  assert.equal(n.q('[data-ingreso]'), null);
  await ingresar();
  n.q('[data-mas]').click();
  await n.tocar('Confirmar pedido');
  assert.ok(n.q('.carrito-form'));
  await atras();
  assert.equal(n.q('.carrito-form'), null);
  assert.ok(n.q('[data-item]'), 'el carrito sigue');
  // Vaciar el carrito con el pedido abierto también lo cierra.
  await n.tocar('Confirmar pedido');
  n.q('[data-remove]').click();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(n.window.history.state, null);
});
