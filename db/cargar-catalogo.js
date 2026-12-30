// Los productos de los flyers que pasó el negocio el 30/12/2026. Corre al
// publicar y se carga una sola vez: después se editan desde el panel.
import { readFileSync } from 'node:fs';
import { crearProducto } from '../netlify/lib/productos.js';
import { enTransaccion } from '../netlify/lib/transaccion.js';

const CLASICOS = ['Jamón y queso', 'Salame y queso'];
const TERNERA = ['Ternera y queso', 'Ternera, tomate y huevo', 'Ternera, queso y morrón'];
const POLLO = ['Pollo, huevo y aceitunas', 'Pollo y ananá', 'Pollo, huevo y morrón'];
const TARTAS = ['Jamón y queso', 'Capresse', 'Pollo y puerro', 'Calabaza y queso', 'Choclo'];
const RELLENOS = ['Doble muzza', 'Jamón y queso', 'Roquefort'];
const SORRENTINOS = [
  'Jamón y queso',
  'Cebolla caramelizada y queso',
  'Calabaza y queso',
  'Ricota y nuez',
  'Jamón, queso y nuez',
  'Pollo y espinaca',
  'Cuatro quesos en masa de espinaca',
  'Cuatro quesos en masa de remolacha',
];
const CRUDO = 'Jamón crudo, rúcula y parmesano';

const bandejas = (n, clasicos, ternera, pollo, nam, opcionesNam) => [
  { nombre: `Clásicos x ${n}`, precio: clasicos, unidades: n, opciones: CLASICOS, fotos: ['clasicos'] },
  { nombre: `Ternera x ${n}`, precio: ternera, unidades: n, opciones: TERNERA, fotos: ['ternera'] },
  { nombre: `Pollo x ${n}`, precio: pollo, unidades: n, opciones: POLLO },
  { nombre: `Ñam Ñam x ${n}`, precio: nam, unidades: n, opciones: opcionesNam },
];
const NAM_GRANDES = ['Bondiola y queso', 'Jamón con roquefort', CRUDO];

const PIZZAS = ['Jamón', 'Salame', 'Napolitana', 'Cebolla caramelizada'];
const BOMBITAS = ['Muzzarella', 'Carne'];

// Las partes que se repiten en los combos.
const sorrentinos = (n) => ({ nombre: 'Sorrentinos (docenas)', unidades: n, opciones: SORRENTINOS });
const tartas = (n) => ({ nombre: 'Tartas individuales', unidades: n, opciones: TARTAS });
const noquisRellenos = (n) => ({ nombre: 'Ñoquis rellenos (kilos)', unidades: n, opciones: RELLENOS });
const bombitas = (n) => ({ nombre: 'Bombitas de papa (bandejas de 6)', unidades: n, opciones: BOMBITAS });

const CATALOGO = [
  ['Promos', [
    { nombre: '2 pizzas especiales + 2 docenas de sfijas', precio: 32000, fotos: ['sfijas', 'pizza-especial'] },
    { nombre: '4 pizzas: 2 comunes + 2 especiales', precio: 24000, fotos: ['pizza-especial-jamon', 'pizza-muzzarella', 'pizza-envasada'] },
    { nombre: 'Sorrentinos: 2 docenas de ternera y queso + 2 de jamón y queso', precio: 26000, fotos: ['sorrentinos'] },
    { nombre: 'Sorrentinos: 3 docenas de ternera y queso + 3 de jamón y queso', precio: 38000, fotos: ['sorrentinos'] },
    { nombre: '3 kilos de ñoquis rellenos', precio: 27000, unidades: 3, opciones: RELLENOS, fotos: ['noquis-rellenos'] },
    { nombre: '4 bandejas de bombitas de queso', precio: 25000, fotos: ['bombitas-queso'] },
    { nombre: '6 tartas individuales a elección', precio: 29000, unidades: 6, opciones: TARTAS, fotos: ['tarta'] },
    { nombre: '4 tartas individuales a elección', precio: 20000, unidades: 4, opciones: TARTAS, fotos: ['tarta'] },
    { nombre: '5 docenas de sorrentinos a elección', precio: 30000, unidades: 5, opciones: SORRENTINOS, fotos: ['sorrentinos-variados'] },
    {
      nombre: '2 kilos de ñoquis rellenos + 3 docenas de sorrentinos',
      precio: 37000,
      partes: [noquisRellenos(2), sorrentinos(3)],
      fotos: ['noquis-rellenos', 'sorrentinos-salsa'],
    },
    {
      nombre: 'Combo semanal: 2 docenas de sorrentinos, 3 tartas y 12 bombas de papa',
      precio: 39000,
      partes: [sorrentinos(2), tartas(3), bombitas(2)],
      fotos: ['sorrentinos-salsa', 'tartas-envasadas', 'bombas'],
    },
    {
      nombre: 'Combo: 3 docenas de sorrentinos, 2 kilos de ñoquis comunes y 2 de rellenos',
      precio: 41000,
      partes: [sorrentinos(3), { nombre: 'Ñoquis comunes (kilos)', unidades: 2, opciones: ['De papa'] }, noquisRellenos(2)],
      fotos: ['sorrentinos-salsa', 'noquis-rellenos'],
    },
    {
      nombre: 'Salva la semana: 2 pizzas, 2 tartas, 2 sorrentinos, 2 bombitas y 2 ñoquis',
      precio: 56000,
      partes: [{ nombre: 'Pizzas', unidades: 2, opciones: ['Muzzarella', ...PIZZAS] }, tartas(2), sorrentinos(2), bombitas(2), noquisRellenos(2)],
      fotos: ['pizza-horneada', 'tarta', 'sorrentinos-salsa', 'bombitas-queso', 'noquis-rellenos'],
    },
    // Oculta: es casi lo mismo que la de 4, falta confirmar si sigue.
    { nombre: '5 pizzas: 3 especiales + 2 de muzzarella', precio: 25000, fotos: ['pizza-especial-jamon', 'pizza-muzzarella'], oculto: true },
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
  // Sueltos, con los precios de la lista. Ocultos: hay que confirmar que sigan vigentes.
  ['Pastas', [
    { nombre: 'Sorrentinos clásicos (docena)', precio: 6000, opciones: SORRENTINOS, fotos: ['sorrentinos-variados', 'sorrentinos-salsa'], oculto: true },
    { nombre: 'Sorrentinos de ternera y queso (docena)', precio: 7000, fotos: ['sorrentinos'], oculto: true },
    { nombre: 'Ñoquis de papa (1 kilo)', precio: 5000, oculto: true },
    { nombre: 'Ñoquis rellenos (1 kilo)', precio: 9000, opciones: RELLENOS, fotos: ['noquis-rellenos'], oculto: true },
  ]],
  ['Pizzas y sfijas', [
    { nombre: 'Pizza de muzzarella', precio: 5000, fotos: ['pizza-muzzarella'], oculto: true },
    {
      nombre: 'Pizza especial',
      precio: 5500,
      opciones: PIZZAS,
      fotos: ['pizza-especial-jamon', 'pizza-envasada', 'pizza-horneada'],
      oculto: true,
    },
    { nombre: 'Pizza premium', precio: 6000, opciones: ['Ternera', 'Cebolla caramelizada y roquefort'], oculto: true },
    { nombre: 'Sfijas x 6', precio: 5000, fotos: ['sfijas'], oculto: true },
    { nombre: 'Sfijas x 12', precio: 9000, fotos: ['sfijas'], oculto: true },
  ]],
  ['Tartas', [
    { nombre: 'Tarta individual', precio: 5000, opciones: TARTAS, fotos: ['tarta', 'tartas-envasadas'], oculto: true },
    { nombre: 'Tarta individual de ternera, tomate y muzzarella', precio: 5500, fotos: ['tartas-envasadas'], oculto: true },
  ]],
  ['Bombitas', [{ nombre: 'Bombitas de papa x 6', precio: 6000, opciones: BOMBITAS, fotos: ['bombas'], oculto: true }]],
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
