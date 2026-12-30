import { getPool } from '../../db/client.js';
import { responderLista } from '../lib/lista-precios.js';
import { responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

async function buscarMayorista(pool, id) {
  if (!/^[1-9]\d{0,8}$/.test(id)) return undefined;
  const { rows } = await pool.query(
    `SELECT c.nombre, m.descuento_pct FROM mayoristas m JOIN clientes c ON c.id = m.cliente_id
     WHERE m.cliente_id = $1 AND m.negocio_id = $2 AND m.activo`,
    [id, negocioAdmin()]
  );
  return rows[0];
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;
  if (event.httpMethod !== 'GET') return responder(405, { error: 'método no permitido' });

  const pool = getPool();
  try {
    const id = event.queryStringParameters?.mayorista;
    if (!id) return await responderLista(pool, negocioAdmin());
    const mayorista = await buscarMayorista(pool, id);
    if (!mayorista) return responder(404, { error: 'No encontramos ese mayorista.' });
    return await responderLista(pool, negocioAdmin(), mayorista);
  } catch (err) {
    console.error('error en admin-lista:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
