import pg from 'pg';
import { getConnectionString } from '@netlify/database';

export function getPool() {
  const connectionString = process.env.DATABASE_URL ?? getConnectionString();
  return new pg.Pool({ connectionString });
}
