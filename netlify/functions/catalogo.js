import { getPool } from '../../db/client.js';

function withDescuento(producto) {
  const precio = Number(producto.precio);
  const precio_con_descuento =
    producto.descuento_pct == null
      ? precio
      : Math.round(precio * (1 - Number(producto.descuento_pct) / 100));
  return { ...producto, precio, precio_con_descuento };
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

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
        const { precio, precio_con_descuento } = withDescuento(producto);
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
          descuento_pago_pct: negocio.descuento_pago_pct == null ? null : Number(negocio.descuento_pago_pct),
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
      }),
    };
  } catch (err) {
    return { statusCode: 500, headers: JSON_HEADERS, body: JSON.stringify({ error: 'error interno' }) };
  } finally {
    await pool.end();
  }
}
