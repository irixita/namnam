import { getPool } from '../../db/client.js';
import { errorTelefono, telefonoCanonico, telefonoValido } from '../../public/pedido-reglas.js';
import { avisarSolicitud } from '../lib/avisos.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';

const esTexto = (v) => typeof v === 'string' && v.trim() !== '';

// Contesta lo mismo si ese teléfono ya es de un mayorista: si no, cualquiera
// podría averiguar quiénes son.
export async function handler(event) {
  if (event.httpMethod !== 'POST') return responder(405, { error: 'método no permitido' });
  const { negocio_id: negocioId, nombre, telefono } = leerCuerpo(event) ?? {};
  // Antes de contar el intento: equivocarse al escribir no gasta ninguno.
  if (!esTexto(nombre) || nombre.trim().length > 80) return responder(400, { error: 'Escribí tu nombre o el de tu negocio.' });
  if (!esTexto(telefono)) return responder(400, { error: 'Escribí tu teléfono.' });
  if (!telefonoValido(telefono)) return responder(400, { error: errorTelefono(telefono) });
  if (!/^[1-9]\d{0,8}$/.test(String(negocioId ?? ''))) return responder(400, { error: 'datos inválidos' });

  const pool = getPool();
  try {
    if (await superaLimite(pool, { clave: 'solicitud-mayorista', ip: ipDe(event), max: 5, minutos: 60 })) return RESPUESTA_LIMITE;
    const { rows } = await pool.query(
      `INSERT INTO solicitudes_mayorista (negocio_id, nombre, telefono_canonico)
       SELECT n.id, $2, $3 FROM negocios n
       WHERE n.id = $1 AND NOT EXISTS (SELECT 1 FROM mayoristas m WHERE m.negocio_id = n.id AND m.telefono_canonico = $3)
       ON CONFLICT (negocio_id, telefono_canonico) DO UPDATE SET nombre = EXCLUDED.nombre
       RETURNING (xmax = 0) AS nueva`,
      [negocioId, nombre.trim(), telefonoCanonico(telefono)]
    );
    if (rows[0]?.nueva) await avisarSolicitud(pool, negocioId, nombre.trim());
    return responder(200, { ok: true });
  } catch (err) {
    console.error('error en mayorista-solicitud:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
