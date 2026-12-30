import { getPool } from '../../db/client.js';
import { aplicarCambio, deshacerCambio } from '../lib/cambios-precio.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';
import { enTransaccion } from '../lib/transaccion.js';

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'POST') {
      const id = await enTransaccion(pool, (client) => aplicarCambio(client, negocioAdmin(), leerCuerpo(event)?.cambios));
      return responder(200, { id });
    }
    if (event.httpMethod === 'DELETE') {
      const id = event.queryStringParameters?.id;
      if (!/^[1-9]\d{0,8}$/.test(id ?? '')) return responder(400, { error: 'datos inválidos' });
      return responder(200, await enTransaccion(pool, (client) => deshacerCambio(client, negocioAdmin(), Number(id))));
    }
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    if (err.statusCode) return responder(err.statusCode, { error: err.message });
    console.error('error en admin-precios:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
