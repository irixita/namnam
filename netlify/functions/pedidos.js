import { getPool } from '../../db/client.js';
import {
  calcularTotal,
  esFechaCalendarioValida,
  seleccionValida,
  formatFecha,
  MOTIVO_SIN_TIEMPO,
  normalizarTelefono,
  opcionesEntrega,
  validarFecha,
} from '../../public/pedido-reglas.js';
import { avisarPedidoNuevo } from '../lib/avisos.js';
import { ipDe, RESPUESTA_LIMITE, superaLimite } from '../lib/limite.js';
import { sesionMayorista } from '../lib/mayorista.js';
import { precioDe } from '../../public/precios.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const TIPOS_ENTREGA = ['retiro', 'envio'];

class ValidationError extends Error {}

function fail(msg, codigo) {
  throw Object.assign(new ValidationError(msg), { codigo });
}

// Cada 15 minutos. El que cuida a los clientes es el del teléfono; el de la
// conexión es alto porque mucha gente comparte una (la red del celular, un
// edificio), y solo frena a quien inventa un teléfono por pedido.
const MAX_POR_TELEFONO = 5;
const MAX_POR_CONEXION = 60;

// Con estos códigos, la página sabe que tiene que volver a pedir los horarios,
// el ingreso o los precios.
const ENTREGA = 'entrega';
const SESION = 'sesion';
const PRECIO = 'precio';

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

// La página pudo quedar abierta con precios viejos: nadie paga un total que no vio.
function exigirTotalVisto(totalVisto, total) {
  if (totalVisto === undefined || Math.abs(Number(totalVisto) - total) < 0.01) return;
  throw Object.assign(new ValidationError('Cambiaron los precios. Revisá el total y volvé a confirmar.'), {
    codigo: PRECIO,
    statusCode: 409,
  });
}

async function cargarNegocio(client, negocioId) {
  const { rows } = await client.query('SELECT * FROM negocios WHERE id = $1', [negocioId]);
  if (rows.length === 0) fail('negocio inválido');
  return rows[0];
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

function seleccionDeOpciones(item, producto) {
  return item.opciones ?? (producto.reparto_opciones === 'independiente' ? [] : {});
}

async function cargarYValidarItem(client, negocioId, item) {
  if (!item || !Number.isInteger(item.producto_id)) fail('item de pedido inválido');
  if (!Number.isInteger(item.cantidad) || item.cantidad < 1) fail('la cantidad debe ser un entero positivo');

  const { rows } = await client.query('SELECT * FROM productos WHERE id = $1 AND negocio_id = $2', [
    item.producto_id,
    negocioId,
  ]);
  if (rows.length === 0) fail('producto inválido');
  const producto = rows[0];
  if (!producto.disponible || producto.oculto) fail(`"${producto.nombre}" ya no está disponible.`, PRECIO);

  const seleccion = seleccionDeOpciones(item, producto);

  if (producto.max_opciones > 0) {
    const { rows: opciones } = await client.query('SELECT id, parte FROM opciones WHERE producto_id = $1 AND activa', [producto.id]);
    const opcionesValidas = new Set(opciones.map((o) => o.id));
    const idsUsados = Array.isArray(seleccion)
      ? seleccion.filter((id) => id != null)
      : Object.keys(seleccion).map(Number);
    for (const opcionId of idsUsados) {
      if (!opcionesValidas.has(opcionId)) fail(`Una de las opciones de "${producto.nombre}" ya no está disponible.`, PRECIO);
    }

    const vale = seleccionValida({
      cantidad: item.cantidad,
      unidades: producto.unidades,
      partes: producto.partes,
      opciones,
      maxOpciones: producto.max_opciones,
      repartoOpciones: producto.reparto_opciones,
      seleccion,
    });
    if (!vale) fail(`Volvé a elegir las opciones de "${producto.nombre}".`, PRECIO);
  }

  return { producto, item };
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

async function resolverDireccion(client, clienteId, tipoEntrega, direccion) {
  if (tipoEntrega !== 'envio') return null;
  if (!direccion) fail('la dirección es requerida para envío');

  if (direccion.id) {
    const { rows } = await client.query('SELECT id FROM direcciones_cliente WHERE id = $1 AND cliente_id = $2', [
      direccion.id,
      clienteId,
    ]);
    if (rows.length === 0) fail('la dirección no corresponde a este cliente');
    return rows[0].id;
  }

  if (!direccion.direccion) fail('la dirección es requerida para envío');
  const existente = await client.query(
    'SELECT id FROM direcciones_cliente WHERE cliente_id = $1 AND direccion = $2',
    [clienteId, direccion.direccion]
  );
  if (existente.rows.length > 0) return existente.rows[0].id;

  const { rows } = await client.query(
    'INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion) VALUES ($1, $2, $3) RETURNING id',
    [clienteId, direccion.etiqueta || 'Dirección', direccion.direccion]
  );
  return rows[0].id;
}

async function insertarOpciones(client, pedidoItemId, producto, item) {
  const seleccion = seleccionDeOpciones(item, producto);
  if (producto.max_opciones === 0) return;
  if (producto.reparto_opciones === 'independiente') {
    for (let i = 0; i < seleccion.length; i++) {
      const opcionId = seleccion[i];
      if (opcionId == null) continue;
      await client.query(
        'INSERT INTO pedido_item_opciones (pedido_item_id, unidad_indice, opcion_id, cantidad) VALUES ($1, $2, $3, 1)',
        [pedidoItemId, i + 1, opcionId]
      );
    }
    return;
  }
  for (const [opcionId, cantidad] of Object.entries(seleccion)) {
    await client.query(
      'INSERT INTO pedido_item_opciones (pedido_item_id, unidad_indice, opcion_id, cantidad) VALUES ($1, NULL, $2, $3)',
      [pedidoItemId, opcionId, cantidad]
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

    const cargados = [];
    for (const item of items) {
      cargados.push(await cargarYValidarItem(client, negocioId, item));
    }

    const pricedItems = cargados.map(({ producto, item }) => ({
      precioUnitario: precioDe(producto, sesion?.descuento_pct).precio_con_descuento,
      cantidad: item.cantidad,
    }));
    const descuentoPagoPct = sesion ? 0 : Number(negocio.descuento_pago_pct ?? 0);

    const { subtotal, costoEnvio, total } = calcularTotal({
      items: pricedItems,
      costoEnvio: Number(negocio.envio_costo ?? 0),
      envioGratisDesde: negocio.envio_gratis_desde == null ? null : Number(negocio.envio_gratis_desde),
      descuentoPagoPct,
      tipoEntrega,
    });

    exigirTotalVisto(totalVisto, total);
    if (sesion) exigirMinimo(negocio, subtotal);

    let clienteId = sesion?.cliente_id;
    if (!sesion) {
      const cliente = await upsertCliente(client, negocioId, clienteNombre, clienteTelefono);
      await limitarPorTelefono(client, cliente);
      clienteId = cliente.id;
    }
    const direccionId = await resolverDireccion(client, clienteId, tipoEntrega, direccion);

    const { rows: pedidoRows } = await client.query(
      `INSERT INTO pedidos
        (negocio_id, cliente_id, canal_origen, estado, tipo_entrega, direccion_id, fecha_entrega,
         entrega_desde, entrega_hasta, subtotal, costo_envio, descuento_pago_pct, total, mayorista)
       VALUES ($1, $2, 'publico', 'pendiente', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [negocioId, clienteId, tipoEntrega, direccionId, fechaEntrega, franja?.desde ?? null, franja?.hasta ?? null, subtotal, costoEnvio, descuentoPagoPct, total, sesion !== null]
    );
    const pedidoId = pedidoRows[0].id;

    for (const [i, { producto, item }] of cargados.entries()) {
      const { rows: itemRows } = await client.query(
        'INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES ($1, $2, $3, $4) RETURNING id',
        [pedidoId, producto.id, item.cantidad, pricedItems[i].precioUnitario]
      );
      await insertarOpciones(client, itemRows[0].id, producto, item);
    }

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
