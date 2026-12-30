import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { getPool } from './client.js';
import { runMigrations } from './migrate.js';

test('runMigrations ensures the schema exists and is idempotent', async () => {
  // Doesn't assert this call is the one that applies the migration: other
  // test files call runMigrations against this same database too, and
  // whichever gets there first legitimately wins the race the advisory
  // lock serializes. What matters is the end state and that a second call
  // never re-applies it.
  const pool = getPool();
  try {
    await runMigrations(pool);
    const { rows } = await pool.query(
      "SELECT 1 FROM schema_migrations WHERE filename = '001_catalogo.sql'"
    );
    assert.equal(rows.length, 1);

    const second = await runMigrations(pool);
    assert.deepEqual(second, []);
  } finally {
    await pool.end();
  }
});

test(
  'concurrent runMigrations calls do not deadlock on a single-connection pool',
  { timeout: 10000 },
  async () => {
    // A pool with only one connection: if runMigrations ever needs a
    // second connection (e.g. pool.connect() per migration file) while
    // the lock holder keeps its own connection checked out, the second
    // caller can wait forever for a connection that never frees up.
    const schema = `migrate_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const setupPool = getPool();
    await setupPool.query(`CREATE SCHEMA "${schema}"`);
    await setupPool.end();

    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      options: `-c search_path=${schema}`,
      max: 1,
    });
    try {
      const [a, b] = await Promise.all([runMigrations(pool), runMigrations(pool)]);
      const combined = [...a, ...b];
      assert.deepEqual(combined, ['001_catalogo.sql', '002_pedidos.sql', '003_negocio_telefono.sql', '004_hora_entrega.sql']);
    } finally {
      await pool.end();
      const cleanupPool = getPool();
      await cleanupPool.query(`DROP SCHEMA "${schema}" CASCADE`);
      await cleanupPool.end();
    }
  }
);

test('concurrent runMigrations calls do not race on table creation', async () => {
  // Run inside a dedicated, disposable schema so this test's fresh-state
  // setup can't drop tables out from under other test files sharing the
  // same database while the suite runs concurrently.
  const schema = `migrate_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const setupPool = getPool();
  await setupPool.query(`CREATE SCHEMA "${schema}"`);
  await setupPool.end();

  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    options: `-c search_path=${schema}`,
  });
  try {
    const [a, b] = await Promise.all([runMigrations(pool), runMigrations(pool)]);
    const combined = [...a, ...b];
    assert.deepEqual(combined, ['001_catalogo.sql', '002_pedidos.sql', '003_negocio_telefono.sql', '004_hora_entrega.sql']);
  } finally {
    await pool.end();
    const cleanupPool = getPool();
    await cleanupPool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await cleanupPool.end();
  }
});
