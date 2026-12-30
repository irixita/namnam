import { getPool } from '../../db/client.js';
import { FOTOS_SQL } from '../lib/fotos.js';
import { sesionMayorista } from '../lib/mayorista.js';
import { precioDe } from '../../public/precios.js';

// Los precios dependen de quién ingresó: nadie más debe recibir una copia.
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };

async function datosMayorista(pool, sesion, negocio) {
  const { rows: direcciones } = await pool.query(
    'SELECT id, etiqueta, direccion FROM direcciones_cliente WHERE cliente_id = $1 ORDER BY id',
    [sesion.cliente_id]
  );
  return {
    nombre: sesion.nombre,
    minimo: negocio.minimo_mayorista == null ? null : Number(negocio.minimo_mayorista),
    direcciones,
  };
}

export async function handler(event) {
  const rawNegocioId = event.queryStringParameters?.negocio_id;
  if (!/^[1-9]\d*$/.test(rawNegocioId ?? '')) {
    return { statusCode: 400, headers: JSON_HEADERS, body: JSON.stringify({ error: 'negocio_id inválido' }) };
  }
  const negocioId = rawNegocioId;

  const pool = getPool();
  try {
    const negocioRes = await pool.query('SELECT * FROM negocios WHERE id = $1', [negocioId]);
    if (negocioRes.rows.length === 0) {
      return { statusCode: 404, headers: JSON_HEADERS, body: '{}' };
    }
    const negocio = negocioRes.rows[0];
    const sesion = await sesionMayorista(pool, event, negocioId);
    // El descuento por pago no se suma al mayorista.
    const descuentoPago = sesion ? 0 : negocio.descuento_pago_pct;

    const horariosRes = await pool.query(
      'SELECT dia_semana, hora_desde, hora_hasta FROM horarios_atencion WHERE negocio_id = $1 ORDER BY dia_semana',
      [negocioId]
    );
    const diasBloqueadosRes = await pool.query(
      'SELECT fecha FROM dias_bloqueados WHERE negocio_id = $1 ORDER BY fecha',
      [negocioId]
    );

    const categoriasRes = await pool.query(
      'SELECT * FROM categorias WHERE negocio_id = $1 ORDER BY orden, id',
      [negocioId]
    );

    const categorias = [];
    for (const categoria of categoriasRes.rows) {
      const productosRes = await pool.query(
        `SELECT p.*, ${FOTOS_SQL} AS fotos FROM productos p WHERE p.categoria_id = $1 AND NOT p.oculto ORDER BY p.orden, p.id`,
        [categoria.id]
      );

      const productos = [];
      for (const producto of productosRes.rows) {
        const opciones = producto.max_opciones > 0
          ? (await pool.query(
              'SELECT id, nombre, parte FROM opciones WHERE producto_id = $1 AND activa ORDER BY orden, id',
              [producto.id]
            )).rows
          : [];
        const { precio, precio_con_descuento } = precioDe(producto, sesion?.descuento_pct);
        productos.push({
          id: producto.id,
          nombre: producto.nombre,
          fotos: producto.fotos,
          precio,
          precio_con_descuento,
          disponible: producto.disponible,
          unidades: producto.unidades,
          partes: producto.partes,
          max_opciones: producto.max_opciones,
          reparto_opciones: producto.reparto_opciones,
          opciones,
        });
      }

      if (productos.length) categorias.push({ id: categoria.id, nombre: categoria.nombre, productos });
    }

    return {
      statusCode: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        negocio: {
          nombre: negocio.nombre,
          logo_url: negocio.logo_url,
          horario_atencion: negocio.horario_atencion,
          envio_costo: negocio.envio_costo == null ? null : Number(negocio.envio_costo),
          envio_gratis_desde: negocio.envio_gratis_desde == null ? null : Number(negocio.envio_gratis_desde),
          descuento_pago_pct: descuentoPago == null ? null : Number(descuentoPago),
          horario_corte: negocio.horario_corte,
          franja_minutos: negocio.franja_minutos,
          tiempo_retiro: negocio.tiempo_retiro,
          tiempo_envio: negocio.tiempo_envio,
          anticipacion_minutos: negocio.anticipacion_minutos,
          telefono: negocio.telefono,
          horarios_atencion: horariosRes.rows,
          dias_bloqueados: diasBloqueadosRes.rows.map((r) => r.fecha.toISOString().slice(0, 10)),
        },
        categorias,
        mayorista: sesion && (await datosMayorista(pool, sesion, negocio)),
      }),
    };
  } catch (err) {
    console.error('error en catalogo:', err);
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: 'error interno' }) };
  } finally {
    await pool.end();
  }
}
