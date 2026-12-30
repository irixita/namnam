import test from 'node:test';
import assert from 'node:assert/strict';
import { agregarItem, ajustable, conCantidad } from './items.js';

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
  assert.equal(mezcla[0].opcionesTexto, '4 Chocolate, 3 Vainilla');
});

test('cambiar la cantidad mantiene el sabor; con sabores mezclados no se puede adivinar', () => {
  assert.equal(conCantidad(pan, 30).cantidad, 30);
  assert.deepEqual(conCantidad(torta(1, 10), 3).opciones, [10, 10, 10]);
  assert.deepEqual(conCantidad(noquis({ 10: 1 }), 4).opciones, { 10: 4 });
  assert.equal(conCantidad(noquis({ 10: 1 }), 4).opcionesTexto, '4 Chocolate');
  assert.deepEqual([pan, torta(2, 10), noquis({ 10: 1 }), noquis({ 10: 1, 11: 1 })].map(ajustable), [true, true, true, false]);
});
