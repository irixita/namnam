import { getPool } from '../../db/client.js';
import {
  esFechaCalendarioValida,
  formatFecha,
  MOTIVO_SIN_TIEMPO,
  normalizarTelefono,
  opcionesEntrega,
  validarFecha,
} from '../../public/pedido-reglas.js';
import { avisarPedidoNuevo } from '../lib/avisos.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { sesionMayorista } from '../lib/mayorista.js';
import {
  cargarItems,
  cargarNegocio,
  cotizar,
  exigirTotalVisto,
  fail,
  guardarPedido,
  PRECIO,
  resolverDireccion,
  ValidationError,
} from '../lib/pedidos.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const TIPOS_ENTREGA = ['retiro', 'envio'];

// Cada 15 minutos. El que cuida a los clientes es el del teléfono; el de la
// conexión es alto porque mucha gente comparte una (la red del celular, un
// edificio), y solo frena a quien inventa un teléfono por pedido.
const MAX_POR_TELEFONO = 5;
const MAX_POR_CONEXION = 60;

// Con estos códigos, la página sabe que tiene que volver a pedir los horarios,
// el ingreso o los precios.
const ENTREGA = 'entrega';
const SESION = 'sesion';

// Si la sesión se cerró no se cobra el precio común sin avisar: se rechaza.
async function exigirSesion(client, event, negocioId) {
  const sesion = await sesionMayorista(client, event, negocioId);
  if (sesion) return sesion;
  throw Object.assign(new ValidationError('Tu sesión se cerró. Ingresá de nuevo para seguir.'), {
    codigo: SESION,
    statusCode: 401,
  });
}

function exigirMinimo(negocio, subtotal) {
  const minimo = Number(negocio.minimo_mayorista ?? 0);
  if (subtotal < minimo) fail(`La compra mínima mayorista es de $${minimo.toLocaleString('es-AR')}.`, PRECIO);
}

async function validarEntrega(client, negocioId, { tipoEntrega, fechaEntrega, horaEntrega }) {
  const negocio = await cargarNegocio(client, negocioId);
  const horarios = (await client.query(
    'SELECT dia_semana, hora_desde, hora_hasta FROM horarios_atencion WHERE negocio_id = $1',
    [negocioId]
  )).rows;
  const diasBloqueados = (await client.query('SELECT fecha FROM dias_bloqueados WHERE negocio_id = $1', [negocioId]))
    .rows.map((r) => r.fecha.toISOString().slice(0, 10));

  const ahora = new Date();
  const resultado = validarFecha({
    fecha: fechaEntrega,
    horariosAtencion: horarios,
    diasBloqueados,
    horarioCorte: negocio.horario_corte,
    ahora,
  });
  if (!resultado.valida) fail(resultado.motivo, ENTREGA);

  const modo = tipoEntrega === 'envio' ? negocio.tiempo_envio : negocio.tiempo_retiro;
  const { disponible, franjas } = opcionesEntrega({
    fecha: fechaEntrega,
    modo,
    horariosAtencion: horarios,
    franjaMinutos: negocio.franja_minutos,
    anticipacionMinutos: negocio.anticipacion_minutos,
    ahora,
  });
  if (!disponible) fail(MOTIVO_SIN_TIEMPO, ENTREGA);
  if (modo === 'dia') return { negocio, franja: null };

  const franja = franjas.find((f) => f.desde === horaEntrega);
  if (!franja) fail('Ese horario no está disponible. Elegí otro.', ENTREGA);
  return { negocio, franja };
}

// Nunca toca a un mayorista: su teléfono se guarda con + (telefonoDeCuenta).
async function upsertCliente(client, negocioId, nombre, telefono) {
  const { rows } = await client.query(
    `INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3)
     ON CONFLICT (negocio_id, telefono) DO UPDATE SET nombre = EXCLUDED.nombre
     RETURNING id, de_confianza`,
    [negocioId, nombre, telefono]
  );
  return rows[0];
}

// Va después de upsertCliente: esa fila queda tomada hasta el COMMIT, así que
// dos pedidos simultáneos del mismo teléfono se cuentan de a uno.
async function limitarPorTelefono(client, cliente) {
  if (cliente.de_confianza) return;
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM pedidos
     WHERE cliente_id = $1 AND canal_origen = 'publico' AND creado_en > now() - interval '15 minutes'`,
    [cliente.id]
  );
  if (rows[0].n >= MAX_POR_TELEFONO) {
    throw Object.assign(
      new ValidationError('Ya recibimos varios pedidos con este teléfono. Esperá unos minutos y probá de nuevo.'),
      { statusCode: 429 }
    );
  }
}

export async function handler(event) {
  let body;
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    return { statusCode: 400, headers: JSON_HEADERS, body: JSON.stringify({ error: 'cuerpo inválido' }) };
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    // Antes del BEGIN: un ROLLBACK no debe borrar el intento registrado.
    if (await superaLimite(client, { clave: 'pedido', ip: ipDe(event), max: MAX_POR_CONEXION, minutos: 15 })) return RESPUESTA_LIMITE;

    const {
      negocio_id: negocioIdRaw,
      cliente_nombre: clienteNombre,
      cliente_telefono: clienteTelefonoRaw,
      tipo_entrega: tipoEntrega,
      direccion,
      fecha_entrega: fechaEntrega,
      hora_entrega: horaEntrega,
      items,
      como_mayorista: comoMayorista,
      total_visto: totalVisto,
    } = body;

    if (
      !/^[1-9]\d*$/.test(String(negocioIdRaw ?? '')) ||
      (comoMayorista !== true && (!clienteNombre || !clienteTelefonoRaw)) ||
      !TIPOS_ENTREGA.includes(tipoEntrega) ||
      !esFechaCalendarioValida(fechaEntrega) ||
      !Array.isArray(items) ||
      items.length === 0
    ) {
      fail('faltan datos del pedido');
    }
    const negocioId = Number(negocioIdRaw);
    const sesion = comoMayorista === true ? await exigirSesion(client, event, negocioId) : null;
    const clienteTelefono = sesion ? null : normalizarTelefono(clienteTelefonoRaw);
    if (!sesion && !clienteTelefono) fail('faltan datos del pedido');

    await client.query('BEGIN');

    const { negocio, franja } = await validarEntrega(client, negocioId, { tipoEntrega, fechaEntrega, horaEntrega });

    const cargados = await cargarItems(client, negocioId, items);
    const cotizado = cotizar(negocio, cargados, { descuentoMayorista: sesion?.descuento_pct, tipoEntrega });
    const { subtotal, total } = cotizado;

    exigirTotalVisto(totalVisto, total);
    if (sesion) exigirMinimo(negocio, subtotal);

    let clienteId = sesion?.cliente_id;
    if (!sesion) {
      const cliente = await upsertCliente(client, negocioId, clienteNombre, clienteTelefono);
      await limitarPorTelefono(client, cliente);
      clienteId = cliente.id;
    }
    const direccionId = await resolverDireccion(client, clienteId, tipoEntrega, direccion);

    const pedidoId = await guardarPedido(client, cotizado, {
      negocio_id: negocioId,
      cliente_id: clienteId,
      canal_origen: 'publico',
      tipo_entrega: tipoEntrega,
      direccion_id: direccionId,
      fecha_entrega: fechaEntrega,
      entrega_desde: franja?.desde ?? null,
      entrega_hasta: franja?.hasta ?? null,
      mayorista: sesion !== null,
    });

    await client.query('COMMIT');
    await avisarPedidoNuevo(client, negocioId, {
      pedidoId,
      clienteNombre: sesion?.nombre ?? clienteNombre,
      cuando: formatFecha(fechaEntrega) + (franja ? `, de ${franja.desde} a ${franja.hasta} hs` : ''),
      total,
    });
    return {
      statusCode: 201,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        pedido_id: pedidoId,
        total,
        entrega_desde: franja?.desde ?? null,
        entrega_hasta: franja?.hasta ?? null,
      }),
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err instanceof ValidationError) {
      return {
        statusCode: err.statusCode ?? 400,
        headers: JSON_HEADERS,
        body: JSON.stringify({ error: err.message, codigo: err.codigo }),
      };
    }
    console.error('error creando pedido:', err);
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: 'error interno' }) };
  } finally {
    client.release();
    await pool.end();
  }
}
