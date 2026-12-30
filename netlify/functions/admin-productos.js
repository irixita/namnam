import { getPool } from '../../db/client.js';
import { ultimoCambio } from '../lib/cambios-precio.js';
import { FOTOS_SQL } from '../lib/fotos.js';
import { borrarProducto, crearProducto, editarProducto, maximoDe } from '../lib/productos.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';
import { enTransaccion } from '../lib/transaccion.js';

async function listar(pool) {
  const negocio = [negocioAdmin()];
  const { rows: categorias } = await pool.query('SELECT id, nombre FROM categorias WHERE negocio_id = $1 ORDER BY orden, id', negocio);
  const { rows: productos } = await pool.query(
    `SELECT p.*, p.precio::float8 AS precio, p.descuento_pct::float8 AS descuento_pct,
       COALESCE((SELECT json_agg(json_build_object('nombre', o.nombre, 'parte', o.parte) ORDER BY o.orden, o.id)
         FROM opciones o WHERE o.producto_id = p.id AND o.activa), '[]'::json) AS opciones,
       ${FOTOS_SQL} AS fotos
     FROM productos p WHERE p.negocio_id = $1 AND p.borrado_en IS NULL ORDER BY p.orden, p.id`,
    negocio
  );
  const comoSeEdita = (p) => ({
    id: p.id,
    nombre: p.nombre,
    fotos: p.fotos,
    precio: p.precio,
    descuento_pct: p.descuento_pct,
    disponible: p.disponible,
    oculto: p.oculto,
    // Un combo tiene sus opciones adentro de cada parte.
    opciones: p.partes ? [] : p.opciones.map((o) => o.nombre),
    unidades: p.partes ? null : p.unidades,
    maximo: maximoDe(p, p.opciones.length),
    partes: p.partes?.map(({ nombre, unidades }) => ({
      nombre,
      unidades,
      opciones: p.opciones.filter((o) => o.parte === nombre).map((o) => o.nombre),
    })) ?? null,
  });
  return responder(200, {
    // Una que quedó sin productos no se muestra; vuelve al cargarle uno.
    categorias: categorias
      .map((c) => ({ ...c, productos: productos.filter((p) => p.categoria_id === c.id).map(comoSeEdita) }))
      .filter((c) => c.productos.length),
    ultimo_cambio: await ultimoCambio(pool, negocioAdmin()),
  });
}

async function agregar(pool, event) {
  const id = await enTransaccion(pool, (client) => crearProducto(client, negocioAdmin(), leerCuerpo(event)));
  return responder(201, { id });
}

async function editar(pool, event) {
  const id = event.queryStringParameters?.id;
  if (!/^[1-9]\d{0,8}$/.test(id ?? '')) return responder(400, { error: 'datos inválidos' });
  const datos = event.httpMethod === 'DELETE' ? { borrado: true } : leerCuerpo(event);
  await enTransaccion(pool, (client) =>
    typeof datos?.borrado === 'boolean'
      ? borrarProducto(client, negocioAdmin(), Number(id), datos.borrado)
      : editarProducto(client, negocioAdmin(), Number(id), datos)
  );
  return responder(200, { id: Number(id) });
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return await listar(pool);
    if (event.httpMethod === 'POST') return await agregar(pool, event);
    if (event.httpMethod === 'PATCH' || event.httpMethod === 'DELETE') return await editar(pool, event);
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    if (err.statusCode) return responder(err.statusCode, { error: err.message });
    console.error('error en admin-productos:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
