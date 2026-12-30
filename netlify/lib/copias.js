const SUS_PRODUCTOS = 'SELECT id FROM productos WHERE negocio_id = $1 AND borrado_en IS NULL';

// Una copia o una vuelta por vez en cada negocio.
const tomarNegocio = (client, negocioId) => client.query('SELECT 1 FROM negocios WHERE id = $1 FOR NO KEY UPDATE', [negocioId]);

async function copiar(client, negocioId, automatica) {
  const { rows } = await client.query(
    `INSERT INTO copias_productos (negocio_id, automatica, fotos, detalle)
     SELECT $1, $2,
       ARRAY(SELECT id FROM fotos WHERE producto_id IN (${SUS_PRODUCTOS})),
       jsonb_build_object(
         'categorias', (SELECT COALESCE(jsonb_agg(to_jsonb(c)), '[]') FROM categorias c WHERE c.negocio_id = $1),
         'productos', (SELECT COALESCE(jsonb_agg(to_jsonb(p)), '[]') FROM productos p WHERE p.id IN (${SUS_PRODUCTOS})),
         'opciones', (SELECT COALESCE(jsonb_agg(to_jsonb(o)), '[]') FROM opciones o WHERE o.producto_id IN (${SUS_PRODUCTOS})),
         'fotos', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', f.id, 'producto_id', f.producto_id, 'orden', f.orden)), '[]')
           FROM fotos f WHERE f.producto_id IN (${SUS_PRODUCTOS}))
       )
     RETURNING id`,
    [negocioId, automatica]
  );
  return rows[0].id;
}

export async function guardarCopia(client, negocioId) {
  await tomarNegocio(client, negocioId);
  return copiar(client, negocioId, false);
}

export async function listarCopias(db, negocioId) {
  const { rows } = await db.query(
    `SELECT id, automatica, creado_en, jsonb_array_length(detalle->'productos') AS cantidad
     FROM copias_productos WHERE negocio_id = $1 ORDER BY id DESC`,
    [negocioId]
  );
  return rows;
}

// Deja los productos como en la copia. Antes guarda cómo están ahora: volver
// también se puede deshacer.
export async function volverACopia(client, negocioId, id) {
  await tomarNegocio(client, negocioId);
  const { rows } = await client.query('SELECT detalle FROM copias_productos WHERE id = $1 AND negocio_id = $2', [id, negocioId]);
  if (!rows.length) throw Object.assign(new Error('No encontramos esa copia.'), { statusCode: 404 });
  const [{ detalle }] = rows;
  await copiar(client, negocioId, true);

  const filas = (tabla) => [negocioId, JSON.stringify(detalle[tabla])];
  await client.query(
    `INSERT INTO categorias AS a SELECT c.* FROM jsonb_populate_recordset(NULL::categorias, $2::jsonb) c WHERE c.negocio_id = $1
     ON CONFLICT (id) DO UPDATE SET nombre = EXCLUDED.nombre, orden = EXCLUDED.orden WHERE a.negocio_id = $1`,
    filas('categorias')
  );
  await client.query(
    `UPDATE productos a SET categoria_id = p.categoria_id, nombre = p.nombre, precio = p.precio, descuento_pct = p.descuento_pct,
       max_opciones = p.max_opciones, reparto_opciones = p.reparto_opciones, unidades = p.unidades, partes = p.partes,
       disponible = p.disponible, oculto = p.oculto, orden = p.orden, borrado_en = NULL
     FROM jsonb_populate_recordset(NULL::productos, $2::jsonb) p WHERE a.id = p.id AND a.negocio_id = $1`,
    filas('productos')
  );
  const suyos = detalle.productos.map((p) => p.id);
  await client.query('UPDATE productos SET borrado_en = now() WHERE negocio_id = $1 AND borrado_en IS NULL AND NOT (id = ANY($2::int[]))', [
    negocioId,
    suyos,
  ]);

  // Lo que se agregó después de la copia se apaga; lo de la copia vuelve igual.
  await client.query('UPDATE opciones SET activa = false WHERE producto_id = ANY($1::int[])', [suyos]);
  await client.query(
    `UPDATE opciones a SET nombre = o.nombre, orden = o.orden, parte = o.parte, activa = o.activa
     FROM jsonb_populate_recordset(NULL::opciones, $1::jsonb) o WHERE a.id = o.id AND a.producto_id = o.producto_id`,
    [JSON.stringify(detalle.opciones)]
  );
  await client.query('UPDATE fotos SET producto_id = NULL WHERE producto_id = ANY($1::int[])', [suyos]);
  await client.query(
    `UPDATE fotos a SET producto_id = f.producto_id, orden = f.orden
     FROM jsonb_to_recordset($2::jsonb) AS f(id uuid, producto_id int, orden int) WHERE a.id = f.id AND a.negocio_id = $1`,
    filas('fotos')
  );
}
