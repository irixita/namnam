import { getPool } from '../../db/client.js';
import { errorTelefono, telefonoCanonico, telefonoValido } from '../../public/pedido-reglas.js';
import { borrarClaves, crearInvitacion, quitarAcceso, telefonoDeCuenta } from '../lib/mayorista.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

const descuentoValido = (v) => typeof v === 'number' && v > 0 && v < 100;
const NO_EXISTE = responder(404, { error: 'No encontramos ese mayorista.' });

async function listar(pool) {
  const { rows } = await pool.query(
    `SELECT c.id, c.nombre, c.telefono, m.descuento_pct::float8 AS descuento_pct, m.activo,
       CASE WHEN k.password_hash IS NOT NULL THEN 'listo'
            WHEN k.invitacion_vence > now() THEN 'invitado'
            ELSE 'sin_invitar' END AS acceso,
       COALESCE(sum(p.total) FILTER (WHERE p.estado = 'entregado'), 0)::float8 AS debe,
       (count(p.id) FILTER (WHERE p.estado = 'entregado'))::int AS debe_pedidos,
       COALESCE(sum(p.total) FILTER (WHERE p.estado <> 'entregado'), 0)::float8 AS en_camino,
       (count(p.id) FILTER (WHERE p.estado <> 'entregado'))::int AS en_camino_pedidos
     FROM mayoristas m
     JOIN clientes c ON c.id = m.cliente_id
     LEFT JOIN mayorista_claves k ON k.cliente_id = m.cliente_id
     LEFT JOIN pedidos p ON p.cliente_id = m.cliente_id AND p.mayorista AND NOT p.pagado AND p.estado <> 'cancelado'
     WHERE m.negocio_id = $1
     GROUP BY c.id, m.cliente_id, k.cliente_id
     ORDER BY debe DESC, c.nombre, c.id`,
    [negocioAdmin()]
  );
  const negocio = await pool.query('SELECT nombre FROM negocios WHERE id = $1', [negocioAdmin()]);
  const solicitudes = await pool.query(
    'SELECT id, nombre, telefono_canonico AS telefono, creado_en FROM solicitudes_mayorista WHERE negocio_id = $1 ORDER BY id',
    [negocioAdmin()]
  );
  return responder(200, { negocio: { nombre: negocio.rows[0]?.nombre ?? '' }, mayoristas: rows, solicitudes: solicitudes.rows });
}

// El texto del primer dato inválido, o null.
function errorEn({ nombre, telefono, descuento_pct: descuento }) {
  if (nombre !== undefined && (typeof nombre !== 'string' || !nombre.trim())) return 'Falta el nombre.';
  if (telefono !== undefined && typeof telefono !== 'string') return 'Falta el teléfono.';
  if (telefono !== undefined && !telefonoValido(telefono)) return errorTelefono(telefono);
  if (descuento !== undefined && !descuentoValido(descuento)) return 'El descuento tiene que ser mayor a 0 y menor a 100.';
  return null;
}

async function enTransaccion(pool, accion) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const respuesta = await accion(client);
    await client.query('COMMIT');
    return respuesta;
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return responder(409, { error: 'Ese teléfono ya es de un mayorista.' });
    throw err;
  } finally {
    client.release();
  }
}

// Los clientes que dejaron ese mismo número, escrito de cualquier forma.
async function clientesCon(client, canonico) {
  const { rows } = await client.query(
    'SELECT id, telefono FROM clientes WHERE negocio_id = $1 AND right(telefono, 6) = $2 ORDER BY id FOR UPDATE',
    [negocioAdmin(), canonico.slice(-6)]
  );
  return rows.filter((c) => telefonoCanonico(c.telefono) === canonico).map((c) => c.id);
}

// Pasa a la cuenta los pedidos y direcciones que ese número ya tenía. Si
// quedaran sueltos, cualquiera los vería escribiendo el teléfono en la tienda.
async function unir(client, id, canonico) {
  const otros = (await clientesCon(client, canonico)).filter((otro) => otro !== id);
  await client.query('UPDATE pedidos SET cliente_id = $1 WHERE cliente_id = ANY($2)', [id, otros]);
  await client.query('UPDATE direcciones_cliente SET cliente_id = $1 WHERE cliente_id = ANY($2)', [id, otros]);
  await client.query('DELETE FROM clientes WHERE id = ANY($1)', [otros]);
  await client.query('UPDATE clientes SET telefono = $2 WHERE id = $1', [id, telefonoDeCuenta(canonico)]);
}

async function registrar(pool, event) {
  const { nombre = null, telefono = null, descuento_pct = null } = leerCuerpo(event) ?? {};
  const error = errorEn({ nombre, telefono, descuento_pct });
  if (error) return responder(400, { error });
  const canonico = telefonoCanonico(telefono);

  return enTransaccion(pool, async (client) => {
    let [id] = await clientesCon(client, canonico);
    if (id == null) {
      const { rows } = await client.query('INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3) RETURNING id', [
        negocioAdmin(),
        nombre.trim(),
        telefonoDeCuenta(canonico),
      ]);
      id = rows[0].id;
    }
    await client.query(
      'INSERT INTO mayoristas (cliente_id, negocio_id, telefono_canonico, descuento_pct) VALUES ($1, $2, $3, $4)',
      [id, negocioAdmin(), canonico, descuento_pct]
    );
    await unir(client, id, canonico);
    await client.query('UPDATE clientes SET nombre = $2 WHERE id = $1', [id, nombre.trim()]);
    await client.query('DELETE FROM solicitudes_mayorista WHERE negocio_id = $1 AND telefono_canonico = $2', [negocioAdmin(), canonico]);
    return responder(201, { id });
  });
}

// El mayorista del negocio, o undefined.
async function buscar(pool, event) {
  const id = event.queryStringParameters?.id;
  if (!/^[1-9]\d{0,8}$/.test(id ?? '')) return undefined;
  const { rows } = await pool.query('SELECT cliente_id AS id, activo, telefono_canonico FROM mayoristas WHERE cliente_id = $1 AND negocio_id = $2', [
    id,
    negocioAdmin(),
  ]);
  return rows[0];
}

async function invitar(pool, event) {
  const mayorista = await buscar(pool, event);
  if (!mayorista) return NO_EXISTE;
  if (!mayorista.activo) return responder(409, { error: 'Primero volvé a darle acceso.' });
  return responder(200, { token: await crearInvitacion(pool, mayorista.id) });
}

const DATOS = ['nombre', 'telefono', 'descuento_pct'];

async function corregir(pool, mayorista, { nombre, telefono, descuento_pct: descuento }) {
  return enTransaccion(pool, async (client) => {
    if (nombre !== undefined) await client.query('UPDATE clientes SET nombre = $2 WHERE id = $1', [mayorista.id, nombre.trim()]);
    if (descuento !== undefined) {
      await client.query('UPDATE mayoristas SET descuento_pct = $2 WHERE cliente_id = $1', [mayorista.id, descuento]);
    }
    const canonico = telefono === undefined ? mayorista.telefono_canonico : telefonoCanonico(telefono);
    if (canonico !== mayorista.telefono_canonico) {
      await client.query('UPDATE mayoristas SET telefono_canonico = $2 WHERE cliente_id = $1', [mayorista.id, canonico]);
      await unir(client, mayorista.id, canonico);
      // Quien tenía el número equivocado pudo haber usado la invitación.
      await borrarClaves(client, mayorista.id);
    }
    return responder(200, { id: mayorista.id });
  });
}

async function modificar(pool, event) {
  const mayorista = await buscar(pool, event);
  if (!mayorista) return NO_EXISTE;
  const cambios = leerCuerpo(event) ?? {};
  const claves = Object.keys(cambios);
  if (claves.length === 1 && typeof cambios.activo === 'boolean') {
    if (cambios.activo) await pool.query('UPDATE mayoristas SET activo = true WHERE cliente_id = $1', [mayorista.id]);
    else await quitarAcceso(pool, mayorista.id);
    return responder(200, { activo: cambios.activo });
  }
  if (!claves.length || !claves.every((c) => DATOS.includes(c))) return responder(400, { error: 'datos inválidos' });
  const error = errorEn(cambios);
  return error ? responder(400, { error }) : corregir(pool, mayorista, cambios);
}

async function rechazarSolicitud(pool, event) {
  const id = event.queryStringParameters?.solicitud;
  if (!/^[1-9]\d{0,8}$/.test(id ?? '')) return responder(400, { error: 'datos inválidos' });
  await pool.query('DELETE FROM solicitudes_mayorista WHERE id = $1 AND negocio_id = $2', [id, negocioAdmin()]);
  return responder(200, { id: Number(id) });
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return await listar(pool);
    if (event.httpMethod === 'PATCH') return await modificar(pool, event);
    if (event.httpMethod === 'DELETE') return await rechazarSolicitud(pool, event);
    if (event.httpMethod === 'POST') {
      return await (event.queryStringParameters?.accion === 'invitar' ? invitar(pool, event) : registrar(pool, event));
    }
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-mayoristas:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
