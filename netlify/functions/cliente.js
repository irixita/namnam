import { getPool } from '../../db/client.js';
import { normalizarTelefono } from '../../public/pedido-reglas.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { esTelefonoMayorista } from '../lib/mayorista.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export async function handler(event) {
  const negocioId = event.queryStringParameters?.negocio_id;
  const telefono = event.queryStringParameters?.telefono;
  if (!/^[1-9]\d*$/.test(negocioId ?? '') || !telefono) {
    return { statusCode: 400, headers: JSON_HEADERS, body: JSON.stringify({ error: 'negocio_id y telefono son requeridos' }) };
  }

  const pool = getPool();
  try {
    if (await superaLimite(pool, { clave: 'cliente', ip: ipDe(event), max: 30, minutos: 15 })) return RESPUESTA_LIMITE;

    const clienteRes = await pool.query(
      'SELECT id, nombre FROM clientes WHERE negocio_id = $1 AND telefono = $2',
      [negocioId, normalizarTelefono(telefono)]
    );
    // Los datos de un mayorista solo se ven ingresando con su contraseña.
    if (clienteRes.rows.length === 0 || (await esTelefonoMayorista(pool, negocioId, telefono))) {
      return { statusCode: 404, headers: JSON_HEADERS, body: '{}' };
    }
    const cliente = clienteRes.rows[0];

    const direccionesRes = await pool.query(
      'SELECT id, etiqueta, direccion FROM direcciones_cliente WHERE cliente_id = $1 ORDER BY id',
      [cliente.id]
    );

    return {
      statusCode: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({ nombre: cliente.nombre, direcciones: direccionesRes.rows }),
    };
  } catch (err) {
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: 'error interno' }) };
  } finally {
    await pool.end();
  }
}
