export async function enTransaccion(pool, accion) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await accion(client);
    await client.query('COMMIT');
    return resultado;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
