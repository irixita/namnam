import { getPool } from '../../db/client.js';
import { responder } from '../lib/respuestas.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const SIN_FOTO = responder(404, { error: 'No encontramos esa foto.' });

export async function handler(event) {
  const id = event.queryStringParameters?.id;
  if (!UUID.test(id ?? '')) return SIN_FOTO;

  const pool = getPool();
  try {
    const { rows } = await pool.query('SELECT datos FROM fotos WHERE id = $1', [id]);
    if (!rows.length) return SIN_FOTO;
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        // Una dirección siempre es la misma foto: cambiarla crea otra.
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Netlify-CDN-Cache-Control': 'public, durable, max-age=31536000, immutable',
      },
      body: rows[0].datos.toString('base64'),
      isBase64Encoded: true,
    };
  } catch (err) {
    console.error('error en foto:', err);
    return responder(500, { error: 'error interno' });
  } finally {
    await pool.end();
  }
}
