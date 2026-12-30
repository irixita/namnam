// Los productos de los flyers que pasó el negocio el 30/12/2026. Corre al
// publicar y se carga una sola vez: después se editan desde el panel.
import { readFileSync } from 'node:fs';
import { crearProducto } from '../netlify/lib/productos.js';
import { enTransaccion } from '../netlify/lib/transaccion.js';

const CLASICOS = ['Jamón y queso', 'Salame y queso'];
const TERNERA = ['Ternera y queso', 'Ternera, tomate y huevo', 'Ternera, queso y morrón'];
const POLLO = ['Pollo, huevo y aceitunas', 'Pollo y ananá', 'Pollo, huevo y morrón'];
const CRUDO = 'Jamón crudo, rúcula y parmesano';

const bandejas = (n, clasicos, ternera, pollo, nam, opcionesNam) => [
  { nombre: `Clásicos x ${n}`, precio: clasicos, unidades: n, opciones: CLASICOS, fotos: ['clasicos'] },
  { nombre: `Ternera x ${n}`, precio: ternera, unidades: n, opciones: TERNERA, fotos: ['ternera'] },
  { nombre: `Pollo x ${n}`, precio: pollo, unidades: n, opciones: POLLO },
  { nombre: `Ñam Ñam x ${n}`, precio: nam, unidades: n, opciones: opcionesNam },
];
const NAM_GRANDES = ['Bondiola y queso', 'Jamón con roquefort', CRUDO];

const CATALOGO = [
  ['Promos', [
    { nombre: '2 pizzas especiales + 2 docenas de sfijas', precio: 32000, fotos: ['sfijas', 'pizza-especial'] },
  ]],
  ['Sándwiches de miga', [
    ...bandejas(8, 12000, 14000, 12800, 14000, ['Jamón con roquefort', CRUDO]),
    {
      nombre: 'Ñam Ñam especiales x 8',
      precio: 16000,
      unidades: 8,
      opciones: ['Palta, queso y tomate', 'Jamón crudo, rúcula, tomates confitados y olivas', 'Bondiola y queso'],
    },
  ]],
  ['Miga por cantidad', [
    ...bandejas(24, 36000, 42000, 38000, 42000, NAM_GRANDES),
    ...bandejas(48, 70000, 82000, 74000, 82000, NAM_GRANDES),
    ...bandejas(100, 135000, 160000, 145000, 160000, NAM_GRANDES),
  ]],
  ['Burritos', [
    {
      nombre: '4 burritos a elección',
      precio: 22000,
      unidades: 4,
      opciones: ['Carne con cebolla caramelizada', 'Carne con verduras', 'Bondiola a la barbacoa'],
      fotos: ['burrito', 'envuelto', 'burritos-pack'],
    },
    { nombre: '4 burritos espinaca, ricota y queso', precio: 20000, fotos: ['envuelto'] },
  ]],
  ['Platos', [{ nombre: 'Humita con queso y chimi', precio: 9000, fotos: ['humita'] }]],
];

const leerFoto = (nombre) => readFileSync(new URL(`./fotos/${nombre}.jpg`, import.meta.url)).toString('base64');

// Devuelve cuántos productos cargó.
export function cargarCatalogo(pool, negocioId) {
  return enTransaccion(pool, async (client) => {
    const { rowCount: primeraVez } = await client.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [
      `catalogo-2026-12-30-negocio-${negocioId}`,
    ]);
    if (!primeraVez) return 0;
    let cargados = 0;
    for (const [categoria, productos] of CATALOGO) {
      for (const { fotos = [], ...producto } of productos) {
        await crearProducto(client, negocioId, { ...producto, categoria_nueva: categoria, fotos: fotos.map(leerFoto) });
        cargados++;
      }
    }
    // Estas categorías van primero.
    for (const [i, [nombre]] of CATALOGO.entries()) {
      await client.query('UPDATE categorias SET orden = $3 WHERE negocio_id = $1 AND nombre = $2', [negocioId, nombre, i - CATALOGO.length]);
    }
    return cargados;
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { getPool } = await import('./client.js');
  const pool = getPool();
  const { rows } = await pool.query("SELECT id FROM negocios WHERE nombre = 'Nam Nam' ORDER BY id LIMIT 1");
  console.log(`Productos cargados: ${await cargarCatalogo(pool, rows[0].id)}`);
  await pool.end();
}
