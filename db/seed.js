async function upsertCategoria(pool, negocioId, nombre, orden) {
  const existing = await pool.query(
    'SELECT id FROM categorias WHERE negocio_id = $1 AND nombre = $2',
    [negocioId, nombre]
  );
  if (existing.rows.length) return existing.rows[0].id;
  const { rows } = await pool.query(
    'INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, $2, $3) RETURNING id',
    [negocioId, nombre, orden]
  );
  return rows[0].id;
}

async function upsertProducto(pool, negocioId, categoriaId, producto) {
  const existing = await pool.query(
    'SELECT id FROM productos WHERE negocio_id = $1 AND nombre = $2',
    [negocioId, producto.nombre]
  );
  if (existing.rows.length) return existing.rows[0].id;
  const { rows } = await pool.query(
    `INSERT INTO productos
      (negocio_id, categoria_id, nombre, precio, descuento_pct, max_opciones, reparto_opciones, disponible, orden)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      negocioId,
      categoriaId,
      producto.nombre,
      producto.precio,
      producto.descuento_pct ?? null,
      producto.max_opciones ?? 0,
      producto.reparto_opciones ?? 'conjunto',
      producto.disponible ?? true,
      producto.orden ?? 0,
    ]
  );
  return rows[0].id;
}

async function upsertOpcion(pool, productoId, nombre, orden) {
  const existing = await pool.query(
    'SELECT id FROM opciones WHERE producto_id = $1 AND nombre = $2',
    [productoId, nombre]
  );
  if (existing.rows.length) return existing.rows[0].id;
  const { rows } = await pool.query(
    'INSERT INTO opciones (producto_id, nombre, orden) VALUES ($1, $2, $3) RETURNING id',
    [productoId, nombre, orden]
  );
  return rows[0].id;
}

async function seedHorariosAtencion(pool, negocioId) {
  const existing = await pool.query(
    'SELECT 1 FROM horarios_atencion WHERE negocio_id = $1',
    [negocioId]
  );
  if (existing.rows.length) return;
  for (let diaSemana = 0; diaSemana <= 6; diaSemana++) {
    await pool.query(
      'INSERT INTO horarios_atencion (negocio_id, dia_semana, hora_desde, hora_hasta) VALUES ($1, $2, $3, $4)',
      [negocioId, diaSemana, '09:00', '20:00']
    );
  }
}

export async function seed(pool) {
  const existingNegocio = await pool.query('SELECT id FROM negocios WHERE nombre = $1', ['Nam Nam']);
  let negocioId;
  if (existingNegocio.rows.length) {
    negocioId = existingNegocio.rows[0].id;
  } else {
    const { rows } = await pool.query(
      `INSERT INTO negocios (nombre, envio_costo, envio_gratis_desde, descuento_pago_pct)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      ['Nam Nam', 0, null, 0]
    );
    negocioId = rows[0].id;
  }

  await seedHorariosAtencion(pool, negocioId);

  // El catálogo de ejemplo es solo para empezar. Corre en cada publicación:
  // con productos cargados, volver a sembrar repondría lo que se renombró.
  const cargados = await pool.query('SELECT 1 FROM productos WHERE negocio_id = $1 LIMIT 1', [negocioId]);
  if (cargados.rows.length) return { negocioId };

  const promosId = await upsertCategoria(pool, negocioId, 'Promos', 0);
  const pastasId = await upsertCategoria(pool, negocioId, 'Pastas', 1);
  await upsertCategoria(pool, negocioId, 'Pizzas', 2);
  const empanadasId = await upsertCategoria(pool, negocioId, 'Empanadas', 3);

  await upsertProducto(pool, negocioId, promosId, {
    nombre: '2 pizzas muzzarella',
    precio: 15000,
    descuento_pct: 20,
    orden: 0,
  });

  await upsertProducto(pool, negocioId, pastasId, {
    nombre: 'Sorrentinos jamón y queso',
    precio: 6500,
    orden: 0,
  });

  const tortaId = await upsertProducto(pool, negocioId, pastasId, {
    nombre: 'Torta (hasta 2 sabores)',
    precio: 9800,
    max_opciones: 2,
    reparto_opciones: 'independiente',
    orden: 1,
  });
  await upsertOpcion(pool, tortaId, 'Chocolate', 0);
  await upsertOpcion(pool, tortaId, 'Vainilla', 1);
  await upsertOpcion(pool, tortaId, 'Dulce de leche', 2);
  await upsertOpcion(pool, tortaId, 'Frutilla', 3);

  await upsertProducto(pool, negocioId, empanadasId, {
    nombre: 'Docena de empanadas',
    precio: 8200,
    disponible: false,
    orden: 0,
  });

  return { negocioId };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { getPool } = await import('./client.js');
  const pool = getPool();
  const { negocioId } = await seed(pool);
  console.log(`Seeded negocio_id=${negocioId}`);
  await pool.end();
}
