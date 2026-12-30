import { randomUUID } from 'node:crypto';

const PESO_MAXIMO = 1024 * 1024;
const RUTA = '/api/foto?id=';

// El panel manda siempre un JPEG ya achicado, en base64.
export function fotoValida(foto) {
  if (typeof foto !== 'string' || foto.length > (PESO_MAXIMO * 4) / 3 || !/^[A-Za-z0-9+/]+=*$/.test(foto)) return false;
  return Buffer.from(foto, 'base64').subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
}

// Pone la foto nueva, o ninguna si es null, y borra la que tenía.
export async function cambiarFoto(client, producto, foto) {
  const id = foto === null ? null : randomUUID();
  if (id) {
    await client.query('INSERT INTO fotos (id, negocio_id, datos) VALUES ($1, $2, $3)', [id, producto.negocio_id, Buffer.from(foto, 'base64')]);
  }
  await client.query('UPDATE productos SET foto_url = $2 WHERE id = $1', [producto.id, id && RUTA + id]);
  if (producto.foto_url?.startsWith(RUTA)) {
    await client.query('DELETE FROM fotos WHERE id = $1 AND negocio_id = $2', [producto.foto_url.slice(RUTA.length), producto.negocio_id]);
  }
}
