import { fotosValidas, guardarFotos } from './fotos.js';

const PRECIO_MAXIMO = 99999999;

// En pesos enteros: así se ven y así se cobran.
export const precioValido = (v) => Number.isInteger(v) && v > 0 && v <= PRECIO_MAXIMO;

const texto = (v) => (typeof v === 'string' ? v.trim() : '');
const mismo = (a, b) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');
const falla = (error, statusCode = 400) => Object.assign(new Error(error), { statusCode });

const SIN_FOTO = 'No pudimos guardar las fotos. Volvé a abrir el producto y probá con otras: pueden ser hasta 5.';

const opcionesValidas = (v) => Array.isArray(v) && v.length <= 50 && v.every((o) => texto(o) && texto(o).length <= 60);
const repetidaEn = (nombres) => nombres.find((n, i) => nombres.findIndex((otro) => mismo(n, otro)) < i);

function parteValida(parte) {
  const { nombre, unidades, opciones, ...otros } = parte ?? {};
  return (
    texto(nombre) &&
    texto(nombre).length <= 40 &&
    Number.isInteger(unidades) &&
    unidades > 0 &&
    unidades <= 1000 &&
    opcionesValidas(opciones) &&
    opciones.length > 0 &&
    !Object.keys(otros).length
  );
}

const REGLAS = {
  nombre: [(v) => texto(v) && texto(v).length <= 80, 'Poné un nombre de hasta 80 letras.'],
  precio: [precioValido, 'El precio tiene que ser un número mayor a 0, sin centavos.'],
  descuento_pct: [
    (v) => v === null || (typeof v === 'number' && v > 0 && v < 100),
    'El descuento tiene que ser mayor a 0 y menor a 100.',
  ],
  categoria_id: [(v) => Number.isInteger(v) && v > 0 && v < 1e9, 'Elegí una categoría.'],
  categoria_nueva: [(v) => texto(v) && texto(v).length <= 40, 'Poné un nombre de hasta 40 letras para la categoría.'],
  disponible: [(v) => typeof v === 'boolean', 'datos inválidos'],
  oculto: [(v) => typeof v === 'boolean', 'datos inválidos'],
  opciones: [
    opcionesValidas,
    'Cada opción tiene que tener un nombre de hasta 60 letras, y pueden ser 50 como mucho.',
  ],
  fotos: [fotosValidas, SIN_FOTO],
  unidades: [(v) => v === null || (Number.isInteger(v) && v > 1 && v <= 1000), 'Las unidades que trae van de 2 a 1000.'],
  partes: [
    (v) => v === null || (Array.isArray(v) && v.length >= 2 && v.length <= 10 && v.every(parteValida)),
    'Un combo lleva de 2 a 10 partes, y cada una tiene que decir qué trae, cuántas y qué opciones hay.',
  ],
  maximo: [(v) => v === null || (Number.isInteger(v) && v > 0 && v <= 50), 'El máximo de opciones no es válido.'],
};

const DE_OPCIONES = ['opciones', 'maximo', 'unidades'];

// Lanza un error con el texto para mostrar si algún dato no sirve.
export function validarProducto(datos, { nuevo }) {
  const claves = datos ? Object.keys(datos).filter((c) => datos[c] !== undefined) : [];
  if (!claves.length || claves.some((c) => !Object.hasOwn(REGLAS, c))) throw falla('datos inválidos');
  for (const clave of claves) {
    const [vale, error] = REGLAS[clave];
    if (!vale(datos[clave])) throw falla(error);
  }
  if (nuevo && (datos.nombre === undefined || datos.precio === undefined)) throw falla('Faltan el nombre o el precio.');
  if (nuevo && datos.categoria_id === undefined && datos.categoria_nueva === undefined) throw falla('Elegí una categoría.');
  if (datos.partes && DE_OPCIONES.some((clave) => datos[clave] !== undefined)) throw falla('datos inválidos');
  for (const opciones of [datos.opciones ?? [], ...(datos.partes ?? []).map((p) => p.opciones)]) {
    const repetida = repetidaEn(opciones.map(texto));
    if (repetida) throw falla(`La opción "${repetida}" está repetida.`);
  }
  const parteRepetida = repetidaEn((datos.partes ?? []).map((p) => texto(p.nombre)));
  if (parteRepetida) throw falla(`La parte "${parteRepetida}" está repetida.`);
}

// Una categoría nueva que ya existe, escrita de otra forma, es la misma.
async function resolverCategoria(client, negocioId, { categoria_id: id, categoria_nueva: nueva }) {
  // Toma el negocio: dos pedidos a la vez no crean la misma categoría.
  await client.query('SELECT 1 FROM negocios WHERE id = $1 FOR NO KEY UPDATE', [negocioId]);
  const { rows } = await client.query('SELECT id, nombre, orden FROM categorias WHERE negocio_id = $1 ORDER BY orden, id', [negocioId]);
  if (nueva === undefined) {
    if (!rows.some((c) => c.id === id)) throw falla('Elegí una categoría.');
    return id;
  }
  const existente = rows.find((c) => mismo(c.nombre, texto(nueva)));
  if (existente) return existente.id;
  const creada = await client.query('INSERT INTO categorias (negocio_id, nombre, orden) VALUES ($1, $2, $3) RETURNING id', [
    negocioId,
    texto(nueva),
    Math.max(-1, ...rows.map((c) => c.orden)) + 1,
  ]);
  return creada.rows[0].id;
}

// Las quitadas se desactivan y, si vuelven, son las mismas de antes.
async function guardarOpciones(client, productoId, opciones) {
  const { rows } = await client.query('SELECT id, nombre, parte FROM opciones WHERE producto_id = $1 ORDER BY activa DESC, id', [productoId]);
  await client.query('UPDATE opciones SET activa = false WHERE producto_id = $1', [productoId]);
  for (const [orden, { nombre, parte = null }] of opciones.entries()) {
    const previa = rows.find((o) => mismo(o.nombre, nombre) && mismo(o.parte ?? '', parte ?? ''));
    if (previa) {
      await client.query('UPDATE opciones SET nombre = $2, orden = $3, parte = $4, activa = true WHERE id = $1', [previa.id, nombre, orden, parte]);
    } else {
      await client.query('INSERT INTO opciones (producto_id, nombre, orden, parte) VALUES ($1, $2, $3, $4)', [productoId, nombre, orden, parte]);
    }
  }
}

// Cuántas opciones distintas se pueden combinar; null si no hay tope.
export const maximoDe = (producto, cantidad) =>
  producto.reparto_opciones === 'conjunto' && producto.max_opciones > 0 && producto.max_opciones < cantidad
    ? producto.max_opciones
    : null;

// Un combo es una promo que trae la suma de sus partes, y cada parte lo suyo.
async function guardarPartes(client, producto, partes) {
  const opciones = partes.flatMap((p) => p.opciones.map((o) => ({ nombre: texto(o), parte: texto(p.nombre) })));
  await guardarOpciones(client, producto.id, opciones);
  await client.query("UPDATE productos SET partes = $2, unidades = $3, max_opciones = $4, reparto_opciones = 'conjunto' WHERE id = $1", [
    producto.id,
    JSON.stringify(partes.map((p) => ({ nombre: texto(p.nombre), unidades: p.unidades }))),
    partes.reduce((total, p) => total + p.unidades, 0),
    opciones.length,
  ]);
}

async function actualizarOpciones(client, producto, datos) {
  if (datos.partes) {
    await guardarPartes(client, producto, datos.partes);
    return;
  }
  if (producto.partes && datos.partes === null) {
    datos = { ...datos, opciones: datos.opciones ?? [], maximo: datos.maximo ?? null, unidades: datos.unidades ?? null };
  } else if (DE_OPCIONES.every((clave) => datos[clave] === undefined)) return;
  else if (producto.partes) throw falla('Este producto ahora es un combo. Volvé a abrirlo para cambiarlo.', 409);
  const contar = async () =>
    (await client.query('SELECT count(*)::int AS n FROM opciones WHERE producto_id = $1 AND activa', [producto.id])).rows[0].n;
  const topeAnterior = maximoDe(producto, await contar());
  if (datos.opciones !== undefined) await guardarOpciones(client, producto.id, datos.opciones.map((o) => ({ nombre: texto(o) })));
  const n = await contar();
  const pedido = datos.maximo === undefined ? topeAnterior : datos.maximo;
  // Con una sola opción no hay nada que repartir.
  const unidades = n > 1 ? (datos.unidades === undefined ? producto.unidades : datos.unidades) : null;
  const conTope = pedido !== null && pedido < n;
  await client.query('UPDATE productos SET max_opciones = $2, reparto_opciones = $3, unidades = $4, partes = NULL WHERE id = $1', [
    producto.id,
    conTope ? pedido : n,
    conTope || n === 0 || unidades ? 'conjunto' : 'independiente',
    unidades,
  ]);
}

const AL_FINAL = '(SELECT COALESCE(max(orden), -1) + 1 FROM productos WHERE categoria_id = $1)';

export async function crearProducto(client, negocioId, datos) {
  validarProducto(datos, { nuevo: true });
  const categoriaId = await resolverCategoria(client, negocioId, datos);
  const { rows } = await client.query(
    `INSERT INTO productos (categoria_id, negocio_id, nombre, precio, descuento_pct, disponible, oculto, orden)
     VALUES ($1, $2, $3, $4, $5, $6, $7, ${AL_FINAL}) RETURNING *`,
    [categoriaId, negocioId, texto(datos.nombre), datos.precio, datos.descuento_pct ?? null, datos.disponible ?? true, datos.oculto ?? false]
  );
  await actualizarOpciones(client, rows[0], datos);
  if (datos.fotos && !(await guardarFotos(client, rows[0], datos.fotos))) throw falla(SIN_FOTO);
  return rows[0].id;
}

// Cambia solo lo que viene en datos.
export async function editarProducto(client, negocioId, id, datos) {
  validarProducto(datos, { nuevo: false });
  const conCategoria = datos.categoria_id !== undefined || datos.categoria_nueva !== undefined;
  const categoriaId = conCategoria ? await resolverCategoria(client, negocioId, datos) : null;
  const { rows } = await client.query('SELECT * FROM productos WHERE id = $1 AND negocio_id = $2 AND borrado_en IS NULL FOR UPDATE', [id, negocioId]);
  if (!rows.length) throw falla('No encontramos ese producto.', 404);
  const [producto] = rows;
  if (categoriaId && categoriaId !== producto.categoria_id) {
    await client.query(`UPDATE productos SET orden = ${AL_FINAL}, categoria_id = $1 WHERE id = $2`, [categoriaId, id]);
  }
  const valor = (clave) => (datos[clave] === undefined ? producto[clave] : datos[clave]);
  await client.query('UPDATE productos SET nombre = $2, precio = $3, descuento_pct = $4, disponible = $5, oculto = $6 WHERE id = $1', [
    id,
    texto(valor('nombre')),
    valor('precio'),
    valor('descuento_pct'),
    valor('disponible'),
    valor('oculto'),
  ]);
  await actualizarOpciones(client, producto, datos);
  if (datos.fotos && !(await guardarFotos(client, producto, datos.fotos))) throw falla(SIN_FOTO);
}

// Borra un producto, o recupera uno borrado.
export async function borrarProducto(client, negocioId, id, borrar) {
  const { rowCount } = await client.query(
    `UPDATE productos SET borrado_en = CASE WHEN $3 THEN now() END
     WHERE id = $1 AND negocio_id = $2 AND (borrado_en IS NULL) = $3`,
    [id, negocioId, borrar]
  );
  if (!rowCount) throw falla('No encontramos ese producto.', 404);
}
