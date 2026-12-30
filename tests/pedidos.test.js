import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { seed } from '../db/seed.js';
import { handler } from '../netlify/functions/pedidos.js';
import { crearNegocio } from './ayuda.js';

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

// Uno por pedido: hay un límite por teléfono, y la base queda entre corridas.
const telefonoNuevo = () => `11${randomInt(1e8, 1e9)}`;

function pedidoBase(overrides) {
  return {
    cliente_nombre: 'Mora',
    cliente_telefono: telefonoNuevo(),
    tipo_entrega: 'retiro',
    direccion: null,
    fecha_entrega: '2027-01-15',
    hora_entrega: '11:00',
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
      body.cliente_telefono,
    ]);
    assert.equal(clientes.rows[0].count, '1');
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects a fractional cantidad with 400, not 500', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const antes = await pool.query('SELECT count(*) FROM pedidos WHERE negocio_id = $1', [negocioId]);

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({ negocio_id: negocioId, items: [{ producto_id: sorrentinosId, cantidad: 1.5, opciones: {} }] })
      ),
    });
    assert.equal(res.statusCode, 400);

    const despues = await pool.query('SELECT count(*) FROM pedidos WHERE negocio_id = $1', [negocioId]);
    assert.equal(despues.rows[0].count, antes.rows[0].count);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects an opcion that belongs to a different product', async () => {
  const pool = getPool();
  try {
    const { negocioId, tortaId, tortaOpciones, categoriaId } = await datosBase(pool);
    const { opciones: otraProductoOpciones } = await crearProductoConjunto(pool, negocioId, categoriaId);
    const choc = tortaOpciones.find((o) => o.nombre === 'Chocolate');

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          items: [{ producto_id: tortaId, cantidad: 2, opciones: [choc.id, otraProductoOpciones[0].id] }],
        })
      ),
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects a product marked as not disponible', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    await pool.query('UPDATE productos SET disponible = false WHERE id = $1', [sorrentinosId]);

    try {
      const res = await handler({
        body: JSON.stringify(
          pedidoBase({ negocio_id: negocioId, items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }] })
        ),
      });
      assert.equal(res.statusCode, 400);
    } finally {
      await pool.query('UPDATE productos SET disponible = true WHERE id = $1', [sorrentinosId]);
    }
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects an invalid tipo_entrega with 400', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          tipo_entrega: 'teletransporte',
          items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
        })
      ),
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects a calendar date that does not exist, like February 30th', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          fecha_entrega: '2027-02-30',
          items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
        })
      ),
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects a non-numeric negocio_id with 400, not 500', async () => {
  const pool = getPool();
  try {
    const { sorrentinosId } = await datosBase(pool);
    const res = await handler({
      body: JSON.stringify(
        pedidoBase({ negocio_id: 'abc', items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }] })
      ),
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos never accepts another customer\'s saved address id', async () => {
  const pool = getPool();
  try {
    const telefono = telefonoNuevo();
    const { negocioId, sorrentinosId } = await datosBase(pool);

    const primero = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          cliente_telefono: telefono,
          tipo_entrega: 'envio',
          direccion: { etiqueta: 'Casa', direccion: 'Secreta 1' },
          items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
        })
      ),
    });
    assert.equal(primero.statusCode, 201);
    const direccionAjena = await pool.query(
      `SELECT dc.id FROM direcciones_cliente dc JOIN clientes c ON c.id = dc.cliente_id
       WHERE c.negocio_id = $1 AND c.telefono = $2`,
      [negocioId, telefono]
    );

    const segundo = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          cliente_telefono: telefonoNuevo(),
          tipo_entrega: 'envio',
          direccion: { id: direccionAjena.rows[0].id },
          items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
        })
      ),
    });
    assert.equal(segundo.statusCode, 400);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos leaves no partial rows when a later item in the same order fails validation', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId, tortaId } = await datosBase(pool);
    const pedidosAntes = await pool.query('SELECT count(*) FROM pedidos WHERE negocio_id = $1', [negocioId]);

    const res = await handler({
      body: JSON.stringify(
        pedidoBase({
          negocio_id: negocioId,
          items: [
            { producto_id: sorrentinosId, cantidad: 1, opciones: {} },
            { producto_id: tortaId, cantidad: 1, opciones: [] },
          ],
        })
      ),
    });
    assert.equal(res.statusCode, 400);

    const pedidosDespues = await pool.query('SELECT count(*) FROM pedidos WHERE negocio_id = $1', [negocioId]);
    assert.equal(pedidosDespues.rows[0].count, pedidosAntes.rows[0].count);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos reuses the same cliente regardless of phone formatting', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const item = { producto_id: sorrentinosId, cantidad: 1, opciones: {} };

    await handler({ body: JSON.stringify(pedidoBase({ negocio_id: negocioId, cliente_telefono: '11 2233-4455', items: [item] })) });
    await handler({ body: JSON.stringify(pedidoBase({ negocio_id: negocioId, cliente_telefono: '(11) 2233 4455', items: [item] })) });

    const clientes = await pool.query('SELECT count(*) FROM clientes WHERE negocio_id = $1 AND telefono = $2', [
      negocioId,
      '1122334455',
    ]);
    assert.equal(clientes.rows[0].count, '1');
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos reuses an identical saved address instead of duplicating it', async () => {
  const pool = getPool();
  try {
    const telefono = telefonoNuevo();
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const body = pedidoBase({
      negocio_id: negocioId,
      cliente_telefono: telefono,
      tipo_entrega: 'envio',
      direccion: { etiqueta: 'Casa', direccion: 'Siempre Viva 742' },
      items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }],
    });

    await handler({ body: JSON.stringify(body) });
    await handler({ body: JSON.stringify(body) });

    const direcciones = await pool.query(
      `SELECT count(*) FROM direcciones_cliente dc JOIN clientes c ON c.id = dc.cliente_id
       WHERE c.negocio_id = $1 AND c.telefono = $2`,
      [negocioId, telefono]
    );
    assert.equal(direcciones.rows[0].count, '1');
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

test('POST /api/pedidos stores the chosen time slot, start and end', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    const res = await handler({
      body: JSON.stringify(
        pedidoBase({ negocio_id: negocioId, items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }] })
      ),
    });
    assert.equal(res.statusCode, 201);
    const { rows } = await pool.query('SELECT entrega_desde, entrega_hasta FROM pedidos WHERE id = $1', [
      JSON.parse(res.body).pedido_id,
    ]);
    assert.deepEqual(rows[0], { entrega_desde: '11:00:00', entrega_hasta: '13:00:00' });
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rejects a missing time, one while closed, and one that is not a slot start', async () => {
  const pool = getPool();
  try {
    const { negocioId, sorrentinosId } = await datosBase(pool);
    for (const hora_entrega of [undefined, '03:00', '11:30', 'x']) {
      const res = await handler({
        body: JSON.stringify(
          pedidoBase({ negocio_id: negocioId, hora_entrega, items: [{ producto_id: sorrentinosId, cantidad: 1, opciones: {} }] })
        ),
      });
      assert.equal(res.statusCode, 400, `hora_entrega=${hora_entrega}`);
      assert.match(JSON.parse(res.body).error, /horario/);
    }
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos acepta hora_entrega null solo si ese tipo de entrega es por día', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool, { tiempo_envio: 'dia' });
    const pedir = (extra) =>
      handler({
        body: JSON.stringify(
          pedidoBase({ negocio_id: negocioId, hora_entrega: null, items: [{ producto_id: productoId, cantidad: 1 }], ...extra })
        ),
      });
    const envio = await pedir({ tipo_entrega: 'envio', direccion: { direccion: 'Calle Falsa 123' } });
    assert.equal(envio.statusCode, 201);
    const { rows } = await pool.query('SELECT entrega_desde, entrega_hasta FROM pedidos WHERE id = $1', [
      JSON.parse(envio.body).pedido_id,
    ]);
    assert.deepEqual(rows[0], { entrega_desde: null, entrega_hasta: null });
    assert.equal((await pedir({ tipo_entrega: 'retiro' })).statusCode, 400);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos rechaza un pedido dentro de la anticipación mínima, por franja y por día', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool, { tiempo_envio: 'dia', anticipacion_minutos: 60 * 24 * 365 });
    const items = [{ producto_id: productoId, cantidad: 1 }];
    const retiro = await handler({ body: JSON.stringify(pedidoBase({ negocio_id: negocioId, items })) });
    const envio = await handler({
      body: JSON.stringify(
        pedidoBase({ negocio_id: negocioId, items, hora_entrega: null, tipo_entrega: 'envio', direccion: { direccion: 'Calle 1' } })
      ),
    });
    assert.equal(retiro.statusCode, 400);
    assert.equal(envio.statusCode, 400);
    assert.match(JSON.parse(envio.body).error, /Ya no llegamos/);
  } finally {
    await pool.end();
  }
});

test('POST /api/pedidos devuelve el horario guardado, y marca los rechazos por fecha u horario', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool, { franja_minutos: 60 });
    const pedir = (extra) =>
      handler({ body: JSON.stringify(pedidoBase({ negocio_id: negocioId, items: [{ producto_id: productoId, cantidad: 1 }], ...extra })) });
    const bien = JSON.parse((await pedir({ hora_entrega: '11:00' })).body);
    assert.deepEqual([bien.entrega_desde, bien.entrega_hasta], ['11:00', '12:00']);
    assert.equal(JSON.parse((await pedir({ hora_entrega: null })).body).codigo, 'entrega');
    assert.equal(JSON.parse((await pedir({ fecha_entrega: '2020-01-01' })).body).codigo, 'entrega');
    assert.equal(JSON.parse((await pedir({ items: [{ producto_id: productoId, cantidad: 0 }] })).body).codigo, undefined);
  } finally {
    await pool.end();
  }
});
