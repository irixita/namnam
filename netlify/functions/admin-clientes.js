import { getPool } from '../../db/client.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

async function listar(pool) {
  const { rows } = await pool.query(
    `SELECT c.id, c.nombre, c.telefono,
       count(p.id)::int AS pedidos,
       to_char(max(p.creado_en) AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') AS ultimo_pedido,
       count(p.id) >= 3 AS frecuente,
       c.de_confianza
     FROM clientes c
     LEFT JOIN pedidos p ON p.cliente_id = c.id AND p.estado <> 'cancelado'
     WHERE c.negocio_id = $1 AND NOT EXISTS (SELECT 1 FROM mayoristas m WHERE m.cliente_id = c.id)
     GROUP BY c.id
     ORDER BY c.de_confianza DESC, count(p.id) DESC, c.nombre, c.id
     LIMIT 200`,
    [negocioAdmin()]
  );
  return responder(200, { clientes: rows });
}

// Para cargarle un pedido: sus direcciones, la última usada primero, y lo último que pidió.
async function detalle(pool, id) {
  if (!/^[1-9]\d{0,8}$/.test(id)) return responder(400, { error: 'datos inválidos' });
  const { rows } = await pool.query('SELECT id FROM clientes WHERE id = $1 AND negocio_id = $2', [id, negocioAdmin()]);
  if (!rows.length) return responder(404, { error: 'No encontramos ese cliente.' });
  const { rows: direcciones } = await pool.query(
    `SELECT d.direccion FROM direcciones_cliente d LEFT JOIN pedidos p ON p.direccion_id = d.id
     WHERE d.cliente_id = $1 GROUP BY d.id ORDER BY max(p.id) DESC NULLS LAST, d.id DESC`,
    [id]
  );
  const { rows: pedidos } = await pool.query(
    `SELECT to_char(p.fecha_entrega, 'YYYY-MM-DD') AS fecha, (
       SELECT json_agg(json_build_object('producto_id', pr.id, 'nombre', pr.nombre, 'cantidad', pi.cantidad, 'opciones', COALESCE((
         SELECT json_agg(json_strip_nulls(json_build_object('id', x.id, 'parte', x.parte, 'nombre', x.nombre, 'cantidad', x.cantidad)) ORDER BY x.orden, x.id)
         FROM (
           SELECT o.id, o.parte, o.nombre, o.orden, sum(po.cantidad)::int AS cantidad
           FROM pedido_item_opciones po JOIN opciones o ON o.id = po.opcion_id
           WHERE po.pedido_item_id = pi.id GROUP BY o.id
         ) x
       ), '[]'::json)) ORDER BY pi.id)
       FROM pedido_items pi JOIN productos pr ON pr.id = pi.producto_id WHERE pi.pedido_id = p.id
     ) AS items
     FROM pedidos p WHERE p.cliente_id = $1 AND p.estado <> 'cancelado' ORDER BY p.id DESC LIMIT 1`,
    [id]
  );
  return responder(200, { direcciones: direcciones.map((d) => d.direccion), ultimo_pedido: pedidos[0]?.items ? pedidos[0] : null });
}

async function marcarConfianza(pool, event) {
  const id = event.queryStringParameters?.id;
  const { de_confianza: valor, ...resto } = leerCuerpo(event) ?? {};
  if (!/^[1-9]\d{0,8}$/.test(id ?? '') || typeof valor !== 'boolean' || Object.keys(resto).length) {
    return responder(400, { error: 'datos inválidos' });
  }
  const { rows } = await pool.query(
    'UPDATE clientes SET de_confianza = $3 WHERE id = $1 AND negocio_id = $2 RETURNING de_confianza',
    [id, negocioAdmin(), valor]
  );
  return rows.length ? responder(200, rows[0]) : responder(404, { error: 'No encontramos ese cliente.' });
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    const id = event.queryStringParameters?.id;
    if (event.httpMethod === 'GET') return await (id === undefined ? listar(pool) : detalle(pool, id));
    if (event.httpMethod === 'PATCH') return await marcarConfianza(pool, event);
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-clientes:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
