import { getPool } from '../../db/client.js';
import { responderLista } from '../lib/lista-precios.js';
import { sesionMayorista } from '../lib/mayorista.js';
import { responder } from '../lib/respuestas.js';

export async function handler(event) {
  if (event.httpMethod !== 'GET') return responder(405, { error: 'método no permitido' });
  const negocioId = event.queryStringParameters?.negocio_id;
  if (!/^[1-9]\d{0,8}$/.test(negocioId ?? '')) return responder(400, { error: 'negocio_id inválido' });

  const pool = getPool();
  try {
    const sesion = await sesionMayorista(pool, event, negocioId);
    if (!sesion) return responder(401, { error: 'Tenés que ingresar.' });
    return await responderLista(pool, negocioId, sesion);
  } catch (err) {
    console.error('error en mayorista-lista:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
