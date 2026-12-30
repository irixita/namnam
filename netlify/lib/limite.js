export function ipDe(event) {
  return event.headers?.['x-nf-client-connection-ip'];
}

// Registra el intento y dice si esa ip ya superó el máximo en la ventana.
// Sin ip (fuera de Netlify) no limita: no habría a quién atribuirlo.
export async function superaLimite(db, { clave, ip, max, minutos }) {
  if (!ip) return false;
  await db.query("DELETE FROM intentos WHERE creado_en < now() - interval '1 day'");
  await db.query('INSERT INTO intentos (clave, ip) VALUES ($1, $2)', [clave, ip]);
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM intentos
     WHERE clave = $1 AND ip = $2 AND creado_en > now() - make_interval(mins => $3)`,
    [clave, ip, minutos]
  );
  return rows[0].n > max;
}

export const RESPUESTA_LIMITE = {
  statusCode: 429,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' }),
};
