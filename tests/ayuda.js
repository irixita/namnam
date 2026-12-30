import { randomInt, randomUUID } from 'node:crypto';
import { runMigrations } from '../db/migrate.js';
import { abrirSesion, telefonoDeCuenta } from '../netlify/lib/mayorista.js';
import { telefonoCanonico } from '../public/pedido-reglas.js';

// Un negocio propio por prueba: la base es compartida entre archivos que
// corren en paralelo, así que cambiar el negocio del seed rompería a otras.
export async function crearNegocio(pool, columnas = {}) {
  await runMigrations(pool);
  const datos = { nombre: `Prueba ${randomUUID()}`, ...columnas };
  const claves = Object.keys(datos);
  const { rows } = await pool.query(
    `INSERT INTO negocios (${claves.join(', ')}) VALUES (${claves.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(datos)
  );
  const negocioId = rows[0].id;
  for (let dia = 0; dia <= 6; dia++) {
    await pool.query(
      'INSERT INTO horarios_atencion (negocio_id, dia_semana, hora_desde, hora_hasta) VALUES ($1, $2, $3, $4)',
      [negocioId, dia, '09:00', '20:00']
    );
  }
  const categoria = await pool.query(
    "INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, 'General', 0) RETURNING id",
    [negocioId]
  );
  const producto = await pool.query(
    "INSERT INTO productos (negocio_id, categoria_id, nombre, precio) VALUES ($1, $2, 'Simple', 1000) RETURNING id",
    [negocioId, categoria.rows[0].id]
  );
  return { negocioId, categoriaId: categoria.rows[0].id, productoId: producto.rows[0].id };
}

export function ipNueva() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}-${randomUUID()}`;
}

export function conIp(ip) {
  return { 'x-nf-client-connection-ip': ip };
}

export async function crearCliente(pool, negocioId, { nombre = 'Mora', telefono = randomUUID() } = {}) {
  const { rows } = await pool.query('INSERT INTO clientes (negocio_id, nombre, telefono) VALUES ($1, $2, $3) RETURNING id', [
    negocioId,
    nombre,
    telefono,
  ]);
  return rows[0].id;
}

export async function crearPedido(pool, negocioId, datos = {}) {
  const fila = {
    negocio_id: negocioId,
    canal_origen: 'publico',
    tipo_entrega: 'retiro',
    fecha_entrega: '2028-01-10',
    subtotal: 1000,
    total: 1000,
    ...datos,
  };
  fila.cliente_id ??= await crearCliente(pool, negocioId);
  const claves = Object.keys(fila);
  const { rows } = await pool.query(
    `INSERT INTO pedidos (${claves.join(', ')}) VALUES (${claves.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(fila)
  );
  return rows[0].id;
}

export const telefonoNuevo = () => `11${randomInt(1e7, 1e8)}`;

export async function crearMayorista(pool, negocioId, { nombre = 'Almacén', telefono = telefonoNuevo(), descuento_pct = 15 } = {}) {
  const clienteId = await crearCliente(pool, negocioId, { nombre, telefono: telefonoDeCuenta(telefono) });
  await pool.query(
    'INSERT INTO mayoristas (cliente_id, negocio_id, telefono_canonico, descuento_pct) VALUES ($1, $2, $3, $4)',
    [clienteId, negocioId, telefonoCanonico(telefono), descuento_pct]
  );
  const cookie = (await abrirSesion(pool, clienteId)).split(';')[0];
  return { clienteId, telefono, cookie };
}
