import { randomUUID } from 'node:crypto';

const PESO_MAXIMO = 1024 * 1024;
const CANTIDAD_MAXIMA = 5;
const RUTA = '/api/foto?id=';

// Las direcciones de las fotos de un producto `p`, en orden.
export const FOTOS_SQL = `ARRAY(SELECT '${RUTA}' || f.id FROM fotos f WHERE f.producto_id = p.id ORDER BY f.orden, f.id)`;

// El panel manda siempre un JPEG ya achicado, en base64.
function esJpeg(foto) {
  if (foto.length > (PESO_MAXIMO * 4) / 3 || !/^[A-Za-z0-9+/]+=*$/.test(foto)) return false;
  return Buffer.from(foto, 'base64').subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
}

export const fotosValidas = (fotos) =>
  Array.isArray(fotos) && fotos.length <= CANTIDAD_MAXIMA && fotos.every((f) => typeof f === 'string' && (f.startsWith(RUTA) || esJpeg(f)));

// `fotos` es la lista completa, en orden: las que ya tenía van con su dirección
// y las nuevas en base64. Las que no vienen se quitan. Devuelve si se pudo.
export async function guardarFotos(client, producto, fotos) {
  const { rows } = await client.query('SELECT id FROM fotos WHERE producto_id = $1', [producto.id]);
  const previas = rows.map((f) => f.id);
  const quedan = fotos.filter((f) => f.startsWith(RUTA)).map((f) => f.slice(RUTA.length));
  if (new Set(quedan).size < quedan.length || quedan.some((id) => !previas.includes(id))) return false;

  // Las que están en una copia se sueltan, sin borrarlas.
  await client.query('UPDATE fotos SET producto_id = NULL WHERE producto_id = $1 AND NOT (id = ANY($2::uuid[]))', [producto.id, quedan]);
  await client.query(
    `DELETE FROM fotos f WHERE f.negocio_id = $1 AND f.producto_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM copias_productos c WHERE c.negocio_id = $1 AND f.id = ANY(c.fotos))`,
    [producto.negocio_id]
  );
  for (const [orden, foto] of fotos.entries()) {
    if (foto.startsWith(RUTA)) {
      await client.query('UPDATE fotos SET orden = $2 WHERE id = $1', [foto.slice(RUTA.length), orden]);
    } else {
      await client.query('INSERT INTO fotos (id, negocio_id, producto_id, orden, datos) VALUES ($1, $2, $3, $4, $5)', [
        randomUUID(),
        producto.negocio_id,
        producto.id,
        orden,
        Buffer.from(foto, 'base64'),
      ]);
    }
  }
  return true;
}
