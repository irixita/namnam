import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { handler as adminClientes } from '../netlify/functions/admin-clientes.js';
import { handler as adminCopias } from '../netlify/functions/admin-copias.js';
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
  '/api/admin-clientes': adminClientes,
  '/api/admin-pedidos': adminPedidos,
  '/api/admin-productos': adminProductos,
  '/api/admin-precios': adminPrecios,
  '/api/admin-mayoristas': adminMayoristas,
  '/api/admin-copias': adminCopias,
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
    const b = [...dentro.querySelectorAll('button')].find((x) => [x.textContent, x.getAttribute('aria-label')].includes(texto));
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
  assert.doesNotMatch(p.texto(), /Vacía/);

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
    nombre: 'Ñoquis', precio: 9000, descuento_pct: 10, disponible: true, oculto: false,
    fotos: [], categoria_nueva: 'Pastas', opciones: ['Papa', 'Calabaza'], unidades: null, maximo: null, partes: null,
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

const JPEG = (n) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, n]).toString('base64');
const NO_ABRE = 'No pudimos abrir esa foto. Probá con otra.';
const achicarFoto = async (doc, n) => {
  if (!n) throw new Error(NO_ABRE);
  return JPEG(n);
};
const elegirFotos = async (p, ...archivos) => {
  const input = p.q('input[type="file"]');
  Object.defineProperty(input, 'files', { value: archivos, configurable: true });
  input.dispatchEvent(new p.window.Event('change', { bubbles: true }));
  await p.quieto();
};
const fotos = (p) => [...p.doc.querySelectorAll('[data-foto] img')].map((i) => i.getAttribute('src').replace('data:image/jpeg;base64,', ''));

test('sumar fotos, elegir la principal y quitar', async () => {
  const p = await abrir({ achicarFoto });
  await p.editar('Simple');
  assert.deepEqual(fotos(p), []);
  await elegirFotos(p, 1, 2);
  await elegirFotos(p, 3);
  assert.deepEqual(fotos(p), [JPEG(1), JPEG(2), JPEG(3)]);
  await p.tocar('Poner primera', p.doc.querySelectorAll('[data-foto] li')[2]);
  assert.deepEqual(fotos(p), [JPEG(3), JPEG(1), JPEG(2)]);
  await p.tocar('Quitar la foto 2');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[0].cuerpo, { fotos: [JPEG(3), JPEG(2)] });

  await p.editar('Simple');
  const [tres, dos] = fotos(p);
  assert.match(tres, /^\/api\/foto\?id=/);
  await p.tocar('Guardar');
  assert.equal(p.enviados.length, 1, 'sin tocarlas no se mandan de nuevo');
  assert.equal(p.producto('Simple').querySelector('img').getAttribute('src'), tres);
  await p.editar('Simple');
  await p.tocar('Poner primera');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[1].cuerpo, { fotos: [dos, tres] });
  await p.editar('Simple');
  await p.tocar('Quitar la foto 1');
  await p.tocar('Quitar la foto 1');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[2].cuerpo, { fotos: [] });
  assert.equal(p.producto('Simple').querySelector('img'), null);
});

test('mientras se prepara no se puede guardar; si una no abre lo dice y siguen las demás; entran hasta 5', async () => {
  let terminar;
  const p = await abrir({ achicarFoto: (doc, n) => (n === 'lenta' ? new Promise((bien) => (terminar = bien)) : achicarFoto(doc, n)) });
  await p.tocar('Agregar producto');
  const trabados = () => [...p.doc.querySelectorAll('button[type="submit"], [data-foto] .boton-secundario')].map((b) => b.disabled);
  await elegirFotos(p, 'lenta');
  assert.deepEqual(trabados(), [true, true]);
  terminar(JPEG(9));
  await p.quieto();
  assert.deepEqual(trabados(), [false, false]);
  await elegirFotos(p, 0, 1);
  assert.match(p.q('[role="alert"]').textContent, /No pudimos abrir esa foto/);
  assert.deepEqual(fotos(p), [JPEG(9), JPEG(1)]);
  await elegirFotos(p);
  await elegirFotos(p, 2, 3, 4, 5);
  assert.deepEqual(fotos(p), [JPEG(9), JPEG(1), JPEG(2), JPEG(3), JPEG(4)]);
  assert.match(p.q('[role="alert"]').textContent, /hasta 5 fotos/);
  assert.equal(p.q('[data-foto] .boton-secundario').hidden, true);
  await p.tocar('Quitar la foto 1');
  assert.equal(p.q('[data-foto] .boton-secundario').hidden, false);
});

test('una promo: dice cuántas unidades trae, y se puede cambiar', async () => {
  const p = await abrir();
  await p.tocar('Agregar producto');
  const fila = () => p.q('[data-unidades]').hidden;
  assert.equal(fila(), true);
  p.escribir('nombre', 'Promo 4 burritos');
  p.escribir('precio', '22000');
  for (const sabor of ['Carne', 'Bondiola']) {
    p.escribir('opcion', sabor);
    await p.tocar('Agregar');
  }
  assert.equal(fila(), false);
  for (const mala of ['1', 'cuatro', '2,5', '5000']) {
    p.escribir('unidades', mala);
    await p.tocar('Guardar');
    assert.match(p.q('[role="alert"]').textContent, /unidades/);
  }
  p.escribir('unidades', '4');
  await p.tocar('Guardar');
  assert.equal(p.enviados[0].cuerpo.unidades, 4);
  await p.editar('Promo 4 burritos');
  assert.equal(p.q('[name="unidades"]').value, '4');
  p.escribir('unidades', '');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[1].cuerpo, { unidades: null });
});

test('un combo se arma por partes, y al editarlo está todo', async () => {
  const p = await abrir();
  const parte = (i) => p.doc.querySelectorAll('[data-parte]')[i];
  const llenar = async (i, nombre, unidades, sabores) => {
    const poner = (campo, valor) => {
      parte(i).querySelector(`[name="${campo}"]`).value = valor;
    };
    poner('parte_nombre', nombre);
    poner('parte_unidades', unidades);
    for (const sabor of sabores) {
      poner('opcion', sabor);
      await p.tocar('Agregar', parte(i));
    }
  };
  await p.tocar('Agregar producto');
  p.escribir('nombre', 'Combo semanal');
  p.escribir('precio', '39000');
  await p.tocar('Armar un combo');
  assert.equal(p.doc.querySelectorAll('[data-parte]').length, 2);
  await llenar(0, 'Sorrentinos (docenas)', '2', ['Jamón y queso', 'Ricota']);
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /parte 2/);
  await llenar(1, 'Tartas', 'tres', ['Jamón y queso']);
  await p.tocar('Guardar');
  assert.match(p.q('[role="alert"]').textContent, /Tartas/);
  await llenar(1, 'Tartas', '3', []);
  await p.tocar('Agregar otra parte');
  parte(2).querySelector('[data-quitar-parte]').click();
  parte(1).querySelector('[name="opcion"]').value = 'Choclo'; // sin tocar Agregar
  await p.tocar('Guardar');
  const partes = [
    { nombre: 'Sorrentinos (docenas)', unidades: 2, opciones: ['Jamón y queso', 'Ricota'] },
    { nombre: 'Tartas', unidades: 3, opciones: ['Jamón y queso', 'Choclo'] },
  ];
  assert.deepEqual(p.enviados[0].cuerpo.partes, partes);
  assert.equal(p.enviados[0].cuerpo.opciones, undefined);
  assert.match(p.producto('Combo semanal').textContent, /Combo de 2 partes/);

  await p.editar('Combo semanal');
  p.escribir('precio', '40000');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[1].cuerpo, { precio: 40000 });
  await p.editar('Combo semanal');
  await llenar(1, 'Tartas', '4', []);
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[2].cuerpo, { partes: [partes[0], { ...partes[1], unidades: 4 }] });
  await p.editar('Combo semanal');
  await p.tocar('No es un combo');
  await p.tocar('Guardar');
  assert.deepEqual(p.enviados[3].cuerpo, { partes: null });
  assert.doesNotMatch(p.producto('Combo semanal').textContent, /Combo de/);
});

test('borrar un producto pide confirmación y se puede deshacer', async () => {
  const p = await abrir();
  await p.editar('Simple');
  p.window.confirm = (texto) => {
    p.pregunta = texto;
    return false;
  };
  await p.tocar('Borrar producto');
  assert.match(p.pregunta, /¿Borrar "Simple"\?/);
  assert.ok(p.q('[name="nombre"]'), 'si dice que no, sigue en el formulario');
  p.window.confirm = () => true;
  await p.tocar('Borrar producto');
  assert.equal(p.producto('Simple'), undefined);
  assert.match(p.texto(), /Borraste "Simple"/);
  await p.tocar('Deshacer');
  assert.ok(p.producto('Simple'));
  assert.match(p.texto(), /"Simple" volvió/);
  assert.doesNotMatch(p.texto(), /Deshacer/);
  await p.tocar('Agregar producto');
  assert.doesNotMatch(p.texto(), /Borrar producto/, 'uno nuevo no se puede borrar');
});

test('guardar una copia de los productos y volver a ella, con aviso', async () => {
  const p = await abrir();
  await p.tocar('Copias');
  assert.match(p.texto(), /Todavía no hay copias/);
  await p.tocar('Guardar una copia ahora');
  assert.match(p.texto(), /Copia guardada.*1 producto/s);
  await p.tocar('Volver');
  await p.editar('Simple');
  await p.tocar('Borrar producto');
  await p.tocar('Copias');
  p.window.confirm = (texto) => {
    p.pregunta = texto;
    return true;
  };
  await p.tocar('Volver a esta copia');
  assert.match(p.pregunta, /precios, fotos/);
  assert.ok(p.producto('Simple'));
  assert.match(p.texto(), /quedaron como en la copia/);
  await p.tocar('Copias');
  assert.match(p.texto(), /Automática/);
});

test('en cada pantalla de productos, la flecha para volver va antes del título', async () => {
  const p = await abrir();
  for (const boton of ['Agregar producto', 'Cambiar precios', 'Descargar lista', 'Copias']) {
    await p.tocar(boton);
    const [flecha, titulo] = p.q('.pantalla__titulo').children;
    assert.deepEqual([flecha.getAttribute('aria-label'), titulo.tagName], ['Volver', 'H2'], boton);
    await p.tocar('Volver');
    assert.equal(p.q('.pantalla'), null, boton);
  }
});

test('"atrás" en el celular vuelve del producto a la lista, de la lista a los pedidos, y no antes', async () => {
  const p = await abrir();
  const atras = async () => {
    p.window.history.back();
    await new Promise((r) => setTimeout(r, 25));
    await p.quieto();
  };
  const vista = () => p.q('[data-vista][aria-current]').dataset.vista;
  await p.editar('Simple');
  p.escribir('nombre', 'Otro');
  await atras();
  assert.equal(p.q('.pantalla'), null);
  assert.ok(p.producto('Simple'), 'no guardó lo que se estaba escribiendo');
  assert.equal(vista(), 'productos');

  // Volver con la flecha no deja un "atrás" de más.
  await p.editar('Simple');
  await p.tocar('Volver');
  await atras();
  assert.equal(vista(), 'pedidos');
  assert.equal(p.window.history.state, null);

  // Cambiar de pestaña con un producto abierto tampoco.
  await p.irAProductos();
  await p.editar('Simple');
  p.q('[data-vista="clientes"]').click();
  await p.quieto();
  await atras();
  assert.equal(vista(), 'pedidos');
  assert.equal(p.window.history.state, null);
});

test('deslizar pasa a la pestaña de al lado; no con un producto abierto, algo sin guardar ni al bajar por la lista', async () => {
  const p = await abrir();
  const vista = () => p.q('[data-vista][aria-current]').dataset.vista;
  const dedo = (tipo, x, y, en) => {
    const e = new p.window.Event(tipo, { bubbles: true, cancelable: true });
    e.touches = tipo === 'touchend' ? [] : [{ clientX: x, clientY: y }];
    en.dispatchEvent(e);
    return e;
  };
  const deslizar = async (dx, { dy = 0, desde = 500, en = p.q('[data-contenido]') ?? p.q('main') } = {}) => {
    dedo('touchstart', desde, 300, en);
    dedo('touchmove', desde + dx / 2, 300 + dy / 2, en);
    const e = dedo('touchmove', desde + dx, 300 + dy, en);
    const corrido = p.q('main').style.transform;
    dedo('touchend', 0, 0, en);
    await p.quieto();
    assert.equal(p.q('main').style.transform, '');
    return { corrido, frenado: e.defaultPrevented };
  };
  assert.deepEqual(await deslizar(-300), { corrido: 'translateX(-300px)', frenado: true });
  assert.equal(vista(), 'clientes');
  await deslizar(300);
  await deslizar(300);
  assert.equal(vista(), 'calendario');
  await deslizar(-300);
  assert.equal(vista(), 'productos');

  await deslizar(-20);
  assert.equal(vista(), 'productos', 'muy corto');
  assert.deepEqual(await deslizar(-100, { dy: 200 }), { corrido: '', frenado: false });
  await deslizar(300, { desde: 5 });
  assert.equal(vista(), 'productos', 'desde el borde es "atrás"');
  await p.editar('Simple');
  await deslizar(-300);
  assert.ok(p.q('.pantalla'));
  await p.tocar('Volver');

  // En la primera se resiste.
  await deslizar(300);
  await deslizar(300);
  assert.equal(vista(), 'pedidos');
  assert.equal((await deslizar(300)).corrido, 'translateX(60px)');
  assert.equal(vista(), 'pedidos');

  // Con algo escrito en Clientes, tampoco.
  p.q('[data-vista="clientes"]').click();
  await p.quieto();
  p.escribir('telefono', '381');
  await deslizar(-300);
  assert.equal(vista(), 'clientes');
});

test('salir de un producto con cambios sin guardar pregunta; sin cambios, no', async () => {
  const p = await abrir();
  const preguntas = [];
  let acepta = false;
  p.window.confirm = (texto) => {
    preguntas.push(texto);
    return acepta;
  };
  await p.editar('Simple');
  await p.tocar('Volver');
  assert.equal(p.q('.pantalla'), null);
  assert.deepEqual(preguntas, []);

  await p.editar('Simple');
  p.escribir('precio', '1500');
  await p.tocar('Volver');
  p.q('[data-vista="clientes"]').click();
  await p.quieto();
  p.window.history.back();
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(preguntas, Array(3).fill('¿Salir sin guardar los cambios?'));
  assert.equal(p.q('[name="precio"]').value, '1500');
  assert.equal(p.q('[data-vista][aria-current]').dataset.vista, 'productos');

  // Deshecho a mano, ya no hay nada que perder.
  p.escribir('precio', '1000');
  await p.tocar('Volver');
  assert.equal(preguntas.length, 3);

  // Un sabor sumado también cuenta. Al guardar no pregunta.
  await p.editar('Simple');
  p.escribir('opcion', 'Dulce');
  await p.tocar('Agregar');
  await p.tocar('Volver');
  assert.equal(preguntas.length, 4);
  p.q('form.ajustes').dispatchEvent(new p.window.Event('submit', { cancelable: true, bubbles: true }));
  await p.quieto();
  assert.equal(p.q('.pantalla'), null);
  assert.equal(preguntas.length, 4);

  acepta = true;
  await p.tocar('Agregar producto');
  p.escribir('nombre', 'Nuevo');
  await p.tocar('Volver');
  assert.equal(preguntas.at(-1), '¿Salir sin guardar este producto?');
  assert.equal(p.q('.pantalla'), null);
});
