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
  root.querySelectorAll('.tabs__tab')[2].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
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

test('clicking Agregar on a product with no opciones calls onAgregar directly, with cantidad 1', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  let recibido;
  renderCatalogo(sample, root, { onAgregar: (item) => { recibido = item; } });

  const cards = root.querySelectorAll('[data-product]');
  const sorrentinos = [...cards].find((c) => c.textContent.includes('Sorrentinos'));
  sorrentinos.querySelector('[data-add]').dispatchEvent(new dom.window.Event('click', { bubbles: true }));

  assert.ok(recibido);
  assert.equal(recibido.productoId, 3);
  assert.equal(recibido.cantidad, 1);
  assert.equal(sorrentinos.querySelector('[data-stepper]'), null);
});

test('clicking Agregar on a product with opciones opens a quantity stepper instead of adding to the cart directly', () => {
  const sampleConOpciones = {
    negocio: { nombre: 'Nam Nam', logo_url: null, horario_atencion: '9 a 20hs' },
    categorias: [{ id: 1, nombre: 'Pastas', productos: [
      {
        id: 9,
        nombre: 'Torta (hasta 2 sabores)',
        precio: 9800,
        precio_con_descuento: 9800,
        disponible: true,
        max_opciones: 2,
        reparto_opciones: 'independiente',
        opciones: [{ id: 10, nombre: 'Chocolate' }, { id: 11, nombre: 'Vainilla' }],
      },
    ] }],
  };
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  let recibido;
  renderCatalogo(sampleConOpciones, root, { onAgregar: (item) => { recibido = item; } });

  const card = root.querySelector('[data-product]');
  card.querySelector('[data-add]').dispatchEvent(new dom.window.Event('click', { bubbles: true }));

  assert.equal(recibido, undefined);
  assert.ok(card.querySelector('[data-stepper]'));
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
  assert.equal(tabs.length, 3);
  tabs[2].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  const names = [...root.querySelectorAll('[data-product]')].map((c) =>
    c.querySelector('.card__nombre').textContent
  );
  assert.deepEqual(names, ['Sorrentinos']);
  assert.ok(tabs[2].classList.contains('tabs__tab--active'));
  assert.ok(!tabs[0].classList.contains('tabs__tab--active'));
});

test('a "Todos" tab is shown first, active by default, grouping every category under its own subtitle', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  renderCatalogo(sample, root);
  const tabs = root.querySelectorAll('.tabs__tab');
  assert.equal(tabs[0].textContent, 'Todos');
  assert.ok(tabs[0].classList.contains('tabs__tab--active'));
  const titles = [...root.querySelectorAll('.categoria-section__titulo')].map((h) => h.textContent);
  assert.deepEqual(titles, ['Promos', 'Pastas']);
  const names = [...root.querySelectorAll('[data-product]')].map((c) =>
    c.querySelector('.card__nombre').textContent
  );
  assert.deepEqual(names, ['Docena de empanadas', '2 pizzas muzzarella', 'Sorrentinos']);
});

test('a single category tab shows no subtitles, just that category\'s products', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  renderCatalogo(sample, root);
  const tabs = root.querySelectorAll('.tabs__tab');
  tabs[2].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  assert.equal(root.querySelectorAll('.categoria-section__titulo').length, 0);
});

test('clicking "Todos" after a category tab shows every product again, grouped by subtitle', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  renderCatalogo(sample, root);
  const tabs = root.querySelectorAll('.tabs__tab');
  tabs[2].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  tabs[0].dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  const titles = [...root.querySelectorAll('.categoria-section__titulo')].map((h) => h.textContent);
  assert.deepEqual(titles, ['Promos', 'Pastas']);
  const names = [...root.querySelectorAll('[data-product]')].map((c) =>
    c.querySelector('.card__nombre').textContent
  );
  assert.deepEqual(names, ['Docena de empanadas', '2 pizzas muzzarella', 'Sorrentinos']);
  assert.ok(tabs[0].classList.contains('tabs__tab--active'));
  assert.ok(!tabs[2].classList.contains('tabs__tab--active'));
});

const sampleTorta = {
  negocio: { nombre: 'Nam Nam', logo_url: null, horario_atencion: '9 a 20hs' },
  categorias: [{ id: 1, nombre: 'Tortas', productos: [{
    id: 9, nombre: 'Torta', precio: 9800, precio_con_descuento: 9800, disponible: true,
    max_opciones: 2, reparto_opciones: 'independiente',
    opciones: [{ id: 10, nombre: 'Chocolate' }, { id: 11, nombre: 'Vainilla' }],
  }] }],
};

test('the opciones sheet can be closed without adding anything, and never opens twice', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  const click = (sel) => root.querySelector(sel).dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  let agregados = 0;
  renderCatalogo(sampleTorta, root, { onAgregar: () => { agregados++; } });

  click('[data-add]');
  click('[data-add]');
  assert.equal(root.querySelectorAll('[data-hoja]').length, 1);
  click('[data-hoja-cerrar]');
  assert.equal(root.querySelectorAll('[data-hoja]').length, 0);
  assert.equal(agregados, 0);
});

test('an item added with opciones carries their names for the cart and the WhatsApp message', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  const click = (sel) => root.querySelector(sel).dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  let recibido;
  renderCatalogo(sampleTorta, root, { onAgregar: (item) => { recibido = item; } });

  click('[data-add]');
  click('[data-elegir-opciones]');
  click('[data-opcion-plus][data-opcion-id="11"]');
  click('[data-confirm]');
  assert.deepEqual(recibido.opciones, [11]);
  assert.equal(recibido.opcionesTexto, '1 Vainilla');
  assert.equal(root.querySelector('[data-hoja]'), null);
});
