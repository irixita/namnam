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
    if (event.httpMethod === 'GET') return await listar(pool);
    if (event.httpMethod === 'PATCH') return await marcarConfianza(pool, event);
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-clientes:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
