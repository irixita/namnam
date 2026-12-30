import test from 'node:test';
import assert from 'node:assert/strict';
import { agregarItem, ajustable, alDia, conCantidad, ponerCantidad, sacarUno } from './items.js';

const sabores = [{ id: 10, nombre: 'Chocolate' }, { id: 11, nombre: 'Vainilla' }];
const pan = { productoId: 1, nombre: 'Pan', precioUnitario: 100, cantidad: 1, opciones: {} };
const torta = (cantidad, id) => ({
  productoId: 9, nombre: 'Torta', precioUnitario: 900, cantidad, sabores, opciones: Array(cantidad).fill(id),
});
const noquis = (opciones) => ({
  productoId: 5, nombre: 'Ñoquis', precioUnitario: 500, sabores, opciones,
  cantidad: Object.values(opciones).reduce((a, b) => a + b, 0),
});

test('agregar lo mismo suma en su renglón; otro producto u otros sabores van aparte', () => {
  const items = [pan, torta(2, 10), { ...pan, cantidad: 4 }, torta(1, 10), torta(1, 11)].reduce(agregarItem, []);
  assert.deepEqual(items.map((i) => [i.nombre, i.cantidad, i.opciones, i.opcionesTexto]), [
    ['Pan', 5, {}, undefined],
    ['Torta', 3, [10, 10, 10], '3 Chocolate'],
    ['Torta', 1, [11], undefined],
  ]);
  const mezcla = [noquis({ 10: 1, 11: 2 }), noquis({ 11: 1, 10: 3 }), noquis({ 10: 2 })].reduce(agregarItem, []);
  assert.deepEqual(mezcla.map((i) => [i.cantidad, i.opciones]), [[7, { 10: 4, 11: 3 }], [2, { 10: 2 }]]);
  assert.equal(mezcla[0].opcionesTexto, '4 Chocolate + 3 Vainilla');
});

test('cambiar la cantidad mantiene el sabor; con sabores mezclados no se puede adivinar', () => {
  assert.equal(conCantidad(pan, 30).cantidad, 30);
  assert.deepEqual(conCantidad(torta(1, 10), 3).opciones, [10, 10, 10]);
  assert.deepEqual(conCantidad(noquis({ 10: 1 }), 4).opciones, { 10: 4 });
  assert.equal(conCantidad(noquis({ 10: 1 }), 4).opcionesTexto, '4 Chocolate');
  assert.deepEqual([pan, torta(2, 10), noquis({ 10: 1 }), noquis({ 10: 1, 11: 1 })].map(ajustable), [true, true, true, false]);
});

const PAPA = { id: 1, nombre: 'Papa' };
const CALABAZA = { id: 2, nombre: 'Calabaza' };
const producto = (datos = {}) => ({
  id: 5, nombre: 'Ñoquis', precio_con_descuento: 900, disponible: true, max_opciones: 0, reparto_opciones: 'conjunto', opciones: [], ...datos,
});
const sueltos = { max_opciones: 2, reparto_opciones: 'independiente', opciones: [PAPA, CALABAZA] };
const mezclados = { ...sueltos, max_opciones: 1, reparto_opciones: 'conjunto' };
const item = (datos = {}) => ({ productoId: 5, nombre: 'Viejo', precioUnitario: 800, cantidad: 2, sabores: [], ...datos });

test('alDia: lo que sigue a la venta pasa al nombre, el precio y los sabores de ahora', () => {
  const actual = alDia(item(), producto());
  assert.deepEqual([actual.nombre, actual.precioUnitario, actual.cantidad], ['Ñoquis', 900, 2]);
  const conSabor = alDia(item({ opciones: [2, 2], sabores: [{ id: 2, nombre: 'Zapallo' }] }), producto(sueltos));
  assert.equal(conSabor.opcionesTexto, '2 Calabaza');
});

test('alDia: null si no se vende, o si lo elegido ya no vale', () => {
  assert.equal(alDia(item(), undefined), null);
  assert.equal(alDia(item(), producto({ disponible: false })), null);
  assert.equal(alDia(item(), producto(sueltos)), null, 'ahora hay que elegir');
  assert.equal(alDia(item({ opciones: [1, 1] }), producto()), null, 'ya no tiene opciones');
  assert.equal(alDia(item({ opciones: [1, 3] }), producto(sueltos)), null, 'esa opción se quitó');
  assert.equal(alDia(item({ opciones: { 1: 2 } }), producto(sueltos)), null, 'se elige de otra forma');
  assert.equal(alDia(item({ opciones: [1, 1] }), producto(mezclados)), null);
  assert.ok(alDia(item({ opciones: { 1: 2 } }), producto(mezclados)));
  assert.equal(alDia(item({ opciones: { 1: 1, 2: 1 } }), producto(mezclados)), null, 'pasa el máximo');
});

const promo = (cantidad, opciones) => ({ productoId: 7, nombre: 'Promo', precioUnitario: 100, cantidad, sabores, opciones, unidades: 4 });

test('promos: la misma mezcla suma en su renglón, otra va aparte, y la cantidad multiplica la mezcla', () => {
  const items = [promo(1, { 10: 2, 11: 2 }), promo(1, { 11: 2, 10: 2 }), promo(1, { 10: 3, 11: 1 }), promo(1, { 10: 4 })].reduce(agregarItem, []);
  assert.deepEqual(items.map((i) => [i.cantidad, i.opciones]), [[2, { 10: 4, 11: 4 }], [1, { 10: 3, 11: 1 }], [1, { 10: 4 }]]);
  assert.equal(items[0].opcionesTexto, '2 Chocolate + 2 Vainilla', 'dice qué lleva cada una');
  assert.ok(items.every(ajustable));
  const cinco = conCantidad(items[1], 5);
  assert.deepEqual([cinco.cantidad, cinco.opciones, cinco.opcionesTexto], [5, { 10: 15, 11: 5 }, '3 Chocolate + 1 Vainilla']);
  assert.deepEqual(conCantidad(cinco, 1).opciones, { 10: 3, 11: 1 });
});

test('alDia: una promo vale mientras traiga lo mismo', () => {
  const datos = { max_opciones: 2, opciones: [PAPA, CALABAZA], unidades: 4 };
  const dos = item({ opciones: { 1: 6, 2: 2 }, unidades: 4 });
  assert.equal(alDia(dos, producto(datos)).opcionesTexto, '3 Papa + 1 Calabaza');
  assert.equal(alDia(dos, producto({ ...datos, unidades: 6 })), null);
  assert.equal(alDia(dos, producto({ ...datos, unidades: null })), null);
  assert.equal(alDia(dos, producto({ ...datos, max_opciones: 1 })), null);
  assert.equal(alDia(item({ opciones: { 1: 2 } }), producto(datos)), null, 'antes no era una promo');
});

test('combos: suman y se multiplican enteros, y valen mientras cada parte cierre', () => {
  const partes = [{ nombre: 'Sorrentinos', unidades: 2 }, { nombre: 'Tartas', unidades: 1 }];
  const opciones = [{ id: 1, nombre: 'Papa', parte: 'Sorrentinos' }, { id: 2, nombre: 'Calabaza', parte: 'Tartas' }];
  const datos = { max_opciones: 2, opciones, unidades: 3, partes };
  const uno = item({ cantidad: 1, opciones: { 1: 2, 2: 1 }, unidades: 3, sabores: opciones });
  const dos = agregarItem([uno], uno)[0];
  assert.deepEqual([dos.cantidad, dos.opciones], [2, { 1: 4, 2: 2 }]);
  assert.equal(alDia(dos, producto(datos)).opcionesTexto, 'Sorrentinos: 2 Papa · Tartas: 1 Calabaza');
  assert.equal(alDia({ ...uno, opciones: { 1: 1, 2: 2 } }, producto(datos)), null, 'el total cierra pero las partes no');
});

test('sacar uno baja el renglón o lo quita; poner cantidad va al único renglón del producto', () => {
  const chocolate = item({ cantidad: 2, opciones: [10, 10], sabores: [{ id: 10, nombre: 'Chocolate' }] });
  const mezcla = item({ cantidad: 2, opciones: { 10: 1, 11: 1 } });
  const [uno, igual] = sacarUno([chocolate, mezcla], chocolate);
  assert.deepEqual([uno.cantidad, uno.opciones, uno.opcionesTexto, igual], [1, [10], '1 Chocolate', mezcla]);
  assert.deepEqual(sacarUno([uno, mezcla], uno), [mezcla]);
  assert.deepEqual(sacarUno([mezcla], mezcla), []);
  const simple = item({ cantidad: 1, opciones: {} });
  assert.equal(ponerCantidad([simple], simple.productoId, 5)[0].cantidad, 5);
  assert.deepEqual(ponerCantidad([simple], simple.productoId, 0), []);
});
