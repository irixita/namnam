import { getPool } from '../../db/client.js';
import { normalizarTelefono, telefonoCanonico } from '../../public/pedido-reglas.js';
import { crearInvitacion, quitarAcceso } from '../lib/mayorista.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';

const descuentoValido = (v) => typeof v === 'number' && v > 0 && v < 100;
const NO_EXISTE = responder(404, { error: 'No encontramos ese mayorista.' });
const INVALIDO = responder(400, { error: 'datos inválidos' });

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
  return responder(200, { negocio: { nombre: negocio.rows[0]?.nombre ?? '' }, mayoristas: rows });
}

async function registrar(pool, event) {
  const { nombre, telefono, descuento_pct: descuento } = leerCuerpo(event) ?? {};
  if (typeof nombre !== 'string' || !nombre.trim()) return responder(400, { error: 'Falta el nombre.' });
  const canonico = typeof telefono === 'string' ? telefonoCanonico(telefono) : '';
  if (canonico.length !== 10) return responder(400, { error: 'El teléfono tiene que tener código de área y número.' });
  if (!descuentoValido(descuento)) return responder(400, { error: 'El descuento tiene que ser mayor a 0 y menor a 100.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // El mismo cliente pudo dejar su número escrito de otra forma.
    const { rows } = await client.query(
      'SELECT id, telefono FROM clientes WHERE negocio_id = $1 AND right(telefono, 6) = $2 ORDER BY id',
      [negocioAdmin(), canonico.slice(-6)]
    );
    let id = rows.find((c) => telefonoCanonico(c.telefono) === canonico)?.id;
    if (id == null) {
      const nuevo = await client.query('INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3) RETURNING id', [
        negocioAdmin(),
        nombre.trim(),
        normalizarTelefono(telefono),
      ]);
      id = nuevo.rows[0].id;
    }
    await client.query(
      'INSERT INTO mayoristas (cliente_id, negocio_id, telefono_canonico, descuento_pct) VALUES ($1, $2, $3, $4)',
      [id, negocioAdmin(), canonico, descuento]
    );
    await client.query('UPDATE clientes SET nombre = $2 WHERE id = $1', [id, nombre.trim()]);
    await client.query('COMMIT');
    return responder(201, { id });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return responder(409, { error: 'Ese teléfono ya es de un mayorista.' });
    throw err;
  } finally {
    client.release();
  }
}

// El mayorista del negocio, o undefined.
async function buscar(pool, event) {
  const id = event.queryStringParameters?.id;
  if (!/^[1-9]\d{0,8}$/.test(id ?? '')) return undefined;
  const { rows } = await pool.query('SELECT cliente_id AS id, activo FROM mayoristas WHERE cliente_id = $1 AND negocio_id = $2', [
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

async function modificar(pool, event) {
  const mayorista = await buscar(pool, event);
  if (!mayorista) return NO_EXISTE;
  const cambios = Object.entries(leerCuerpo(event) ?? {});
  if (cambios.length !== 1) return INVALIDO;
  const [[clave, valor]] = cambios;
  if (clave === 'descuento_pct' && descuentoValido(valor)) {
    await pool.query('UPDATE mayoristas SET descuento_pct = $2 WHERE cliente_id = $1', [mayorista.id, valor]);
  } else if (clave === 'activo' && valor === false) {
    await quitarAcceso(pool, mayorista.id);
  } else if (clave === 'activo' && valor === true) {
    await pool.query('UPDATE mayoristas SET activo = true WHERE cliente_id = $1', [mayorista.id]);
  } else {
    return INVALIDO;
  }
  return responder(200, { [clave]: valor });
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return await listar(pool);
    if (event.httpMethod === 'PATCH') return await modificar(pool, event);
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
