import { calcularTotal, seleccionValida } from '../../public/pedido-reglas.js';
import { precioDe } from '../../public/precios.js';

// Lo que comparten los pedidos de la tienda y los que se cargan a mano.
export class ValidationError extends Error {}

export function fail(msg, codigo) {
  throw Object.assign(new ValidationError(msg), { codigo });
}

// La página que lo recibe vuelve a pedir los precios.
export const PRECIO = 'precio';

// La página pudo quedar abierta con precios viejos: nadie paga un total que no vio.
export function exigirTotalVisto(totalVisto, total) {
  if (totalVisto === undefined || Math.abs(Number(totalVisto) - total) < 0.01) return;
  throw Object.assign(new ValidationError('Cambiaron los precios. Revisá el total y volvé a confirmar.'), {
    codigo: PRECIO,
    statusCode: 409,
  });
}

export async function cargarNegocio(client, negocioId) {
  const { rows } = await client.query('SELECT * FROM negocios WHERE id = $1', [negocioId]);
  if (rows.length === 0) fail('negocio inválido');
  return rows[0];
}

function seleccionDeOpciones(item, producto) {
  return item.opciones ?? (producto.reparto_opciones === 'independiente' ? [] : {});
}

async function cargarYValidarItem(client, negocioId, item, sinStock) {
  if (!item || !Number.isInteger(item.producto_id)) fail('item de pedido inválido');
  if (!Number.isInteger(item.cantidad) || item.cantidad < 1) fail('la cantidad debe ser un entero positivo');

  const { rows } = await client.query('SELECT * FROM productos WHERE id = $1 AND negocio_id = $2', [
    item.producto_id,
    negocioId,
  ]);
  if (rows.length === 0) fail('producto inválido');
  const producto = rows[0];
  if ((!producto.disponible && !sinStock) || producto.oculto || producto.borrado_en) fail(`"${producto.nombre}" ya no está disponible.`, PRECIO);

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

// `sinStock` acepta lo que está sin stock: a mano se puede cargar igual.
export async function cargarItems(client, negocioId, items, { sinStock = false } = {}) {
  const cargados = [];
  for (const item of items) cargados.push(await cargarYValidarItem(client, negocioId, item, sinStock));
  return cargados;
}

// Le pone el precio a cada renglón y suma. Con descuento mayorista no va el de pago.
export function cotizar(negocio, cargados, { descuentoMayorista, tipoEntrega }) {
  const renglones = cargados.map((c) => ({ ...c, precioUnitario: precioDe(c.producto, descuentoMayorista).precio_con_descuento }));
  const descuentoPagoPct = descuentoMayorista == null ? Number(negocio.descuento_pago_pct ?? 0) : 0;
  const totales = calcularTotal({
    items: renglones.map(({ precioUnitario, item }) => ({ precioUnitario, cantidad: item.cantidad })),
    costoEnvio: Number(negocio.envio_costo ?? 0),
    envioGratisDesde: negocio.envio_gratis_desde == null ? null : Number(negocio.envio_gratis_desde),
    descuentoPagoPct,
    tipoEntrega,
  });
  return { renglones, descuentoPagoPct, ...totales };
}

export async function resolverDireccion(client, clienteId, tipoEntrega, direccion) {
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

// `datos` son las columnas propias de cada origen. Devuelve el id.
export async function guardarPedido(client, { renglones, subtotal, costoEnvio, descuentoPagoPct, total }, datos) {
  const fila = { ...datos, subtotal, costo_envio: costoEnvio, descuento_pago_pct: descuentoPagoPct, total };
  const columnas = Object.keys(fila);
  const { rows } = await client.query(
    `INSERT INTO pedidos (${columnas.join(', ')}) VALUES (${columnas.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(fila)
  );
  const pedidoId = rows[0].id;
  for (const { producto, item, precioUnitario } of renglones) {
    const { rows: itemRows } = await client.query(
      'INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES ($1, $2, $3, $4) RETURNING id',
      [pedidoId, producto.id, item.cantidad, precioUnitario]
    );
    await insertarOpciones(client, itemRows[0].id, producto, item);
  }
  return pedidoId;
}
