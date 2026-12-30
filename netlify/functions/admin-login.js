import { getPool } from '../../db/client.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { COOKIE_VENCIDA, crearCookie, passwordCorrecta, SIN_CONFIGURAR } from '../lib/sesion.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function leerPassword(event) {
  try {
    return JSON.parse(event.body ?? '{}')?.password;
  } catch {
    return undefined;
  }
}

export async function handler(event) {
  if (event.httpMethod === 'DELETE') {
    return { statusCode: 204, headers: { 'Set-Cookie': COOKIE_VENCIDA }, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: JSON_HEADERS, body: JSON.stringify({ error: 'método no permitido' }) };
  }
  if (!process.env.ADMIN_PASSWORD) return SIN_CONFIGURAR;

  const ip = ipDe(event);
  const pool = getPool();
  try {
    if (await superaLimite(pool, { clave: 'login', ip, max: 10, minutos: 15 })) return RESPUESTA_LIMITE;
    if (!passwordCorrecta(leerPassword(event))) {
      return { statusCode: 401, headers: JSON_HEADERS, body: JSON.stringify({ error: 'La contraseña no es correcta.' }) };
    }
    await pool.query("DELETE FROM intentos WHERE clave = 'login' AND ip = $1", [ip ?? '']);
    const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() });
    return { statusCode: 204, headers: { 'Set-Cookie': cookie }, body: '' };
  } catch (err) {
    console.error('error en el ingreso:', err);
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: 'error interno' }) };
  } finally {
    await pool.end();
  }
}
