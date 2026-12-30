import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { handler as adminMayoristas } from '../netlify/functions/admin-mayoristas.js';
import { handler as adminPedidos } from '../netlify/functions/admin-pedidos.js';
import { handler as adminPrecios } from '../netlify/functions/admin-precios.js';
import { handler as adminProductos } from '../netlify/functions/admin-productos.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { iniciarPanel } from '../public/admin/panel.js';
import { leerMonto, precioNuevo } from '../public/admin/reglas.js';
import { crearMayorista, crearNegocio } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
const FUNCIONES = {
  '/api/admin-pedidos': adminPedidos,
  '/api/admin-productos': adminProductos,
  '/api/admin-precios': adminPrecios,
  '/api/admin-mayoristas': adminMayoristas,
};
let pool;
before(() => (pool = getPool()));
after(() => pool.end());

// El panel contra las funciones reales, abierto en Productos.
async function abrir({ achicarFoto } = {}) {
  const negocio = await crearNegocio(pool);
  process.env.ADMIN_NEGOCIO_ID = String(negocio.negocioId);
  const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost/admin/' });
  const doc = window.document;
  const p = { ...negocio, window, doc, enCurso: 0, enviados: [] };
  const fetch = async (url, { method = 'GET', body } = {}) => {
    const u = new URL(url, 'http://localhost');
    if (method !== 'GET') p.enviados.push({ method, ruta: u.pathname + u.search, cuerpo: body && JSON.parse(body) });
    p.enCurso++;
    try {
      const res = await FUNCIONES[u.pathname]({ httpMethod: method, headers: { cookie }, queryStringParameters: Object.fromEntries(u.searchParams), body });
      return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
    } finally {
      p.enCurso--;
    }
  };
  window.confirm = () => true;
  window.scrollTo = () => {};
  const quieto = async () => {
    for (let tranquilo = 0; tranquilo < 5; tranquilo = p.enCurso ? 0 : tranquilo + 1) await new Promise((r) => setTimeout(r, 2));
  };
  p.q = (s) => doc.querySelector(s);
  p.texto = () => p.q('[data-contenido]').textContent;
  p.tocar = async (texto, dentro = doc) => {
    const b = [...dentro.querySelectorAll('button')].find((x) => x.textContent === texto);
    assert.ok(b, `no está el botón "${texto}"`);
    b.click();
    await quieto();
  };
  p.escribir = (nombre, valor) => {
    const campo = p.q(`[name="${nombre}"]`);
    campo.value = valor;
    for (const tipo of ['input', 'change']) campo.dispatchEvent(new window.Event(tipo, { bubbles: true }));
  };
  p.producto = (nombre) => [...doc.querySelectorAll('[data-producto]')].find((x) => x.querySelector('strong').textContent === nombre);
  p.editar = async (nombre) => {
    p.producto(nombre).querySelector('[data-editar]').click();
    await quieto();
  };
  p.quieto = quieto;
  p.panel = await iniciarPanel(doc.getElementById('root'), { fetch, ahora: () => new Date(), achicarFoto });
  await quieto();
  p.irAProductos = async () => {
    p.q('[data-vista="productos"]').click();
    await quieto();
  };
  await p.irAProductos();
  return p;
}
const poner = (p, nombre, precio) =>
  pool.query('INSERT INTO productos (negocio_id, categoria_id, nombre, precio, orden) VALUES ($1, $2, $3, $4, 1)', [p.negocioId, p.categoriaId, nombre, precio]);

test('leerMonto entiende los precios como se escriben acá', () => {
  const casos = { 9500: 9500, '9.500': 9500, '$ 1.234.567': 1234567, '9500,50': 9500.5, '9500.5': 9500.5, '1.234,5': 1234.5, '12,5': 12.5 };
  for (const [texto, valor] of Object.entries(casos)) assert.equal(leerMonto(texto), valor, texto);
  for (const malo of ['', 'mil', '1,2,3', '12.34.567', '-5']) assert.ok(Number.isNaN(leerMonto(malo)), malo);
});

test('precioNuevo sube, baja y redondea sin errores de decimales', () => {
  const n = (precio, valor, resto = {}) => precioNuevo(precio, { valor, signo: 1, porcentaje: true, redondeo: 100, ...resto });
  assert.equal(n(8200, 10), 9000);
  assert.equal(n(6500, 10), 7200);
  assert.equal(n(6500, 10, { signo: -1 }), 5900);
  assert.equal(n(6500, 250, { porcentaje: false, redondeo: 1 }), 6750);
  assert.equal(n(8100, 15, { redondeo: 10 }), 9320);
  assert.equal(n(1000, 100, { signo: -1 }), 0);
});

test('la lista muestra cada producto con su estado, y el stock cambia de un toque', async () => {
  const p = await abrir();
  await poner(p, '<img src=x>', 6500);
  await pool.query("INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, 'Vacía', 9)", [p.negocioId]);
  await pool.query("UPDATE productos SET descuento_pct = 20, oculto = true WHERE id = $1", [p.productoId]);
  await p.irAProductos();
  assert.equal(p.q('[data-contenido] img'), null);
  const oculto = p.producto('Simple');
  assert.match(oculto.textContent, /Oculto/);
  assert.match(oculto.textContent, /\$1\.000.*\$800/);
  assert.equal(oculto.querySelectorAll('button').length, 1, 'oculto no tiene botón de stock');
  assert.match(p.texto(), /Vacía.*no aparece en la tienda/);

  const fila = p.producto('<img src=x>');
  assert.equal(fila.querySelector('.sin-stock').hidden, true);
  await p.tocar('Marcar sin stock', fila);
  assert.equal(fila.querySelector('.sin-stock').hidden, false);
  await p.tocar('Volver a vender', fila);
  assert.deepEqual(p.enviados.map((e) => e.cuerpo), [{ disponible: false }, { disponible: true }]);
});

test('agregar un producto nuevo con categoría y opciones, avisando lo que falta', async () => {
  const p = await abrir();
  await p.tocar('Agregar producto');
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /nombre/);
  p.escribir('nombre', 'Ñoquis');
  p.escribir('precio', 'nueve mil');
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /precio/);
  p.escribir('precio', '9.000');
  p.escribir('descuento', '10');
  assert.match(p.q('[data-previa]').textContent, /\$9\.000 \$8\.100/);
  p.escribir('categoria', 'nueva');
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /categoría/);
  p.escribir('categoria_nueva', 'Pastas');
  p.escribir('opcion', 'Papa');
  await p.tocar('Agregar');
  p.escribir('opcion', 'papa');
  await p.tocar('Agregar');
  assert.match(p.q('[role="alert"]').textContent, /ya está/);
  assert.equal(p.q('[data-maximo]').hidden, true);
  // Escrita y sin tocar Agregar: se guarda igual.
  p.escribir('opcion', 'Calabaza');
  assert.deepEqual(p.enviados, []);
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[0].cuerpo, {
    nombre: 'Ñoquis', precio: 9000, descuento_pct: 10, disponible: true, oculto: false, categoria_nueva: 'Pastas', opciones: ['Papa', 'Calabaza'], maximo: null,
  });
  assert.match(p.texto(), /Producto agregado\./);
  assert.match(p.producto('Ñoquis').textContent, /2 opciones/);
  await p.irAProductos();
  assert.doesNotMatch(p.texto(), /Producto agregado/);
});

test('editar manda solo lo que cambió, y volver no guarda nada', async () => {
  const p = await abrir();
  await pool.query("INSERT INTO opciones (producto_id, nombre, orden) VALUES ($1, 'A', 0), ($1, 'B', 1), ($1, 'C', 2)", [p.productoId]);
  await pool.query("UPDATE productos SET max_opciones = 2, reparto_opciones = 'conjunto' WHERE id = $1", [p.productoId]);
  await p.irAProductos();
  await p.editar('Simple');
  assert.equal(p.q('[name="maximo"]').value, '2');
  p.escribir('nombre', 'Otro nombre');
  await p.tocar('Volver');
  assert.ok(p.producto('Simple'));
  assert.deepEqual(p.enviados, []);

  await p.editar('Simple');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados, [], 'sin cambios no hay nada que mandar');

  await p.editar('Simple');
  p.escribir('precio', '1200,50');
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /centavos/);
  p.escribir('precio', '1.250');
  p.escribir('disponibilidad', 'oculto');
  p.q('[aria-label="Quitar C"]').click();
  await p.tocar('Guardar');
  // Con 2 opciones, "hasta 2" es todas.
  assert.deepEqual(p.enviados[0].cuerpo, { precio: 1250, oculto: true, opciones: ['A', 'B'], maximo: null });
  assert.match(p.producto('Simple').textContent, /Oculto/);
});

test('si guardar falla, lo escrito queda en pantalla', async () => {
  const p = await abrir();
  await p.editar('Simple');
  await pool.query('DELETE FROM productos WHERE id = $1', [p.productoId]);
  p.escribir('nombre', 'Con esfuerzo');
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /No encontramos ese producto/);
  assert.equal(p.q('[name="nombre"]').value, 'Con esfuerzo');
});

test('un pedido nuevo no borra lo que se está escribiendo', async () => {
  const p = await abrir();
  await p.tocar('Agregar producto');
  p.escribir('nombre', 'A medias');
  await p.panel.recargar();
  await p.quieto();
  assert.equal(p.q('[name="nombre"]').value, 'A medias');
});

test('cambiar precios muestra cómo quedan, guarda eso mismo y se puede deshacer', async () => {
  const p = await abrir();
  await poner(p, 'Ñoquis', 6540);
  await p.irAProductos();
  await p.tocar('Cambiar precios');
  const cambios = () => [...p.doc.querySelectorAll('[data-cambio]')].map((x) => x.textContent);
  assert.equal([...p.doc.querySelectorAll('button')].some((b) => b.textContent.startsWith('Cambiar 2')), false);
  p.escribir('valor', '4');
  assert.deepEqual(cambios(), ['Simple$1.000 queda igual', 'Ñoquis$6.540 $6.800']);
  assert.match(p.texto(), /1 queda igual por el redondeo/);
  p.escribir('valor', '10');
  assert.deepEqual(cambios(), ['Simple$1.000 $1.100', 'Ñoquis$6.540 $7.200']);
  p.escribir('como', '-%');
  p.escribir('valor', '100');
  assert.match(p.q('[role="alert"]').textContent, /cero o menos/);
  p.escribir('como', '+$');
  p.escribir('valor', '500');
  p.escribir('redondeo', '1');
  await p.tocar('Cambiar 2 precios');
  assert.match(p.texto(), /Precios actualizados\./);
  assert.match(p.producto('Ñoquis').textContent, /\$7\.040/);
  assert.match(p.texto(), /Último cambio: 2 precios/);
  await p.tocar('Deshacer');
  assert.match(p.texto(), /volvieron los precios de antes/);
  assert.match(p.producto('Ñoquis').textContent, /\$6\.540/);
  assert.doesNotMatch(p.texto(), /Último cambio/);
});

test('si un precio cambió mientras tanto, no guarda y muestra los de ahora', async () => {
  const p = await abrir();
  await p.tocar('Cambiar precios');
  p.escribir('valor', '10');
  await pool.query('UPDATE productos SET precio = 3000 WHERE id = $1', [p.productoId]);
  await p.tocar('Cambiar 1 precio');
  assert.match(p.q('[role="alert"]').textContent, /cambió mientras mirabas/);
  assert.match(p.q('[data-cambio]').textContent, /\$3\.000 \$3\.300/);
  assert.equal(p.q('[name="valor"]').value, '10');
});

test('descargar lista muestra los precios de quien se elige y el enlace al PDF', async () => {
  const p = await abrir();
  const m = await crearMayorista(pool, p.negocioId, { nombre: 'Almacén Zoe' });
  const baja = await crearMayorista(pool, p.negocioId, { nombre: 'Sin acceso' });
  await pool.query('UPDATE mayoristas SET activo = false WHERE cliente_id = $1', [baja.clienteId]);
  await poner(p, 'Agotado', 100);
  await pool.query("UPDATE productos SET disponible = false WHERE nombre = 'Agotado' AND negocio_id = $1", [p.negocioId]);
  await p.irAProductos();
  await p.tocar('Descargar lista');
  assert.deepEqual([...p.q('[name="quien"]').options].map((o) => o.textContent), ['Precios de la tienda', 'Almacén Zoe (15% menos)']);
  const enlace = () => p.q('[data-contenido] a[download]').getAttribute('href');
  assert.match(p.q('[data-hoja-lista]').textContent, /Simple\$1\.000/);
  assert.doesNotMatch(p.q('[data-hoja-lista]').textContent, /Agotado/);
  assert.equal(enlace(), '/api/admin-lista');
  p.escribir('quien', String(m.clienteId));
  assert.match(p.q('[data-hoja-lista]').textContent, /Almacén Zoe.*Simple\$850/);
  assert.equal(enlace(), `/api/admin-lista?mayorista=${m.clienteId}`);
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
const elegirFoto = async (p, archivo) => {
  const input = p.q('input[type="file"]');
  Object.defineProperty(input, 'files', { value: archivo ? [archivo] : [], configurable: true });
  input.dispatchEvent(new p.window.Event('change', { bubbles: true }));
  await p.quieto();
};

test('elegir, cambiar y quitar la foto de un producto', async () => {
  const p = await abrir({ achicarFoto: async () => JPEG });
  await p.editar('Simple');
  assert.equal(p.q('[data-foto] img'), null);
  await elegirFoto(p, 'foto.heic');
  assert.equal(p.q('[data-foto] img').getAttribute('src'), `data:image/jpeg;base64,${JPEG}`);
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[0].cuerpo, { foto: JPEG });
  assert.match(p.producto('Simple').querySelector('img').getAttribute('src'), /^\/api\/foto\?id=/);

  await p.editar('Simple');
  assert.match(p.q('[data-foto] img').getAttribute('src'), /^\/api\/foto/);
  await p.tocar('Guardar');
  assert.equal(p.enviados.length, 1, 'sin tocarla no se manda de nuevo');
  await p.editar('Simple');
  await p.tocar('Quitar foto');
  assert.equal(p.q('[data-foto] img'), null);
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[1].cuerpo, { foto: null });
  assert.equal(p.producto('Simple').querySelector('img'), null);
});

test('no se puede guardar mientras se prepara la foto; si no abre lo dice, y cancelar no cambia nada', async () => {
  let terminar;
  const p = await abrir({ achicarFoto: () => new Promise((bien, mal) => (terminar = { bien, mal })) });
  await p.tocar('Agregar producto');
  const guardar = () => p.q('button[type="submit"]').disabled;
  await elegirFoto(p, 'a');
  assert.equal(guardar(), true);
  terminar.mal(new Error('No pudimos abrir esa foto. Probá con otra.'));
  await p.quieto();
  assert.equal(guardar(), false);
  assert.match(p.q('[role="alert"]').textContent, /No pudimos abrir esa foto/);
  await elegirFoto(p, null);
  assert.equal(guardar(), false);
  // Elige otra antes de que termine la primera: vale la última.
  await elegirFoto(p, 'a');
  const primera = terminar;
  await elegirFoto(p, 'b');
  terminar.bien(JPEG);
  await p.quieto();
  primera.bien('vieja');
  await p.quieto();
  assert.match(p.q('[data-foto] img').src, new RegExp(JPEG));
  await p.tocar('Quitar foto');
  p.escribir('nombre', 'Sin foto');
  p.escribir('precio', '100');
  await p.tocar('Guardar');
  assert.equal('foto' in p.enviados[0].cuerpo, false);
});
