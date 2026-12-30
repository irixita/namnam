import { getPool } from '../../db/client.js';
import { sesionMayorista } from '../lib/mayorista.js';
import { precioDe } from '../lib/precios.js';

// Los precios dependen de quién ingresó: nadie más debe recibir una copia.
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };

// Las direcciones que usó con su cuenta, o antes de tenerla. Cualquiera puede
// pedir escribiendo su teléfono: esa dirección no debe aparecerle como propia.
async function datosMayorista(pool, sesion, negocio) {
  const { rows: direcciones } = await pool.query(
    `SELECT d.id, d.etiqueta, d.direccion
     FROM direcciones_cliente d JOIN mayoristas m USING (cliente_id)
     WHERE d.cliente_id = $1 AND EXISTS (
       SELECT 1 FROM pedidos p WHERE p.direccion_id = d.id AND (p.mayorista OR p.creado_en < m.creado_en)
     )
     ORDER BY d.id`,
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
      'SELECT * FROM categorias WHERE negocio_id = $1 ORDER BY orden',
      [negocioId]
    );

    const categorias = [];
    for (const categoria of categoriasRes.rows) {
      const productosRes = await pool.query(
        'SELECT * FROM productos WHERE categoria_id = $1 ORDER BY orden',
        [categoria.id]
      );

      const productos = [];
      for (const producto of productosRes.rows) {
        const opciones = producto.max_opciones > 0
          ? (await pool.query(
              'SELECT id, nombre FROM opciones WHERE producto_id = $1 ORDER BY orden',
              [producto.id]
            )).rows
          : [];
        const { precio, precio_con_descuento } = precioDe(producto, sesion?.descuento_pct);
        productos.push({
          id: producto.id,
          nombre: producto.nombre,
          foto_url: producto.foto_url,
          precio,
          precio_con_descuento,
          disponible: producto.disponible,
          max_opciones: producto.max_opciones,
          reparto_opciones: producto.reparto_opciones,
          opciones,
        });
      }

      categorias.push({ id: categoria.id, nombre: categoria.nombre, productos });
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
