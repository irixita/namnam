import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderCatalogo } from './catalogo.js';

const sample = {
  negocio: { nombre: 'Nam Nam', logo_url: null, horario_atencion: '9 a 20hs' },
  categorias: [{ id: 1, nombre: 'Promos', productos: [
    { id: 1, nombre: 'Docena de empanadas', precio: 8200, precio_con_descuento: 8200, disponible: false, opciones: [] },
    { id: 2, nombre: '2 pizzas muzzarella', precio: 15000, precio_con_descuento: 12000, disponible: true, opciones: [] },
  ] }],
};

test('an unavailable product renders with no Agregar control', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const empanadas = [...cards].find((c) => c.textContent.includes('Docena de empanadas'));
  assert.equal(empanadas.querySelector('[data-add]'), null);
});

test('a discounted product shows both the original and discounted price', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const pizzas = [...cards].find((c) => c.textContent.includes('2 pizzas muzzarella'));
  assert.ok(pizzas.textContent.includes('15.000'));
  assert.ok(pizzas.textContent.includes('12.000'));
});
