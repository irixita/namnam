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
    { id: 3, nombre: 'Sorrentinos', precio: 6500, precio_con_descuento: 6500, disponible: true, opciones: [], fotos: ['https://example.com/foto.jpg'] },
  ] }],
};

test('an unavailable product no se puede agregar', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const empanadas = [...cards].find((c) => c.textContent.includes('Docena de empanadas'));
  assert.equal(empanadas.querySelector('[data-mas]'), null);
});

test('a discounted product shows both the original and discounted price', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const pizzas = [...cards].find((c) => c.textContent.includes('2 pizzas muzzarella'));
  assert.ok(pizzas.textContent.includes('15.000'));
  assert.ok(pizzas.textContent.includes('12.000'));
});

test('a product with a photo renders an actual image instead of the placeholder', () => {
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

test('si la foto no carga, queda el recuadro con el nombre', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  renderCatalogo(sample, root);
  const card = root.querySelector('[data-product] img').closest('[data-product]');
  card.querySelector('img').dispatchEvent(new dom.window.Event('error'));
  assert.equal(card.querySelector('img'), null);
  assert.match(card.querySelector('[data-picture-slot]').textContent, /Foto: Sorrentinos/);
});

test('a product with no photos keeps the text placeholder', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCatalogo(sample, dom.window.document.getElementById('root'));
  const cards = dom.window.document.querySelectorAll('[data-product]');
  const pizzas = [...cards].find((c) => c.textContent.includes('2 pizzas muzzarella'));
  assert.equal(pizzas.querySelector('img'), null);
});

test('tocar + en a product with no opciones calls onAgregar directly, with cantidad 1', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  let recibido;
  renderCatalogo(sample, root, { onAgregar: (item) => { recibido = item; } });

  const cards = root.querySelectorAll('[data-product]');
  const sorrentinos = [...cards].find((c) => c.textContent.includes('Sorrentinos'));
  sorrentinos.querySelector('[data-mas]').dispatchEvent(new dom.window.Event('click', { bubbles: true }));

  assert.ok(recibido);
  assert.equal(recibido.productoId, 3);
  assert.equal(recibido.cantidad, 1);
  assert.equal(sorrentinos.querySelector('[data-hoja]'), null);
});

test('tocar + en a product with opciones opens the opciones sheet instead of adding to the cart directly', () => {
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
  card.querySelector('[data-mas]').dispatchEvent(new dom.window.Event('click', { bubbles: true }));

  assert.equal(recibido, undefined);
  assert.ok(card.querySelector('[data-hoja] [data-opcion-id="10"]'));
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

  click('[data-mas]');
  click('[data-mas]');
  assert.equal(root.querySelectorAll('[data-hoja]').length, 1);
  click('[data-hoja-cerrar]');
  assert.equal(root.querySelectorAll('[data-hoja]').length, 0);
  assert.equal(agregados, 0);
});

test('cada sabor elegido va en su propio renglón, con su cantidad', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  const click = (sel) => root.querySelector(sel).dispatchEvent(new dom.window.Event('click', { bubbles: true }));
  const recibidos = [];
  renderCatalogo(sampleTorta, root, { onAgregar: (item) => recibidos.push(item) });

  click('[data-mas]');
  const input = root.querySelector('[data-opcion-id="10"] input');
  input.value = '3';
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  click('[data-opcion-id="11"] [data-mas]');
  click('[data-confirm]');
  assert.deepEqual(recibidos.map((i) => [i.cantidad, i.opciones, i.opcionesTexto]), [
    [3, [10, 10, 10], '3 Chocolate'],
    [1, [11], '1 Vainilla'],
  ]);
  assert.equal(root.querySelector('[data-hoja]'), null);
});

test('la tarjeta tiene − número + desde el principio, y acompaña al carrito', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const root = doc.getElementById('root');
  let items = [];
  let refrescar;
  const poner = (nuevos) => {
    items = nuevos;
    refrescar();
  };
  refrescar = renderCatalogo(sample, root, {
    renglonesDe: (id) => items.filter((i) => i.productoId === id),
    onAgregar: (item) => poner([...items, item]),
    onCantidad: (id, n) => poner(n ? items.map((i) => ({ ...i, cantidad: n })) : []),
  });
  const tarjeta = () => [...root.querySelectorAll('[data-product]')].find((c) => c.textContent.includes('Sorrentinos'));
  const valor = () => tarjeta().querySelector('input').value;

  assert.equal(valor(), '0');
  assert.doesNotMatch(root.textContent, /Agregar/);
  assert.ok(tarjeta().querySelector('.contador--cero'));
  tarjeta().querySelector('[data-menos]').click();
  assert.deepEqual(items, []);
  tarjeta().querySelector('[data-mas]').click();
  tarjeta().querySelector('[data-mas]').click();
  assert.deepEqual([items[0].cantidad, valor()], [2, '2']);
  assert.equal(tarjeta().querySelector('.contador--cero'), null);
  root.querySelectorAll('.tabs__tab')[2].click();
  assert.equal(valor(), '2', 'al cambiar de categoría sigue');
  tarjeta().querySelector('[data-menos]').click();
  tarjeta().querySelector('[data-menos]').click();
  assert.deepEqual([items, valor()], [[], '0']);
  const input = tarjeta().querySelector('input');
  input.value = '12';
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(items[0].cantidad, 12, 'escribir la cantidad también agrega');
});

test('con sabores, el − saca uno; si hay varios elegidos, pregunta cuál', () => {
  const root = new JSDOM('<div id="root"></div>').window.document.getElementById('root');
  const chocolate = { productoId: 9, cantidad: 3, opciones: [10, 10, 10], opcionesTexto: '3 Chocolate' };
  const vainilla = { productoId: 9, cantidad: 1, opciones: [11], opcionesTexto: '1 Vainilla' };
  let renglones = [];
  const sacados = [];
  const refrescar = renderCatalogo(sampleTorta, root, { renglonesDe: () => renglones, onSacar: (item) => sacados.push(item) });
  const poner = (nuevos) => {
    renglones = nuevos;
    refrescar();
  };
  const menos = () => root.querySelector('[data-menos]').click();
  const hoja = () => root.querySelector('[data-hoja]');

  menos();
  assert.deepEqual([sacados.length, hoja()], [0, null]);
  poner([chocolate]);
  assert.equal(root.querySelector('.contador__valor').textContent, '3');
  menos();
  assert.deepEqual([sacados, hoja()], [[chocolate], null]);
  poner([chocolate, vainilla]);
  assert.equal(root.querySelector('.contador__valor').textContent, '4');
  menos();
  assert.match(hoja().textContent, /¿Cuál querés sacar\?.*3 Chocolate.*1 Vainilla/);
  hoja().querySelectorAll('[data-sacar]')[1].click();
  assert.deepEqual([sacados[1], hoja()], [vainilla, null]);
  // Una torta de dos sabores no se puede achicar: sale entera, avisando.
  poner([{ productoId: 9, cantidad: 2, opciones: { 10: 1, 11: 1 }, opcionesTexto: '1 Chocolate + 1 Vainilla' }]);
  menos();
  assert.equal(hoja().querySelector('[data-sacar]').textContent, 'Quitar');
});

test('el tachito está bloqueado hasta que hay 2, y saca todo ese producto de una vez', () => {
  const root = new JSDOM('<div id="root"></div>').window.document.getElementById('root');
  const chocolate = (cantidad) => ({ productoId: 9, cantidad, opciones: Array(cantidad).fill(10), opcionesTexto: `${cantidad} Chocolate` });
  let renglones = [];
  const quitados = [];
  const refrescar = renderCatalogo(sampleTorta, root, {
    renglonesDe: () => renglones,
    onQuitar: (id) => {
      quitados.push(id);
      renglones = [];
      refrescar();
    },
  });
  const tacho = () => root.querySelector('[data-tacho]');
  const poner = (nuevos) => {
    renglones = nuevos;
    refrescar();
  };
  assert.equal(tacho().disabled, true);
  poner([chocolate(1)]);
  assert.equal(tacho().disabled, true);
  poner([chocolate(1), { productoId: 9, cantidad: 1, opciones: [11], opcionesTexto: '1 Vainilla' }]);
  assert.equal(tacho().disabled, false);
  assert.match(tacho().getAttribute('aria-label'), /^Quitar todo: /);
  root.ownerDocument.body.append(root);
  tacho().click();
  assert.deepEqual([quitados, tacho().disabled], [[9], true]);
  assert.ok(root.ownerDocument.activeElement.hasAttribute('data-mas'), 'el foco no se pierde');
});

test('una promo con sabores mezclados va en un solo renglón', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const root = dom.window.document.getElementById('root');
  const promo = {
    id: 8, nombre: 'Promo 4 burritos', precio: 22000, precio_con_descuento: 22000, disponible: true, unidades: 4,
    max_opciones: 2, reparto_opciones: 'conjunto', opciones: [{ id: 1, nombre: 'Carne' }, { id: 2, nombre: 'Bondiola' }],
  };
  const agregados = [];
  renderCatalogo({ negocio: {}, categorias: [{ id: 1, nombre: 'Burritos', productos: [promo] }] }, root, { onAgregar: (i) => agregados.push(i) });
  root.querySelector('[data-mas]').click();
  root.querySelector('[data-opcion-id="1"] [data-mas]').click();
  root.querySelector('[data-opcion-id="2"] [data-completar]').click();
  root.querySelector('[data-confirm]').click();
  assert.equal(agregados.length, 1);
  assert.deepEqual([agregados[0].cantidad, agregados[0].opciones, agregados[0].unidades, agregados[0].opcionesTexto], [1, { 1: 1, 2: 3 }, 4, '1 Carne + 3 Bondiola']);
});
