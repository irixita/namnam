import { getPool } from '../../db/client.js';
import { telefonoCanonico, telefonoValido } from '../../public/pedido-reglas.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

const esModo = (v) => v === 'franja' || v === 'dia';
const VALIDOS = {
  tiempo_retiro: esModo,
  tiempo_envio: esModo,
  franja_minutos: (v) => [60, 120, 180, 240].includes(v),
  anticipacion_minutos: (v) => Number.isInteger(v) && v >= 0 && v <= 20160,
  minimo_mayorista: (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0),
  telefono: (v) => v === null || (typeof v === 'string' && telefonoValido(v)),
};
// El WhatsApp se guarda completo: así lo necesitan los links de la tienda.
const aGuardar = (clave, valor) => (clave === 'telefono' && valor !== null ? `549${telefonoCanonico(valor)}` : valor);

async function leer(pool) {
  const negocio = await pool.query(
    `SELECT tiempo_retiro, tiempo_envio, franja_minutos, anticipacion_minutos, horario_corte,
       minimo_mayorista::float8 AS minimo_mayorista, telefono
     FROM negocios WHERE id = $1`,
    [negocioAdmin()]
  );
  const horarios = await pool.query(
    'SELECT dia_semana, hora_desde, hora_hasta FROM horarios_atencion WHERE negocio_id = $1 ORDER BY dia_semana, hora_desde',
    [negocioAdmin()]
  );
  const bloqueados = await pool.query(
    "SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha FROM dias_bloqueados WHERE negocio_id = $1 ORDER BY fecha",
    [negocioAdmin()]
  );
  return responder(200, {
    ...negocio.rows[0],
    horarios_atencion: horarios.rows,
    dias_bloqueados: bloqueados.rows.map((r) => r.fecha),
  });
}

async function guardar(pool, event) {
  const cambios = Object.entries(leerCuerpo(event) ?? {});
  if (!cambios.length || !cambios.every(([clave, valor]) => Object.hasOwn(VALIDOS, clave) && VALIDOS[clave](valor))) {
    return responder(400, { error: 'ajustes inválidos' });
  }
  // Los nombres de columna salen de VALIDOS, no del pedido.
  await pool.query(
    `UPDATE negocios SET ${cambios.map(([clave], i) => `${clave} = $${i + 2}`).join(', ')} WHERE id = $1`,
    [negocioAdmin(), ...cambios.map(([clave, valor]) => aGuardar(clave, valor))]
  );
  return leer(pool);
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return await leer(pool);
    if (event.httpMethod === 'PATCH') return await guardar(pool, event);
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-ajustes:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
