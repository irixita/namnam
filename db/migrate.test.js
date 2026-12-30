import test from 'node:test';
import assert from 'node:assert/strict';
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
