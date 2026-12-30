import { getPool } from '../../db/client.js';
import { esFechaCalendarioValida } from '../../public/pedido-reglas.js';
import { crearPedidoAMano, datosParaCargar } from '../lib/pedido-a-mano.js';
import { ValidationError } from '../lib/pedidos.js';
import { leerCuerpo, responder } from '../lib/respuestas.js';
import { negocioAdmin, requerirAdmin } from '../lib/sesion.js';
import { enTransaccion } from '../lib/transaccion.js';

const ESTADOS = ['pendiente', 'en_preparacion', 'listo', 'entregado', 'cancelado'];
const METODOS_PAGO = ['efectivo', 'transferencia'];
const MAX_DIAS = 100;
const MAX_INT = 2147483647;

const SELECT_PEDIDOS = `
  SELECT p.id, p.creado_en,
    to_char(p.fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega,
    to_char(p.entrega_desde, 'HH24:MI') AS entrega_desde,
    to_char(p.entrega_hasta, 'HH24:MI') AS entrega_hasta,
    p.tipo_entrega, d.direccion, p.estado, p.canal_origen, p.pagado, p.metodo_pago, p.mayorista,
    p.subtotal, p.costo_envio, p.total,
    json_build_object(
      'id', c.id, 'nombre', c.nombre, 'telefono', c.telefono,
      'frecuente', (SELECT count(*) >= 3 FROM pedidos p2 WHERE p2.cliente_id = c.id AND p2.estado <> 'cancelado')
    ) AS cliente,
    COALESCE((
      SELECT json_agg(json_build_object(
        'producto_id', pr.id, 'nombre', pr.nombre, 'cantidad', pi.cantidad,
        'opciones', COALESCE((
          SELECT json_agg(json_strip_nulls(json_build_object('parte', x.parte, 'nombre', x.nombre, 'cantidad', x.cantidad)) ORDER BY x.orden, x.nombre)
          FROM (
            SELECT o.parte, o.nombre, min(o.orden) AS orden, sum(po.cantidad)::int AS cantidad
            FROM pedido_item_opciones po JOIN opciones o ON o.id = po.opcion_id
            WHERE po.pedido_item_id = pi.id GROUP BY o.parte, o.nombre
          ) x
        ), '[]'::json)
      ) ORDER BY pi.id)
      FROM pedido_items pi JOIN productos pr ON pr.id = pi.producto_id
      WHERE pi.pedido_id = p.id
    ), '[]'::json) AS items
  FROM pedidos p
  JOIN clientes c ON c.id = p.cliente_id
  LEFT JOIN direcciones_cliente d ON d.id = p.direccion_id
  WHERE p.negocio_id = $1`;

function aPedido(fila) {
  return { ...fila, subtotal: Number(fila.subtotal), costo_envio: Number(fila.costo_envio), total: Number(fila.total) };
}

async function buscarPedido(pool, id) {
  const { rows } = await pool.query(`${SELECT_PEDIDOS} AND p.id = $2`, [negocioAdmin(), id]);
  return rows.length ? aPedido(rows[0]) : null;
}

// Con abiertos=1 suma los que falta entregar aunque estén fuera del rango:
// ningún pedido pendiente puede quedar escondido por su fecha.
async function listar(pool, { desde, hasta, abiertos, por_cobrar: porCobrar, para_cargar: paraCargar } = {}) {
  if (paraCargar === '1') return responder(200, await datosParaCargar(pool, negocioAdmin()));
  if (porCobrar !== undefined) return listarPorCobrar(pool, porCobrar);
  if (!esFechaCalendarioValida(desde) || !esFechaCalendarioValida(hasta)) return responder(400, { error: 'fechas inválidas' });
  const dias = (Date.parse(hasta) - Date.parse(desde)) / 86400000;
  if (dias < 0 || dias > MAX_DIAS) return responder(400, { error: 'rango de fechas inválido' });

  const { rows } = await pool.query(
    `${SELECT_PEDIDOS} AND (p.fecha_entrega BETWEEN $2 AND $3 OR ($4 AND p.estado NOT IN ('entregado', 'cancelado')))
     ORDER BY p.fecha_entrega, p.entrega_desde NULLS LAST, p.id`,
    [negocioAdmin(), desde, hasta, abiertos === '1']
  );
  return responderPedidos(pool, rows);
}

async function responderPedidos(pool, rows) {
  const negocio = await pool.query('SELECT nombre FROM negocios WHERE id = $1', [negocioAdmin()]);
  return responder(200, { negocio: { nombre: negocio.rows[0]?.nombre ?? '' }, pedidos: rows.map(aPedido) });
}

// Lo que un mayorista todavía no pagó, entregado o no.
async function listarPorCobrar(pool, clienteId) {
  if (!/^[1-9]\d{0,8}$/.test(clienteId)) return responder(400, { error: 'id inválido' });
  const { rows } = await pool.query(
    `${SELECT_PEDIDOS} AND p.cliente_id = $2 AND p.mayorista AND NOT p.pagado AND p.estado <> 'cancelado'
     ORDER BY p.fecha_entrega, p.entrega_desde NULLS LAST, p.id`,
    [negocioAdmin(), clienteId]
  );
  return responderPedidos(pool, rows);
}

async function cambiarEstado(pool, id, { estado, estado_anterior: anterior }) {
  if (!ESTADOS.includes(estado)) return responder(400, { error: 'estado inválido' });
  // La condición va en el UPDATE: si otra persona lo cambió antes, no lo pisa.
  const { rowCount } = await pool.query(
    'UPDATE pedidos SET estado = $1 WHERE id = $2 AND negocio_id = $3 AND ($4::text IS NULL OR estado = $4)',
    [estado, id, negocioAdmin(), anterior ?? null]
  );
  const pedido = await buscarPedido(pool, id);
  if (!pedido) return responder(404, { error: 'pedido inexistente' });
  if (rowCount === 0) return responder(409, { error: 'Otra persona ya cambió este pedido. Fijate cómo quedó.', pedido });
  return responder(200, { pedido });
}

async function cambiarPago(pool, id, { pagado, metodo_pago: metodo }) {
  if (typeof pagado !== 'boolean') return responder(400, { error: 'pago inválido' });
  if (pagado && !METODOS_PAGO.includes(metodo)) return responder(400, { error: 'elegí efectivo o transferencia' });
  await pool.query('UPDATE pedidos SET pagado = $1, metodo_pago = $2 WHERE id = $3 AND negocio_id = $4', [
    pagado,
    pagado ? metodo : null,
    id,
    negocioAdmin(),
  ]);
  const pedido = await buscarPedido(pool, id);
  return pedido ? responder(200, { pedido }) : responder(404, { error: 'pedido inexistente' });
}

// Un pedido que llegó por WhatsApp, por teléfono o en el local.
async function cargar(pool, event) {
  try {
    const id = await enTransaccion(pool, (client) => crearPedidoAMano(client, negocioAdmin(), leerCuerpo(event)));
    return responder(201, { pedido: await buscarPedido(pool, id) });
  } catch (err) {
    if (err instanceof ValidationError) return responder(err.statusCode ?? 400, { error: err.message, codigo: err.codigo });
    throw err;
  }
}

async function modificar(pool, event) {
  const id = event.queryStringParameters?.id;
  if (!/^[1-9]\d*$/.test(id ?? '') || Number(id) > MAX_INT) return responder(400, { error: 'id inválido' });
  const cuerpo = leerCuerpo(event);
  if (cuerpo && 'estado' in cuerpo) return cambiarEstado(pool, id, cuerpo);
  if (cuerpo && 'pagado' in cuerpo) return cambiarPago(pool, id, cuerpo);
  return responder(400, { error: 'no hay cambios para guardar' });
}

export async function handler(event) {
  const rechazo = requerirAdmin(event);
  if (rechazo) return rechazo;

  const pool = getPool();
  try {
    if (event.httpMethod === 'GET') return await listar(pool, event.queryStringParameters ?? {});
    if (event.httpMethod === 'POST') return await cargar(pool, event);
    if (event.httpMethod === 'PATCH') return await modificar(pool, event);
    return responder(405, { error: 'método no permitido' });
  } catch (err) {
    console.error('error en admin-pedidos:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
