import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { getPool } from '../db/client.js';
import { handler as adminLista } from '../netlify/functions/admin-lista.js';
import { handler as mayoristaLista } from '../netlify/functions/mayorista-lista.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { crearMayorista, crearNegocio } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
let pool;
before(() => (pool = getPool()));
after(() => pool.end());

// Los textos que dibuja el PDF, en orden. Sin aceptar \r\n: el último byte
// comprimido puede ser justo un \r y no hay que comérselo.
function textos(res) {
  const crudo = Buffer.from(res.body, 'base64').toString('latin1');
  return [...crudo.matchAll(/stream\n([\s\S]*?)\nendstream/g)]
    .flatMap(([, datos]) => {
      try {
        return [inflateSync(Buffer.from(datos, 'latin1')).toString('latin1')];
      } catch {
        return [];
      }
    })
    .flatMap((contenido) => [...contenido.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1')));
}

async function negocioConLista() {
  const { negocioId, categoriaId, productoId } = await crearNegocio(pool, { nombre: `Ñandú ${Date.now()}` });
  process.env.ADMIN_NEGOCIO_ID = String(negocioId);
  const poner = async (nombre, datos = {}) => {
    const fila = { negocio_id: negocioId, categoria_id: categoriaId, nombre, precio: 2000, orden: 1, ...datos };
    const { rows } = await pool.query(
      `INSERT INTO productos (${Object.keys(fila)}) VALUES (${Object.keys(fila).map((_, i) => `$${i + 1}`)}) RETURNING id`,
      Object.values(fila)
    );
    return rows[0].id;
  };
  return { negocioId, categoriaId, productoId, poner };
}
const pedir = (query = {}, headers = { cookie }) => adminLista({ httpMethod: 'GET', headers, queryStringParameters: query });

test('la lista del panel trae lo que está a la venta con su precio final, sin ocultos ni sin stock', async () => {
  const { poner, negocioId } = await negocioConLista();
  const torta = await poner('Torta de piña 🎂', { descuento_pct: 20, max_opciones: 2 });
  await pool.query("INSERT INTO opciones (producto_id, nombre, orden, activa) VALUES ($1, 'Limón', 0, true), ($1, 'Vieja', 1, false), ($1, 'Coco', 2, true)", [torta]);
  await poner('Escondido', { oculto: true });
  await poner('Agotado', { disponible: false });
  const { rows } = await pool.query("INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, 'Agotados', 5) RETURNING id", [negocioId]);
  await poner('Otro agotado', { disponible: false, categoria_id: rows[0].id });

  assert.equal((await pedir({}, {})).statusCode, 401);
  const res = await pedir();
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Content-Type'], 'application/pdf');
  assert.match(res.headers['Content-Disposition'], /^attachment; filename="lista-de-precios-\d{4}-\d{2}-\d{2}\.pdf"$/);
  assert.match(res.headers['Cache-Control'], /no-store/);
  assert.equal(res.isBase64Encoded, true);
  const [negocio, fecha, ...resto] = textos(res);
  assert.match(negocio, /^Ñandú/);
  assert.match(fecha, /^Lista de precios · \d+ de \w+ de \d{4}$/);
  assert.deepEqual(resto, ['General', 'Simple', '$1.000', 'Torta de piña', '$1.600', 'Limón, Coco']);
});

test('con un mayorista usa sus precios, y él baja la misma desde su cuenta', async () => {
  const { negocioId, poner } = await negocioConLista();
  await poner('Promo', { descuento_pct: 30 });
  const m = await crearMayorista(pool, negocioId, { nombre: 'Almacén Zoe', descuento_pct: 15 });
  const esperado = ['Precios para Almacén Zoe', 'General', 'Simple', '$850', 'Promo', '$1.400'];
  assert.deepEqual(textos(await pedir({ mayorista: String(m.clienteId) })).slice(2), esperado);

  const suya = (headers) => mayoristaLista({ httpMethod: 'GET', headers, queryStringParameters: { negocio_id: String(negocioId) } });
  assert.deepEqual(textos(await suya({ cookie: m.cookie })).slice(2), esperado);
  assert.equal((await suya({})).statusCode, 401);
  assert.equal((await suya({ cookie })).statusCode, 401, 'la sesión del panel no es de un mayorista');

  const ajeno = await crearNegocio(pool);
  const otro = await crearMayorista(pool, ajeno.negocioId);
  assert.equal((await pedir({ mayorista: String(otro.clienteId) })).statusCode, 404);
  assert.equal((await pedir({ mayorista: 'x' })).statusCode, 404);
  await pool.query('UPDATE mayoristas SET activo = false WHERE cliente_id = $1', [m.clienteId]);
  assert.equal((await pedir({ mayorista: String(m.clienteId) })).statusCode, 404);
  assert.equal((await suya({ cookie: m.cookie })).statusCode, 401);
});

test('una lista larga, con nombres largos, sigue en otra página sin salirse de la hoja', async () => {
  const { poner } = await negocioConLista();
  for (let i = 0; i < 60; i++) await poner(`${i} ${'palabra '.repeat(9)}`.trim());
  await poner('x'.repeat(80));
  const res = await pedir();
  const pdf = await PDFDocument.load(Buffer.from(res.body, 'base64'));
  assert.ok(pdf.getPageCount() > 1);
  assert.equal(textos(res).filter((t) => t === '$2.000').length, 61);
  assert.equal(textos(res).at(-1), `Página ${pdf.getPageCount()} de ${pdf.getPageCount()}`);
});

test('sin nada a la venta no hay lista', async () => {
  const { productoId } = await negocioConLista();
  await pool.query('UPDATE productos SET oculto = true WHERE id = $1', [productoId]);
  const res = await pedir();
  assert.equal(res.statusCode, 404);
  assert.match(JSON.parse(res.body).error, /No hay productos a la venta/);
});
