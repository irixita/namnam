import { getPool } from '../../db/client.js';
import { calcularTotal, estadoReparto, validarFecha } from '../../public/pedido-reglas.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

class ValidationError extends Error {}

function fail(msg) {
  throw new ValidationError(msg);
}

function precioConDescuento(producto) {
  const precio = Number(producto.precio);
  return producto.descuento_pct == null ? precio : Math.round(precio * (1 - Number(producto.descuento_pct) / 100));
}

async function cargarNegocio(pool, negocioId) {
  const { rows } = await pool.query('SELECT * FROM negocios WHERE id = $1', [negocioId]);
  if (rows.length === 0) fail('negocio inválido');
  return rows[0];
}

async function validarFechaPedido(pool, negocioId, fechaEntrega) {
  const negocio = await cargarNegocio(pool, negocioId);
  const horarios = (await pool.query(
    'SELECT dia_semana, hora_desde, hora_hasta FROM horarios_atencion WHERE negocio_id = $1',
    [negocioId]
  )).rows;
  const diasBloqueados = (await pool.query('SELECT fecha FROM dias_bloqueados WHERE negocio_id = $1', [negocioId]))
    .rows.map((r) => r.fecha.toISOString().slice(0, 10));

  const resultado = validarFecha({
    fecha: fechaEntrega,
    horariosAtencion: horarios,
    diasBloqueados,
    horarioCorte: negocio.horario_corte,
    ahora: new Date(),
  });
  if (!resultado.valida) fail(resultado.motivo);
  return negocio;
}

async function cargarYValidarItem(pool, negocioId, item) {
  if (!item || !item.producto_id || !item.cantidad || item.cantidad < 1) fail('item de pedido inválido');

  const { rows } = await pool.query('SELECT * FROM productos WHERE id = $1 AND negocio_id = $2', [
    item.producto_id,
    negocioId,
  ]);
  if (rows.length === 0) fail('producto inválido');
  const producto = rows[0];

  if (producto.max_opciones > 0) {
    const estado = estadoReparto({
      cantidad: item.cantidad,
      maxOpciones: producto.max_opciones,
      repartoOpciones: producto.reparto_opciones,
      seleccion: item.opciones ?? (producto.reparto_opciones === 'independiente' ? [] : {}),
    });
    if (!estado.completo) fail('la selección de opciones está incompleta');
  }

  return { producto, item };
}

async function upsertCliente(pool, negocioId, nombre, telefono) {
  const existing = await pool.query('SELECT id, nombre FROM clientes WHERE negocio_id = $1 AND telefono = $2', [
    negocioId,
    telefono,
  ]);
  if (existing.rows.length > 0) {
    const cliente = existing.rows[0];
    if (cliente.nombre !== nombre) {
      await pool.query('UPDATE clientes SET nombre = $1 WHERE id = $2', [nombre, cliente.id]);
    }
    return cliente.id;
  }
  const { rows } = await pool.query(
    'INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3) RETURNING id',
    [negocioId, nombre, telefono]
  );
  return rows[0].id;
}

async function resolverDireccion(pool, clienteId, tipoEntrega, direccion) {
  if (tipoEntrega !== 'envio') return null;
  if (!direccion) fail('la dirección es requerida para envío');
  if (direccion.id) return direccion.id;
  if (!direccion.etiqueta || !direccion.direccion) fail('la dirección es requerida para envío');
  const { rows } = await pool.query(
    'INSERT INTO direcciones_cliente (cliente_id, etiqueta, direccion) VALUES ($1, $2, $3) RETURNING id',
    [clienteId, direccion.etiqueta, direccion.direccion]
  );
  return rows[0].id;
}

async function insertarOpciones(pool, pedidoItemId, producto, item) {
  if (producto.max_opciones === 0) return;
  if (producto.reparto_opciones === 'independiente') {
    for (let i = 0; i < item.opciones.length; i++) {
      const opcionId = item.opciones[i];
      if (opcionId == null) continue;
      await pool.query(
        'INSERT INTO pedido_item_opciones (pedido_item_id, unidad_indice, opcion_id, cantidad) VALUES ($1, $2, $3, 1)',
        [pedidoItemId, i + 1, opcionId]
      );
    }
    return;
  }
  for (const [opcionId, cantidad] of Object.entries(item.opciones)) {
    await pool.query(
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
  try {
    const {
      negocio_id: negocioId,
      cliente_nombre: clienteNombre,
      cliente_telefono: clienteTelefono,
      tipo_entrega: tipoEntrega,
      direccion,
      fecha_entrega: fechaEntrega,
      items,
    } = body;

    if (!negocioId || !clienteNombre || !clienteTelefono || !tipoEntrega || !fechaEntrega || !Array.isArray(items) || items.length === 0) {
      fail('faltan datos del pedido');
    }

    const negocio = await validarFechaPedido(pool, negocioId, fechaEntrega);

    const cargados = [];
    for (const item of items) {
      cargados.push(await cargarYValidarItem(pool, negocioId, item));
    }

    const pricedItems = cargados.map(({ producto, item }) => ({
      precioUnitario: precioConDescuento(producto),
      cantidad: item.cantidad,
    }));

    const { subtotal, costoEnvio, total } = calcularTotal({
      items: pricedItems,
      costoEnvio: Number(negocio.envio_costo ?? 0),
      envioGratisDesde: negocio.envio_gratis_desde == null ? null : Number(negocio.envio_gratis_desde),
      descuentoPagoPct: Number(negocio.descuento_pago_pct ?? 0),
      tipoEntrega,
    });

    const clienteId = await upsertCliente(pool, negocioId, clienteNombre, clienteTelefono);
    const direccionId = await resolverDireccion(pool, clienteId, tipoEntrega, direccion);

    const { rows: pedidoRows } = await pool.query(
      `INSERT INTO pedidos
        (negocio_id, cliente_id, canal_origen, estado, tipo_entrega, direccion_id, fecha_entrega,
         subtotal, costo_envio, descuento_pago_pct, total)
       VALUES ($1, $2, 'publico', 'pendiente', $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [negocioId, clienteId, tipoEntrega, direccionId, fechaEntrega, subtotal, costoEnvio, negocio.descuento_pago_pct ?? 0, total]
    );
    const pedidoId = pedidoRows[0].id;

    for (const { producto, item } of cargados) {
      const { rows: itemRows } = await pool.query(
        'INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES ($1, $2, $3, $4) RETURNING id',
        [pedidoId, producto.id, item.cantidad, precioConDescuento(producto)]
      );
      await insertarOpciones(pool, itemRows[0].id, producto, item);
    }

    return { statusCode: 201, headers: JSON_HEADERS, body: JSON.stringify({ pedido_id: pedidoId, total }) };
  } catch (err) {
    if (err instanceof ValidationError) {
      return { statusCode: 400, headers: JSON_HEADERS, body: JSON.stringify({ error: err.message }) };
    }
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: 'error interno' }) };
  } finally {
    await pool.end();
  }
}
