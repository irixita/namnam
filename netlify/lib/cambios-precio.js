import { precioValido } from './productos.js';

const falla = (error, statusCode) => Object.assign(new Error(error), { statusCode });
const VIGENTE = "deshecho_en IS NULL AND creado_en > now() - interval '24 hours'";

function validar(cambios) {
  const vale =
    Array.isArray(cambios) &&
    cambios.length > 0 &&
    cambios.every((c) => Number.isInteger(c?.id) && Number.isFinite(c.antes) && precioValido(c.despues) && c.antes !== c.despues) &&
    new Set(cambios.map((c) => c.id)).size === cambios.length;
  if (!vale) throw falla('datos inválidos', 400);
}

// Guarda exactamente lo que se vio en pantalla, o nada si algo ya cambió.
export async function aplicarCambio(client, negocioId, cambios) {
  validar(cambios);
  const detalle = JSON.stringify(cambios.map(({ id, antes, despues }) => ({ id, antes, despues })));
  await tomarNegocio(client, negocioId);
  const { rowCount } = await client.query(
    `UPDATE productos p SET precio = c.despues
     FROM jsonb_to_recordset($2::jsonb) AS c(id int, antes numeric, despues numeric)
     WHERE p.id = c.id AND p.negocio_id = $1 AND p.precio = c.antes AND p.borrado_en IS NULL`,
    [negocioId, detalle]
  );
  if (rowCount !== cambios.length) throw falla('Algún precio cambió mientras mirabas. Revisá cómo quedan y probá de nuevo.', 409);
  const { rows } = await client.query('INSERT INTO cambios_precio (negocio_id, detalle) VALUES ($1, $2) RETURNING id', [negocioId, detalle]);
  return rows[0].id;
}

// Los cambios de un negocio van de a uno: siempre se sabe cuál fue el último.
const tomarNegocio = (client, negocioId) => client.query('SELECT 1 FROM negocios WHERE id = $1 FOR NO KEY UPDATE', [negocioId]);

// El último cambio, si todavía se puede deshacer.
export async function ultimoCambio(db, negocioId) {
  const { rows } = await db.query(
    `SELECT id, jsonb_array_length(detalle) AS cantidad, creado_en FROM cambios_precio
     WHERE id = (SELECT max(id) FROM cambios_precio WHERE negocio_id = $1) AND ${VIGENTE}`,
    [negocioId]
  );
  return rows[0] ?? null;
}

// No toca los precios que se editaron después.
export async function deshacerCambio(client, negocioId, id) {
  await tomarNegocio(client, negocioId);
  const ultimo = await ultimoCambio(client, negocioId);
  if (ultimo?.id !== id) throw falla('Ese cambio ya no se puede deshacer.', 409);
  const { rowCount } = await client.query(
    `UPDATE productos p SET precio = c.antes
     FROM cambios_precio k, jsonb_to_recordset(k.detalle) AS c(id int, antes numeric, despues numeric)
     WHERE k.id = $1 AND p.id = c.id AND p.negocio_id = $2 AND p.precio = c.despues`,
    [id, negocioId]
  );
  await client.query('UPDATE cambios_precio SET deshecho_en = now() WHERE id = $1', [id]);
  return { devueltos: rowCount, editados: ultimo.cantidad - rowCount };
}
