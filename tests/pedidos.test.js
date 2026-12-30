import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seed } from '../db/seed.js';
import { handler } from '../netlify/functions/pedidos.js';

async function crearProductoConjunto(pool, negocioId, categoriaId) {
  const { rows } = await pool.query(
    `INSERT INTO productos (negocio_id, categoria_id, nombre, precio, max_opciones, reparto_opciones, orden)
     VALUES ($1, $2, 'Ñoquis (hasta 2 sabores)', 1000, 2, 'conjunto', 0) RETURNING id`,
    [negocioId, categoriaId]
  );
  const productoId = rows[0].id;
  const opciones = await pool.query(
    `INSERT INTO opciones (producto_id, nombre, orden) VALUES
      ($1, 'Jamón y queso', 0), ($1, 'Ternera', 1) RETURNING id, nombre`,
    [productoId]
  );
  return { productoId, opciones: opciones.rows };
}

async function datosBase(pool) {
  await runMigrations(pool);
  const { negocioId } = await seed(pool);
  const categoriaRes = await pool.query('SELECT id FROM categorias WHERE negocio_id = $1 LIMIT 1', [negocioId]);
  const categoriaId = categoriaRes.rows[0].id;
  const sorrentinos = await pool.query(
    "SELECT id FROM productos WHERE negocio_id = $1 AND nombre LIKE 'Sorrentinos%'",
    [negocioId]
  );
  const torta = await pool.query(
    "SELECT id FROM productos WHERE negocio_id = $1 AND nombre LIKE 'Torta%'",
    [negocioId]
  );
  const tortaOpciones = await pool.query('SELECT id, nombre FROM opciones WHERE producto_id = $1 ORDER BY orden', [
    torta.rows[0].id,
  ]);
  return {
    negocioId,
    categoriaId,
    sorrentinosId: sorrentinos.rows[0].id,
    tortaId: torta.rows[0].id,
    tortaOpciones: tortaOpciones.rows,
  };
}

function pedidoBase(overrides) {
  return {
    cliente_nombre: 'Mora',
    cliente_telefono: '1122334455',
    tipo_entrega: 'retiro',
    direccion: null,
    fecha_entrega: '2027-01-15',
    ...overrides,
  };
}

test('POST /api/pedidos creates an order with pooled opciones summing correctly', async () => {
  const pool = getPool();
  try {
    const { negocioId, categoriaId } = await datosBase(pool);
    const { productoId, opciones } = await crearProductoConjunto(pool, negocioId, categoriaId);
    const [jamon, ternera] = opciones;

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          items: [
            {
              producto_id: productoId,
              cantidad: 4,
              opciones: { [jamon.id]: 3, [ternera.id]: 1 },
            },
          ],
        })
      ),
    });

    assert.equal(res.statusCode, 201);
    const body = JSON.parse(res.body);
    assert.ok(body.pedido_id);

    const itemRows = await pool.query('SELECT cantidad FROM pedido_items WHERE pedido_id = $1', [body.pedido_id]);
    assert.equal(itemRows.rows[0].cantidad, 4);

    const opcionRows = await pool.query(
      `SELECT po.opcion_id, po.cantidad, po.unidad_indice FROM pedido_item_opciones po
       JOIN pedido_items pi ON pi.id = po.pedido_item_id WHERE pi.pedido_id = $1`,
      [body.pedido_id]
    );
    assert.equal(opcionRows.rows.reduce((acc, r) => acc + r.cantidad, 0), 4);
    assert.ok(opcionRows.rows.every((r) => r.unidad_indice === null));
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos creates an order with independiente opciones, one choice per unit', async () => {
  const pool = getPool();
  try {
    const { negocioId, tortaId, tortaOpciones } = await datosBase(pool);
    const choc = tortaOpciones.find((o) => o.nombre === 'Chocolate');

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          items: [{ producto_id: tortaId, cantidad: 2, opciones: [choc.id, choc.id] }],
        })
      ),
    });

    assert.equal(res.statusCode, 201);
    const body = JSON.parse(res.body);
    const opcionRows = await pool.query(
      `SELECT unidad_indice, opcion_id FROM pedido_item_opciones po
       JOIN pedido_items pi ON pi.id = po.pedido_item_id WHERE pi.pedido_id = $1 ORDER BY unidad_indice`,
      [body.pedido_id]
    );
    assert.deepEqual(
      opcionRows.rows.map((r) => r.unidad_indice),
      [1, 2]
    );
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects a blocked fecha_entrega with 400', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const fechaBloqueada = '2027-02-20';
    await pool.query(
      'INSERT INTO dias_bloqueados (negocio_id, fecha) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [negocioId, fechaBloqueada]
    );

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          fecha_entrega: fechaBloqueada,
          items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
        })
      ),
    });

    assert.equal(res.statusCode, 400);
    assert.ok(JSON.parse(res.body).error);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects incomplete opciones with 400, not a crash', async () => {
  const pool = getPool();
  try {
    const { negocioId, tortaId, tortaOpciones } = await datosBase(pool);
    const choc = tortaOpciones.find((o) => o.nombre === 'Chocolate');

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          items: [{ producto_id: tortaId, cantidad: 2, opciones: [choc.id, null] }],
        })
      ),
    });

    assert.equal(res.statusCode, 400);
    assert.ok(JSON.parse(res.body).error);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos reuses an existing cliente by telefono instead of duplicating it', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const body = pedidoBase({
      negocio_id: negocioId,
      items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
    });

    await handler({ body: JSON.stringify(body) });
    await handler({ body: JSON.stringify(body) });

    const clientes = await pool.query('SELECT count(*) FROM clientes WHERE negocio_id = $1 AND telefono = $2', [
      negocioId,
      '1122334455',
    ]);
    assert.equal(clientes.rows[0].count, '1');
  } finally {
    await pool.end();
  }
});

test('a product with max_opciones 0 requires no opciones and still creates the order', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
        })
      ),
    });

    assert.equal(res.statusCode, 201);
  } finally {
    await pool.end();
  }
});
