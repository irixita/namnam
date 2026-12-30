import { getPool } from '../../db/client.js';
import { telefonoCanonico } from '../../public/pedido-reglas.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { abrirSesion, cerrarSesion, COOKIE_MAYORISTA_VENCIDA, ingresar } from '../lib/mayorista.js';
import { conCookie, leerCuerpo, responder, responderPrivado } from '../lib/respuestas.js';

const LIMITE = { max: 10, minutos: 15 };

async function entrar(pool, event) {
  const { negocio_id: negocioId, telefono, password } = leerCuerpo(event) ?? {};
  const validos =
    /^[1-9]\d{0,8}$/.test(String(negocioId ?? '')) && typeof telefono === 'string' && typeof password === 'string' && password.length <= 200;

  const intentos = [['mayorista', ipDe(event)]];
  if (validos) intentos.push(['mayorista-tel', `${negocioId}:${telefonoCanonico(telefono)}`]);
  for (const [clave, ip] of intentos) {
    if (await superaLimite(pool, { clave, ip, ...LIMITE })) return RESPUESTA_LIMITE;
  }

  const clienteId = validos ? await ingresar(pool, { negocioId, telefono, password }) : null;
  if (clienteId == null) return responderPrivado(401, { error: 'El teléfono o la contraseña no son correctos.' });
  for (const [clave, ip] of intentos) {
    await pool.query('DELETE FROM intentos WHERE clave = $1 AND ip = $2', [clave, ip ?? '']);
  }
  return conCookie(await abrirSesion(pool, clienteId));
}

export async function handler(event) {
  const pool = getPool();
  try {
    if (event.httpMethod === 'POST') return await entrar(pool, event);
    if (event.httpMethod === 'DELETE') {
      await cerrarSesion(pool, event);
      return conCookie(COOKIE_MAYORISTA_VENCIDA);
    }
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en mayorista-ingreso:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
