import { getPool } from '../../db/client.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { abrirSesion, passwordValida, usarInvitacion, verInvitacion } from '../lib/mayorista.js';
import { conCookie, leerCuerpo, responder, responderPrivado } from '../lib/respuestas.js';

const NO_SIRVE = responder(410, { error: 'Esta invitación ya no sirve. Pedí una nueva.' });

export async function handler(event) {
  if (event.httpMethod !== 'POST') return responder(405, { error: 'método no permitido' });
  const cuerpo = leerCuerpo(event) ?? {};
  const { token, password } = cuerpo;

  const pool = getPool();
  try {
    if (await superaLimite(pool, { clave: 'invitacion', ip: ipDe(event), max: 30, minutos: 15 })) return RESPUESTA_LIMITE;
    const nombre = typeof token === 'string' ? await verInvitacion(pool, token) : null;
    if (nombre == null) return NO_SIRVE;
    if (!('password' in cuerpo)) return responderPrivado(200, { nombre });
    if (!passwordValida(password)) {
      return responder(400, { error: 'La contraseña tiene que tener 8 caracteres o más.' });
    }
    const clienteId = await usarInvitacion(pool, token, password);
    return clienteId == null ? NO_SIRVE : conCookie(await abrirSesion(pool, clienteId));
  } catch (err) {
    console.error('error en mayorista-invitacion:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
