import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { verInvitacion } from '../netlify/lib/mayorista.js';
import { handler as ajustes } from '../netlify/functions/admin-ajustes.js';
import { handler as clientes } from '../netlify/functions/admin-clientes.js';
import { handler as login } from '../netlify/functions/admin-login.js';
import { handler as mayoristas } from '../netlify/functions/admin-mayoristas.js';
import { handler as pedidos } from '../netlify/functions/admin-pedidos.js';
import { iniciarPanel } from '../public/admin/panel.js';
import { linkInvitacion } from '../public/admin/reglas.js';
import { crearMayorista, crearNegocio, crearPedido, telefonoNuevo } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
let pool;
before(() => (pool = getPool()));
after(() => pool.end());

const FUNCIONES = {
  '/api/admin-ajustes': ajustes,
  '/api/admin-clientes': clientes,
  '/api/admin-login': login,
  '/api/admin-mayoristas': mayoristas,
  '/api/admin-pedidos': pedidos,
};

// La pantalla contra las funciones reales: lo único de mentira es la red.
async function abrir(vista) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'https://tienda.test/admin/' });
  const doc = window.document;
  const root = doc.getElementById('root');
  const s = { sinRed: false, enCurso: 0, confirma: true, antes: null };
  window.confirm = () => s.confirma;
  const fetch = async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url, 'https://tienda.test');
    if (s.sinRed || (await s.antes?.(method, u))) throw new Error('sin red');
    s.enCurso++;
    try {
      const res = await FUNCIONES[u.pathname]({
        httpMethod: method,
        headers: { cookie },
        queryStringParameters: Object.fromEntries(u.searchParams),
        body,
      });
      return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
    } finally {
      s.enCurso--;
    }
  };
  const quieto = async () => {
    for (let tranquilo = 0; tranquilo < 5; tranquilo = s.enCurso ? 0 : tranquilo + 1) await new Promise((r) => setTimeout(r, 2));
  };
  const panel = await iniciarPanel(root, { fetch, ahora: () => new Date() });
  const boton = (texto, dentro = root) =>
    [...dentro.querySelectorAll('button, a, summary')].find((b) => b.textContent === texto && !b.closest('[hidden]'));
  const tocar = async (texto, dentro) => {
    const b = boton(texto, dentro);
    assert.ok(b, `no está el botón "${texto}"`);
    b.click();
    await quieto();
  };
  const escribir = (nombre, valor, dentro = root) => {
    const campo = dentro.querySelector(`[name="${nombre}"]`);
    campo.value = valor;
    campo.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  await tocar(vista);
  return { window, s, root, panel, boton, tocar, escribir, quieto, fila: (id) => root.querySelector(`[data-mayorista="${id}"]`) };
}

async function negocio(columnas) {
  const n = await crearNegocio(pool, columnas);
  process.env.ADMIN_NEGOCIO_ID = String(n.negocioId);
  return n;
}

test('muestra cada mayorista con su descuento, lo que debe y lo que va en camino; el nombre va como texto', async () => {
  const { negocioId } = await negocio();
  const zoe = await crearMayorista(pool, negocioId, { nombre: '<img src=x>', descuento_pct: 12.5 });
  const ana = await crearMayorista(pool, negocioId, { nombre: 'Ana' });
  for (const total of [1000, 1500]) await crearPedido(pool, negocioId, { cliente_id: zoe.clienteId, total, estado: 'entregado', mayorista: true });
  await crearPedido(pool, negocioId, { cliente_id: zoe.clienteId, total: 700, mayorista: true });
  const { root, fila, boton } = await abrir('Clientes');
  assert.match(fila(zoe.clienteId).textContent, /<img src=x>.*12,5%.*Debe \$2\.500 · 2 pedidos entregados sin pagar.*En camino \$700/);
  assert.equal(root.querySelector('img'), null);
  assert.match(fila(ana.clienteId).textContent, /No debe nada/);
  assert.doesNotMatch(fila(ana.clienteId).textContent, /En camino/);
  assert.equal(boton('Ver pedidos', fila(ana.clienteId)), undefined);
  assert.match(root.textContent, /Todavía no hay clientes\./);
});

test('sin mayoristas lo explica y ofrece agregar', async () => {
  await negocio();
  const { root, boton } = await abrir('Clientes');
  assert.match(root.textContent, /Todavía no registraste mayoristas/);
  assert.ok(boton('Agregar mayorista'));
});

test('agregar muestra el error del servidor sin borrar lo escrito, y al guardar aparece en la lista', async () => {
  const { negocioId } = await negocio();
  const otro = await crearMayorista(pool, negocioId, { nombre: 'Ana' });
  const { root, tocar, escribir, boton, panel, quieto } = await abrir('Clientes');
  const alta = () => root.querySelector('[data-agregar]');
  await tocar('Agregar mayorista');
  escribir('nombre', 'Almacén Zoe', alta());
  escribir('telefono', otro.telefono, alta());
  escribir('descuento_pct', '15', alta());

  // Un pedido que entra mientras escribe no debe borrarle el formulario.
  await panel.recargar();
  await quieto();
  await tocar('Guardar mayorista');
  assert.match(root.querySelector('[data-agregar] [role="alert"]').textContent, /ya es de un mayorista/);
  assert.equal(alta().querySelector('[name="nombre"]').value, 'Almacén Zoe');

  escribir('telefono', telefonoNuevo(), alta());
  await tocar('Guardar mayorista');
  assert.deepEqual([...root.querySelectorAll('[data-mayorista] strong')].map((n) => n.textContent), ['Almacén Zoe', 'Ana']);
  assert.ok(boton('Agregar mayorista'), 'el formulario se cierra');
  assert.equal(alta().querySelector('[name="nombre"]').value, '');
});

test('crear invitación muestra el botón de WhatsApp con el link después de #, y no se borra solo', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId, { nombre: 'Zoe' });
  const { tocar, boton, fila, panel, quieto } = await abrir('Clientes');
  assert.match(fila(m.clienteId).textContent, /Falta mandarle la invitación/);
  await tocar('Crear invitación', fila(m.clienteId));
  await panel.recargar();
  await quieto();
  const link = new URL(boton('Mandar por WhatsApp', fila(m.clienteId)).href);
  assert.equal(link.origin + link.pathname, `https://wa.me/549${m.telefono}`);
  const mensaje = link.searchParams.get('text');
  const [, token] = mensaje.match(/https:\/\/tienda\.test\/mayorista\/#([\w-]{43})\. /);
  assert.equal(await verInvitacion(pool, token), 'Zoe');
  assert.match(fila(m.clienteId).textContent, /Todavía no creó su contraseña/);
});

test('linkInvitacion: el mensaje completo', () => {
  const link = linkInvitacion({ nombre: 'Zoe', telefono: '1122334455' }, 'Nam Nam', 'https://x.test', 'abc');
  assert.equal(
    new URL(link).searchParams.get('text'),
    'Hola Zoe! Te invito a ver los precios mayoristas de Nam Nam. Creá tu contraseña acá: https://x.test/mayorista/#abc. El link sirve una sola vez y vence en 7 días.'
  );
});

test('quitar acceso pide confirmación; después ofrece dar acceso de nuevo', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId);
  const { s, tocar, boton, fila } = await abrir('Clientes');
  const activo = async () => (await pool.query('SELECT activo FROM mayoristas WHERE cliente_id = $1', [m.clienteId])).rows[0].activo;
  s.confirma = false;
  await tocar('Quitar acceso', fila(m.clienteId));
  assert.equal(await activo(), true);
  s.confirma = true;
  await tocar('Quitar acceso', fila(m.clienteId));
  assert.equal(await activo(), false);
  assert.match(fila(m.clienteId).textContent, /Sin acceso/);
  assert.equal(boton('Crear invitación', fila(m.clienteId)), undefined);
  await tocar('Volver a darle acceso', fila(m.clienteId));
  assert.equal(await activo(), true);
  assert.ok(boton('Crear invitación', fila(m.clienteId)));
});

test('cambia el descuento; si no hay conexión lo dice y conserva lo escrito', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId);
  const { s, tocar, escribir, fila } = await abrir('Clientes');
  escribir('descuento_pct', '20', fila(m.clienteId));
  s.sinRed = true;
  await tocar('Guardar cambios', fila(m.clienteId));
  assert.match(fila(m.clienteId).querySelector('[role="alert"]').textContent, /No hay conexión/);
  assert.equal(fila(m.clienteId).querySelector('[name="descuento_pct"]').value, '20');
  s.sinRed = false;
  escribir('nombre', 'Corregido', fila(m.clienteId));
  await tocar('Guardar cambios', fila(m.clienteId));
  assert.match(fila(m.clienteId).textContent, /Corregido.*20% menos/);
});

test('ver pedidos lista los que faltan cobrar y al marcar pagado se actualiza lo que debe', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId);
  const [viejo] = [
    await crearPedido(pool, negocioId, { cliente_id: m.clienteId, total: 1000, estado: 'entregado', mayorista: true, fecha_entrega: '2026-01-05' }),
    await crearPedido(pool, negocioId, { cliente_id: m.clienteId, total: 500, estado: 'entregado', mayorista: true, fecha_entrega: '2026-01-06' }),
  ];
  const { tocar, fila } = await abrir('Clientes');
  await tocar('Ver pedidos', fila(m.clienteId));
  const tarjetas = () => [...fila(m.clienteId).querySelectorAll('[data-pedido]')];
  assert.equal(tarjetas().length, 2);
  assert.match(tarjetas()[0].textContent, /05\/01/);
  await tocar('Transferencia', tarjetas()[0]);
  assert.equal(tarjetas()[0].dataset.pedido, String(viejo));
  assert.match(tarjetas()[0].textContent, /Pagado con transferencia/);
  assert.match(fila(m.clienteId).textContent, /Debe \$500 · 1 pedido entregado sin pagar/);
  await tocar('Ocultar pedidos', fila(m.clienteId));
  assert.equal(tarjetas().length, 0);
});

test('la tarjeta de un pedido mayorista lleva la etiqueta; las demás no', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId);
  const con = await crearPedido(pool, negocioId, { cliente_id: m.clienteId, mayorista: true });
  const sin = await crearPedido(pool, negocioId, { cliente_id: m.clienteId });
  const { root } = await abrir('Pedidos');
  const marca = (id) => root.querySelector(`[data-pedido="${id}"] .marca`)?.textContent;
  assert.equal(marca(con), 'Mayorista');
  assert.equal(marca(sin), undefined);
});

test('Ajustes guarda la compra mínima y el WhatsApp, y los deja vacíos si no hay', async () => {
  const { negocioId } = await negocio();
  const { root, tocar, escribir } = await abrir('Ajustes');
  const campo = (nombre) => root.querySelector(`[name="${nombre}"]`);
  const guardado = async () =>
    (await pool.query('SELECT minimo_mayorista::float8 AS minimo, telefono FROM negocios WHERE id = $1', [negocioId])).rows[0];
  assert.deepEqual([campo('minimo_mayorista').value, campo('telefono').value], ['', '']);
  escribir('minimo_mayorista', '$ 50.000');
  escribir('telefono', '011 15 2233-4455');
  await tocar('Guardar');
  assert.match(root.querySelector('[role="status"]:not([data-aviso])').textContent, /Guardado/);
  assert.deepEqual(await guardado(), { minimo: 50000, telefono: '5491122334455' });
  assert.equal(campo('telefono').value, '1122334455');
  assert.equal(campo('minimo_mayorista').value, '50.000');

  escribir('telefono', '123');
  await tocar('Guardar');
  assert.match(root.querySelector('[role="status"]:not([data-aviso])').textContent, /código de área/);
  escribir('minimo_mayorista', '');
  escribir('telefono', '');
  await tocar('Guardar');
  assert.deepEqual(await guardado(), { minimo: null, telefono: null });
});

test('una recarga que termina mientras se crea la invitación no borra el botón de WhatsApp', async () => {
  const { negocioId } = await negocio();
  const m = await crearMayorista(pool, negocioId);
  const { s, tocar, boton, fila, panel, quieto } = await abrir('Clientes');
  let soltar;
  const espera = new Promise((r) => (soltar = r));
  s.antes = async (metodo) => { if (metodo === 'POST') await espera; };
  const invitando = tocar('Crear invitación', fila(m.clienteId));
  await panel.recargar();
  soltar();
  await invitando;
  await new Promise((r) => setTimeout(r, 30));
  await quieto();
  assert.ok(boton('Mandar por WhatsApp', fila(m.clienteId)));
});

test('si se guardó pero no se pudo actualizar la lista, lo dice a la vista', async () => {
  await negocio();
  const { s, root, tocar, escribir } = await abrir('Clientes');
  await tocar('Agregar mayorista');
  for (const [k, v] of Object.entries({ nombre: 'Zoe', telefono: telefonoNuevo(), descuento_pct: '15' })) escribir(k, v);
  s.antes = (metodo) => metodo === 'GET';
  await tocar('Guardar mayorista');
  const error = root.querySelector('[data-agregar] [role="alert"]');
  assert.match(error.textContent, /Se guardó, pero/);
  assert.equal(error.closest('[hidden]'), null);
});

test('autorizar una solicitud crea la cuenta y deja lista la invitación por WhatsApp; rechazar la saca', async () => {
  const { negocioId } = await negocio();
  const telefono = telefonoNuevo();
  for (const [nombre, tel] of [['Kiosco Lu', telefono], ['Curioso', telefonoNuevo()]]) {
    await pool.query('INSERT INTO solicitudes_mayorista (negocio_id, nombre, telefono_canonico) VALUES ($1, $2, $3)', [negocioId, nombre, tel]);
  }
  const { root, tocar, escribir, panel, quieto, boton } = await abrir('Clientes');
  const [lu, curioso] = root.querySelectorAll('[data-solicitud]');
  assert.match(lu.textContent, /Kiosco Lu.*Quiere ser mayorista/);
  escribir('descuento_pct', '15', lu);
  await panel.recargar();
  await quieto();
  assert.equal(root.querySelector('[data-solicitud] [name="descuento_pct"]').value, '15', 'una recarga no borra lo escrito');
  await tocar('Autorizar', lu);
  const cuenta = root.querySelector('[data-mayorista]');
  assert.match(cuenta.textContent, /Kiosco Lu.*15% menos/);
  assert.match(boton('Mandar por WhatsApp', cuenta).href, new RegExp(`${telefono}.*mayorista`));
  assert.equal(root.querySelectorAll('[data-solicitud]').length, 1);
  await tocar('Rechazar', root.querySelector('[data-solicitud]'));
  assert.equal(root.querySelectorAll('[data-solicitud]').length, 0);
  assert.ok(curioso);
});

test('ofrece el link para que pidan acceso', async () => {
  await negocio();
  const { root, boton } = await abrir('Clientes');
  assert.ok(boton('Copiar link'));
  assert.match(decodeURIComponent(boton('Mandar por WhatsApp', root.querySelector('.compartir')).href), /tienda\.test\/mayorista\/\?pedir$/);
});
