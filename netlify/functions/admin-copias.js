import { getPool } from '../../db/client.js';
import { guardarCopia, listarCopias, volverACopia } from '../lib/copias.js';
import { responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';
import { enTransaccion } from '../lib/transaccion.js';

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return responder(200, { copias: await listarCopias(pool, negocioAdmin()) });
    if (event.httpMethod !== 'POST') return responder(405, { error: 'método no permitido' });
    const volver = event.queryStringParameters?.volver;
    if (volver === undefined) return responder(201, { id: await enTransaccion(pool, (client) => guardarCopia(client, negocioAdmin())) });
    if (!/^[1-9]\d{0,8}$/.test(volver)) return responder(400, { error: 'datos inválidos' });
    await enTransaccion(pool, (client) => volverACopia(client, negocioAdmin(), Number(volver)));
    return responder(200, { id: Number(volver) });
  } catch (err) {
    if (err.statusCode) return responder(err.statusCode, { error: err.message });
    console.error('error en admin-copias:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
