import {
  DIAS_PARA_PEDIR,
  esFechaCalendarioValida,
  franjasDelDia,
  hoyEnNegocio,
  normalizarTelefono,
  sumarDias,
  telefonoCanonico,
} from '../../public/pedido-reglas.js';
import { categoriasALaVenta, datosNegocio } from './catalogo.js';
import { cargarItems, cargarNegocio, cotizar, exigirTotalVisto, fail, guardarPedido, resolverDireccion, ValidationError } from './pedidos.js';

const METODOS_PAGO = ['efectivo', 'transferencia'];
const TIPOS_ENTREGA = ['retiro', 'envio'];
const MAX_CANTIDAD = 999;

const CLIENTE_SQL = `
  SELECT c.id, c.nombre, c.telefono, m.descuento_pct::float8 AS descuento_mayorista
  FROM clientes c LEFT JOIN mayoristas m ON m.cliente_id = c.id AND m.activo
  WHERE c.negocio_id = $1`;

// Lo que necesita la pantalla para cargar un pedido, de una sola vez.
export async function datosParaCargar(pool, negocioId) {
  const negocio = await cargarNegocio(pool, negocioId);
  const { rows: clientes } = await pool.query(
    `SELECT x.*, (SELECT count(*) >= 3 FROM pedidos p WHERE p.cliente_id = x.id AND p.estado <> 'cancelado') AS frecuente
     FROM (${CLIENTE_SQL}) x ORDER BY x.nombre, x.id`,
    [negocioId]
  );
  return {
    negocio: await datosNegocio(pool, negocio),
    // El precio de cada uno depende de para quién sea: lo calcula la pantalla.
    categorias: await categoriasALaVenta(pool, negocioId, (p) => ({
      precio: Number(p.precio),
      descuento_pct: p.descuento_pct == null ? null : Number(p.descuento_pct),
    })),
    clientes,
  };
}

async function clienteElegido(client, negocioId, id) {
  const { rows } = Number.isInteger(id) ? await client.query(`${CLIENTE_SQL} AND c.id = $2`, [negocioId, id]) : { rows: [] };
  return rows[0] ?? fail('No encontramos ese cliente.');
}

async function clienteNuevo(client, negocioId, { nombre: escrito, telefono: numero }) {
  const nombre = String(escrito ?? '').trim();
  if (!nombre) fail('Falta para quién es.');
  if (nombre.length > 100) fail('El nombre es muy largo.');
  const telefono = numero ? normalizarTelefono(numero) : null;
  if (telefono !== null && !/^\d{6,15}$/.test(telefono)) fail('Revisá el teléfono.');
  if (telefono) {
    const { rows } = await client.query('SELECT nombre, telefono FROM clientes WHERE negocio_id = $1 AND right(telefono, 6) = $2', [
      negocioId,
      telefono.slice(-6),
    ]);
    const igual = rows.find((c) => telefonoCanonico(c.telefono) === telefonoCanonico(telefono));
    if (igual) {
      const mensaje = `Ese teléfono ya está guardado a nombre de ${igual.nombre}. Buscalo en tus clientes.`;
      throw Object.assign(new ValidationError(mensaje), { statusCode: 409 });
    }
  }
  const { rows } = await client.query('INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3) RETURNING id', [
    negocioId,
    nombre,
    telefono,
  ]);
  return { id: rows[0].id, descuento_mayorista: null };
}

// No mira si el día está cerrado ni la anticipación: quien lo carga ya lo arregló.
async function entregaElegida(client, negocio, { fecha_entrega: fecha, hora_entrega: hora }) {
  const hoy = hoyEnNegocio(new Date());
  if (!esFechaCalendarioValida(fecha) || fecha < hoy || fecha > sumarDias(hoy, DIAS_PARA_PEDIR)) fail('Elegí otro día.');
  if (hora == null) return null;
  const { horarios_atencion, franja_minutos } = await datosNegocio(client, negocio);
  return franjasDelDia({ horarios_atencion, franja_minutos }, fecha, new Date()).find((f) => f.desde === hora) ?? fail('Ese horario ya no se puede elegir.');
}

export async function crearPedidoAMano(client, negocioId, cuerpo) {
  const { cliente, items, tipo_entrega: tipoEntrega, direccion, metodo_pago: metodo, total_visto: totalVisto } = cuerpo ?? {};
  if (!cliente || typeof cliente !== 'object') fail('Falta para quién es.');
  if (!Array.isArray(items) || !items.length) fail('Falta elegir qué pidió.');
  if (items.some((i) => i?.cantidad > MAX_CANTIDAD)) fail(`Se pueden cargar hasta ${MAX_CANTIDAD} de cada producto.`);
  if (!TIPOS_ENTREGA.includes(tipoEntrega)) fail('Elegí cómo es la entrega.');
  const donde = String(direccion?.direccion ?? '').trim();
  if (tipoEntrega === 'envio' && (!donde || donde.length > 300)) fail('Falta la dirección.');
  if (metodo != null && !METODOS_PAGO.includes(metodo)) fail('Elegí cómo pagó: efectivo o transferencia.');

  const negocio = await cargarNegocio(client, negocioId);
  const franja = await entregaElegida(client, negocio, cuerpo);
  const quien = 'id' in cliente ? await clienteElegido(client, negocioId, cliente.id) : await clienteNuevo(client, negocioId, cliente);
  const cotizado = cotizar(negocio, await cargarItems(client, negocioId, items, { sinStock: true }), {
    descuentoMayorista: quien.descuento_mayorista,
    tipoEntrega,
  });
  exigirTotalVisto(totalVisto, cotizado.total);
  return guardarPedido(client, cotizado, {
    negocio_id: negocioId,
    cliente_id: quien.id,
    canal_origen: 'administrador',
    tipo_entrega: tipoEntrega,
    direccion_id: await resolverDireccion(client, quien.id, tipoEntrega, { direccion: donde }),
    fecha_entrega: cuerpo.fecha_entrega,
    entrega_desde: franja?.desde ?? null,
    entrega_hasta: franja?.hasta ?? null,
    pagado: metodo != null,
    metodo_pago: metodo ?? null,
    mayorista: quien.descuento_mayorista != null,
  });
}
