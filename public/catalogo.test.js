import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderCatalogo, renderError } from './catalogo.js';

const sample = {
  negocio: { nombre: 'Nam Nam', logo_url: null, horario_atencion: '9 a 20hs' },
  categorias: [{ id: 1, nombre: 'Promos', productos: [
    { id: 1, nombre: 'Docena de empanadas', precio: 8200, precio_con_descuento: 8200, disponible: false, opciones: [] },
    { id: 2, nombre: '2 pizzas muzzarella', precio: 15000, precio_con_descuento: 12000, disponible: true, opciones: [] },
  ] }, { id: 2, nombre: 'Pastas', productos: [
    { id: 3, nombre: 'Sorrentinos', precio: 6500, precio_con_descuento: 6500, disponible: true, opciones: [], foto_url: 'https://example.com/foto.jpg' },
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

test('a product with foto_url renders an actual image instead of the placeholder', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  renderCatalogo(sample, root);
  root.querySelectorAll('.tabs__tab')[1].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  const cards = root.querySelectorAll('[data-product]');
  const sorrentinos = [...cards].find((c) => c.textContent.includes('Sorrentinos'));
  const img = sorrentinos.querySelector('img');
  assert.ok(img);
  assert.equal(img.src, 'https://example.com/foto.jpg');
  assert.equal(img.alt, 'Sorrentinos');
});

test('a product with no foto_url keeps the text placeholder', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const pizzas = [...cards].find((c) => c.textContent.includes('2 pizzas muzzarella'));
  assert.equal(pizzas.querySelector('img'), null);
});

test('renderError shows a visible Spanish message and clears prior content', () => {
  const dom = new JSDOM('<div id="root"><p>viejo</p></div>');
  const root = dom.window.document.getElementById('root');
  renderError(root, 'No se pudo cargar el catálogo. Probá de nuevo más tarde.');
  assert.equal(root.textContent.includes('viejo'), false);
  assert.ok(root.textContent.includes('No se pudo cargar el catálogo'));
});

test('clicking a category tab shows only that category\'s products', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  renderCatalogo(sample, root);
  const tabs = root.querySelectorAll('.tabs__tab');
  assert.equal(tabs.length, 2);
  tabs[1].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  const names = [...root.querySelectorAll('[data-product]')].map((c) =>
    c.querySelector('.card__nombre').textContent
  );
  assert.deepEqual(names, ['Sorrentinos']);
  assert.ok(tabs[1].classList.contains('tabs__tab--active'));
  assert.ok(!tabs[0].classList.contains('tabs__tab--active'));
});
