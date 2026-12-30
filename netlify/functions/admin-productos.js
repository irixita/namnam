import { getPool } from '../../db/client.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

async function listar(pool) {
  const { rows } = await pool.query(
    `SELECT c.id, c.nombre,
       json_agg(json_build_object('id', p.id, 'nombre', p.nombre, 'precio', p.precio, 'disponible', p.disponible)
         ORDER BY p.orden, p.id) AS productos
     FROM categorias c
     JOIN productos p ON p.categoria_id = c.id
     WHERE c.negocio_id = $1
     GROUP BY c.id
     ORDER BY c.orden, c.id`,
    [negocioAdmin()]
  );
  return responder(200, { categorias: rows });
}

async function cambiarDisponible(pool, event) {
  const id = event.queryStringParameters?.id;
  const { disponible, ...resto } = leerCuerpo(event) ?? {};
  if (!/^[1-9]\d{0,8}$/.test(id ?? '') || typeof disponible !== 'boolean' || Object.keys(resto).length) {
    return responder(400, { error: 'datos inválidos' });
  }
  const { rows } = await pool.query(
    'UPDATE productos SET disponible = $3 WHERE id = $1 AND negocio_id = $2 RETURNING disponible',
    [id, negocioAdmin(), disponible]
  );
  return rows.length ? responder(200, rows[0]) : responder(404, { error: 'No encontramos ese producto.' });
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return await listar(pool);
    if (event.httpMethod === 'PATCH') return await cambiarDisponible(pool, event);
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-productos:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
