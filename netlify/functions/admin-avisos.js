import { getPool } from '../../db/client.js';
import { clavePublica } from '../lib/avisos.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { huellaPassword, negocioAdmin, requerirAdmin } from '../lib/sesion.js';

const SIN_CONTENIDO = { statusCode: 204, body: '' };

const esTexto = (v) => typeof v === 'string' && v.length > 0 && v.length <= 2000;
const esHttps = (v) => esTexto(v) && URL.canParse(v) && new URL(v).protocol === 'https:';

async function suscribir(pool, { endpoint, keys } = {}) {
  if (!esHttps(endpoint) || !esTexto(keys?.p256dh) || !esTexto(keys?.auth)) return responder(400, { error: 'suscripción inválida' });
  await pool.query(
    `INSERT INTO suscripciones_push (negocio_id, endpoint, p256dh, auth, sesion) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET
       negocio_id = EXCLUDED.negocio_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, sesion = EXCLUDED.sesion`,
    [negocioAdmin(), endpoint, keys.p256dh, keys.auth, huellaPassword()]
  );
  return SIN_CONTENIDO;
}

async function desuscribir(pool, { endpoint } = {}) {
  if (!esTexto(endpoint)) return responder(400, { error: 'suscripción inválida' });
  await pool.query('DELETE FROM suscripciones_push WHERE endpoint = $1 AND negocio_id = $2', [endpoint, negocioAdmin()]);
  return SIN_CONTENIDO;
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;
  if (event.httpMethod === 'GET') return responder(200, { clave_publica: clavePublica() });

  const pool = getPool();
  try {
    if (event.httpMethod === 'POST') return await suscribir(pool, leerCuerpo(event));
    if (event.httpMethod === 'DELETE') return await desuscribir(pool, leerCuerpo(event));
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-avisos:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
