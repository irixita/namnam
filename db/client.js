import pg from 'pg';

export function getPool() {
  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
}
