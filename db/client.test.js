import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from './client.js';

test('getPool uses DATABASE_URL when set', () => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://example.invalid/test';
  try {
    const pool = getPool();
    assert.equal(pool.options.connectionString, 'postgres://example.invalid/test');
    pool.end();
  } finally {
    process.env.DATABASE_URL = previous;
  }
});

test('getPool falls back to the Netlify database connection string when DATABASE_URL is unset', () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.throws(() => getPool(), /MissingDatabaseConnectionError|not been configured/);
  } finally {
    process.env.DATABASE_URL = previous;
  }
});
