import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { getPool } from './client.js';
import { runMigrations } from './migrate.js';

test('runMigrations is idempotent', async () => {
  const pool = getPool();
  try {
    const first = await runMigrations(pool);
    assert.ok(first.includes('001_catalogo.sql'));
    const second = await runMigrations(pool);
    assert.deepEqual(second, []);
  } finally {
    await pool.end();
  }
});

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
    assert.deepEqual(combined, ['001_catalogo.sql']);
  } finally {
    await pool.end();
    const cleanupPool = getPool();
    await cleanupPool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await cleanupPool.end();
  }
});
