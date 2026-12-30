import test from 'node:test';
import assert from 'node:assert/strict';
import { precioDe } from '../netlify/lib/precios.js';
import { telefonoCanonico, telefonoValido } from '../public/pedido-reglas.js';

test('precioDe: común, con promo, mayorista, y el menor de los dos sin sumarlos', () => {
  const p = (precio, descuento_pct = null) => ({ precio: String(precio), descuento_pct });
  assert.deepEqual(precioDe(p(1000)), { precio: 1000, precio_con_descuento: 1000 });
  assert.equal(precioDe(p(1000, 20)).precio_con_descuento, 800);
  assert.equal(precioDe(p(1000), 15).precio_con_descuento, 850);
  assert.equal(precioDe(p(1000, 20), 15).precio_con_descuento, 800);
  assert.equal(precioDe(p(1000, 10), 15).precio_con_descuento, 850);
  assert.equal(precioDe(p(999), '12.5').precio_con_descuento, 874);
});

test('telefonoCanonico: el mismo número escrito de cualquier forma', () => {
  for (const t of ['1122334455', '011 15 2233-4455', '+54 9 11 2233-4455', '541122334455', '15 2233-4455', '9 11 2233 4455', '+54 9 11 15 2233 4455']) {
    assert.equal(telefonoCanonico(t), '1122334455', t);
  }
});

test('telefonoCanonico: también fuera de Buenos Aires; telefonoValido exige código de área', () => {
  for (const t of ['3815551234', '0381 15 555-1234', '+54 9 381 555 1234', '9 381 5551234']) assert.equal(telefonoCanonico(t), '3815551234', t);
  for (const t of ['15 2233-4455', '3815551234', '2204 15 551234']) assert.equal(telefonoValido(t), true, t);
  for (const t of ['', null, '123', '5551234', '9999999999', '112233445566']) assert.equal(telefonoValido(t), false, String(t));
});
