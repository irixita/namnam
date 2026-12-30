import test from 'node:test';
import assert from 'node:assert/strict';
import { alDia } from './items.js';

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
