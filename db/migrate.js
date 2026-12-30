import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, 'migrations');

// Arbitrary fixed key: serializes concurrent callers so two processes
// running migrations at once don't race on creating the same tables.
// pg_advisory_lock is session-scoped, so this needs a direct (session)
// connection — Neon's "-pooler" transaction-pooling connection string
// would not hold the lock across these queries.
const MIGRATION_LOCK_KEY = 823746501;

// Everything below runs on this one lockClient connection, never on a
// second pool.connect() — with a pool sized down to its lock holder (e.g.
// max: 1), a second checkout would wait forever for a connection the lock
// holder itself is holding. One connection in, one connection out.
export async function runMigrations(pool) {
  const lockClient = await pool.connect();
  try {
    await lockClient.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);

    await lockClient.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const { rows } = await lockClient.query('SELECT filename FROM schema_migrations');
    const applied = new Set(rows.map((r) => r.filename));

    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const appliedNow = [];
    for (const filename of files) {
      if (applied.has(filename)) continue;
      const sql = readFileSync(path.join(migrationsDir, filename), 'utf8');
      try {
        await lockClient.query('BEGIN');
        await lockClient.query(sql);
        await lockClient.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
        await lockClient.query('COMMIT');
        appliedNow.push(filename);
      } catch (err) {
        await lockClient.query('ROLLBACK');
        throw err;
      }
    }

    return appliedNow;
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    lockClient.release();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { getPool } = await import('./client.js');
  const pool = getPool();
  const applied = await runMigrations(pool);
  console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'No pending migrations');
  await pool.end();
}
