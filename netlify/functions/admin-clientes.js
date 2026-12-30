import { getPool } from '../../db/client.js';
import { responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;
  if (event.httpMethod !== 'GET') return responder(405, { error: 'método no permitido' });

  const pool = getPool();
  try {
    const { rows } = await pool.query(
      `SELECT c.id, c.nombre, c.telefono,
         count(p.id)::int AS pedidos,
         to_char(max(p.creado_en) AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') AS ultimo_pedido,
         count(p.id) >= 3 AS frecuente
       FROM clientes c
       LEFT JOIN pedidos p ON p.cliente_id = c.id AND p.estado <> 'cancelado'
       WHERE c.negocio_id = $1
       GROUP BY c.id
       ORDER BY count(p.id) DESC, c.nombre, c.id
       LIMIT 200`,
      [negocioAdmin()]
    );
    return responder(200, { clientes: rows });
  } catch (err) {
    console.error('error en admin-clientes:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
