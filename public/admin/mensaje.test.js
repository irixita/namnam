import test from 'node:test';
import assert from 'node:assert/strict';
import { leerMensaje } from './mensaje.js';

const HOY = '2027-01-13'; // miércoles
const opciones = (...nombres) => nombres.map((nombre, i) => ({ id: i + 1, nombre }));
const producto = (id, nombre, datos = {}) => ({ id, nombre, max_opciones: 0, reparto_opciones: 'conjunto', unidades: null, partes: null, opciones: [], ...datos });
const SABORES = ['Carne con cebolla caramelizada', 'Carne con verduras', 'Bondiola a la barbacoa'];

const PIZZAS = producto(1, '2 pizzas muzzarella');
const SORRENTINOS = producto(2, 'Sorrentinos jamón y queso');
const TORTA = producto(3, 'Torta (hasta 2 sabores)', { max_opciones: 2, reparto_opciones: 'independiente', opciones: opciones('Chocolate', 'Vainilla', 'Dulce de leche') });
const EMPANADAS = producto(4, 'Docena de empanadas');
const BURRITOS = producto(5, '4 burritos a elección', { max_opciones: 3, unidades: 4, opciones: opciones(...SABORES) });
const DE_ESPINACA = producto(6, '4 burritos espinaca, ricota y queso');
const MIGA8 = producto(7, 'Clásicos x 8', { max_opciones: 2, unidades: 8, opciones: opciones('Jamón y queso', 'Salame y queso') });
const MIGA24 = producto(8, 'Clásicos x 24', { max_opciones: 2, unidades: 24, opciones: opciones('Jamón y queso', 'Salame y queso') });
const COMBO = producto(9, 'Salva la semana: 2 pizzas y 2 tartas', { max_opciones: 1, partes: [{ nombre: 'Pizzas', unidades: 2 }], opciones: opciones('Muzzarella') });
const HUMITA = producto(10, 'Humita con queso y chimi');
const PRODUCTOS = [HUMITA, PIZZAS, SORRENTINOS, TORTA, EMPANADAS, BURRITOS, DE_ESPINACA, MIGA8, MIGA24, COMBO];
const CLIENTES = [{ id: 1, nombre: 'Mora Paz' }, { id: 2, nombre: 'Tomi Ruiz' }, { id: 3, nombre: 'Tomi Díaz' }, { id: 4, nombre: 'Nati' }];

const leer = (texto) => leerMensaje(texto, { productos: PRODUCTOS, clientes: CLIENTES, hoy: HOY });
const pedido = (texto) => leer(texto).pedido.map(({ producto: p, cantidad, sabores }) => [p.id, cantidad, sabores]);

test('arma el pedido del mensaje de ejemplo entero', () => {
  const r = leer('Hola! Soy Mora. Quiero dos sorrentinos y una torta de chocolate para el sábado. Gracias!!');
  assert.deepEqual(r.pedido.map((x) => [x.producto.id, x.cantidad, x.sabores]), [[2, 2, {}], [3, 1, { 1: 1 }]]);
  assert.deepEqual([r.cliente.nombre, r.fecha, r.revisar], ['Mora Paz', '2027-01-16', []]);
});

test('lo que se vende de a varios se divide; si no da justo, lo dice', () => {
  assert.deepEqual(pedido('4 pizzas de muzzarella'), [[1, 2, {}]]);
  assert.deepEqual(pedido('12 empanadas'), [[4, 1, {}]]);
  assert.deepEqual(pedido('tres docenas de empanadas'), [[4, 3, {}]]);
  const r = leer('3 pizzas de muzzarella');
  assert.deepEqual(r.pedido, []);
  assert.match(r.revisar.join(), /3 pizzas de muzzarella/);
});

test('reparte los sabores de una promo; si no cierran, lo deja para elegir', () => {
  assert.deepEqual(pedido('4 burritos: 2 de carne con verduras y 2 de bondiola'), [[5, 1, { 2: 2, 3: 2 }]]);
  assert.deepEqual(pedido('4 burritos de bondiola'), [[5, 1, { 3: 4 }]]);
  assert.deepEqual(pedido('8 burritos espinaca ricota y queso'), [[6, 2, {}]]);
  for (const texto of ['4 burritos', '4 burritos: 1 de bondiola', '4 burritos de carne']) {
    const r = leer(texto);
    assert.deepEqual(r.pedido, [], texto);
    assert.match(r.revisar.join(), /sabores de "4 burritos a elección"/, texto);
  }
});

test('distingue el tamaño escrito con x', () => {
  assert.deepEqual(pedido('una bandeja de clásicos x 8 de jamón y queso'), [[7, 1, { 1: 8 }]]);
  assert.deepEqual(pedido('2 clasicos x24 de salame y queso'), [[8, 2, { 2: 48 }]]);
});

test('dos productos seguidos, el segundo sin cantidad: no se pierde ninguno', () => {
  const r = leer('una humita y clásicos x 8 de jamón y queso, docena de empanadas');
  assert.deepEqual(r.pedido.map((x) => [x.producto.id, x.cantidad]), [[10, 1], [7, 1], [4, 1]]);
  assert.match(r.revisar.join(), /cuántos son de "Clásicos x 8"/);
  assert.deepEqual(pedido('2 sorrentinos\nhumita\ntres tortas de vainilla'), [[2, 2, {}], [10, 1, {}], [3, 3, { 2: 3 }]]);
});

test('no adivina: si hay varios parecidos, un combo, o algo que no se vende, lo dice', () => {
  const r = leer('Quiero clásicos, 3 budines y una salva la semana');
  assert.deepEqual(r.pedido, []);
  const falta = r.revisar.join(' | ');
  assert.match(falta, /clasicos|clásicos/);
  assert.match(falta, /3 budines/);
  assert.match(falta, /Salva la semana/);
});

test('sin cantidad pone uno y pide revisarla', () => {
  const r = leer('Hola, me guardás sorrentinos para mañana?');
  assert.deepEqual(r.pedido.map((x) => [x.producto.id, x.cantidad]), [[2, 1]]);
  assert.match(r.revisar.join(), /cuántos/);
});

test('lee el día, y no confunde fechas, horas, teléfonos ni precios con cantidades', () => {
  const casos = {
    'para hoy': HOY,
    'para mañana a la mañana': '2027-01-14',
    'pasado mañana': '2027-01-15',
    'el miércoles': '2027-01-20',
    'hoy miércoles': HOY,
    'para el 20/1': '2027-01-20',
    'el 3 de febrero': '2027-02-03',
    'mañana por la mañana': '2027-01-14',
  };
  for (const [texto, fecha] of Object.entries(casos)) assert.equal(leer(`dos sorrentinos ${texto}`).fecha, fecha, texto);
  assert.equal(leer('dos sorrentinos por la mañana').fecha, null);
  assert.equal(leer('dos sorrentinos el 1/1').fecha, null, 'ya pasó');
  const r = leer('Dos sorrentinos a las 18 hs el 20/1, mi número es 11 5555-0001, son $13.000');
  assert.deepEqual(r.pedido.map((x) => x.cantidad), [2]);
  assert.deepEqual(r.revisar, ['el horario', 'para quién es']);
});

test('encuentra a quién escribe solo si no hay dudas; si no está, propone el nombre', () => {
  assert.equal(leer('Hola Nati! soy Mora').cliente.id, 1);
  assert.equal(leer('Hola Nati! dos sorrentinos').cliente, null, 'le hablan al negocio');
  assert.equal(leer('soy Tomi').cliente, null);
  assert.equal(leer('soy Tomi Díaz').cliente.id, 3);
  assert.deepEqual([leer('Hola, soy Juana, quiero dos sorrentinos').cliente, leer('Hola, soy Juana, quiero dos sorrentinos').nombre], [null, 'Juana']);
});

test('entiende si es con envío o lo pasa a buscar', () => {
  assert.equal(leer('dos sorrentinos, me los mandás?').entrega, 'envio');
  assert.equal(leer('dos sorrentinos con envío').entrega, 'envio');
  assert.equal(leer('dos sorrentinos, paso a buscarlos').entrega, 'retiro');
  assert.equal(leer('dos sorrentinos').entrega, null);
});
