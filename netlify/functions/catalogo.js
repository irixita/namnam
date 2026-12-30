import { getPool } from '../../db/client.js';
import { categoriasALaVenta, datosNegocio } from '../lib/catalogo.js';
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
    const datos = await datosNegocio(pool, negocio);
    // El descuento por pago no se suma al mayorista.
    if (sesion) datos.descuento_pago_pct = 0;

    return {
      statusCode: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        negocio: datos,
        categorias: await categoriasALaVenta(pool, negocio.id, (p) => precioDe(p, sesion?.descuento_pct)),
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
