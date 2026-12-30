import { FOTOS_SQL } from './fotos.js';

const numero = (n) => (n == null ? null : Number(n));

// Lo que la página necesita saber del negocio para armar un pedido.
export async function datosNegocio(pool, negocio) {
  const { rows: horarios } = await pool.query(
    'SELECT dia_semana, hora_desde, hora_hasta FROM horarios_atencion WHERE negocio_id = $1 ORDER BY dia_semana',
    [negocio.id]
  );
  const { rows: bloqueados } = await pool.query('SELECT fecha FROM dias_bloqueados WHERE negocio_id = $1 ORDER BY fecha', [negocio.id]);
  return {
    nombre: negocio.nombre,
    logo_url: negocio.logo_url,
    horario_atencion: negocio.horario_atencion,
    envio_costo: numero(negocio.envio_costo),
    envio_gratis_desde: numero(negocio.envio_gratis_desde),
    descuento_pago_pct: numero(negocio.descuento_pago_pct),
    horario_corte: negocio.horario_corte,
    franja_minutos: negocio.franja_minutos,
    tiempo_retiro: negocio.tiempo_retiro,
    tiempo_envio: negocio.tiempo_envio,
    anticipacion_minutos: negocio.anticipacion_minutos,
    telefono: negocio.telefono,
    horarios_atencion: horarios,
    dias_bloqueados: bloqueados.map((r) => r.fecha.toISOString().slice(0, 10)),
  };
}

// Las categorías con sus productos a la venta. `precios` recibe cada producto
// y devuelve los precios que se muestran.
export async function categoriasALaVenta(pool, negocioId, precios) {
  const { rows: categorias } = await pool.query('SELECT id, nombre FROM categorias WHERE negocio_id = $1 ORDER BY orden, id', [negocioId]);
  const { rows: productos } = await pool.query(
    `SELECT p.*, ${FOTOS_SQL} AS fotos,
       COALESCE((SELECT json_agg(json_build_object('id', o.id, 'nombre', o.nombre, 'parte', o.parte) ORDER BY o.orden, o.id)
         FROM opciones o WHERE o.producto_id = p.id AND o.activa AND p.max_opciones > 0), '[]'::json) AS opciones
     FROM productos p WHERE p.negocio_id = $1 AND NOT p.oculto AND p.borrado_en IS NULL ORDER BY p.orden, p.id`,
    [negocioId]
  );
  const aLaVista = (p) => ({
    id: p.id,
    nombre: p.nombre,
    fotos: p.fotos,
    ...precios(p),
    disponible: p.disponible,
    unidades: p.unidades,
    partes: p.partes,
    max_opciones: p.max_opciones,
    reparto_opciones: p.reparto_opciones,
    opciones: p.opciones,
  });
  return categorias
    .map((c) => ({ ...c, productos: productos.filter((p) => p.categoria_id === c.id).map(aLaVista) }))
    .filter((c) => c.productos.length);
}
