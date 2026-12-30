import test from 'node:test';
import assert from 'node:assert/strict';
import { precioDe } from '../netlify/lib/precios.js';
import { telefonoCanonico } from '../public/pedido-reglas.js';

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
  for (const t of ['1122334455', '011 15 2233-4455', '+54 9 11 2233-4455', '541122334455']) {
    assert.equal(telefonoCanonico(t), '1122334455', t);
  }
});
