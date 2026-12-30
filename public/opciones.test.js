import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { describirOpciones, renderOpciones } from './opciones.js';

const tortaConjunto = {
  id: 1,
  nombre: 'Torta',
  maxOpciones: 2,
  repartoOpciones: 'conjunto',
  opciones: [
    { id: 10, nombre: 'Chocolate' },
    { id: 11, nombre: 'Vainilla' },
  ],
};

function clickAll(doc, selector, times) {
  for (let i = 0; i < times; i++) {
    doc.querySelector(selector).dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
  }
}

test('conjunto: confirm is disabled until the counters sum to cantidad', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  renderOpciones(doc.getElementById('root'), { producto: tortaConjunto, cantidad: 4, onConfirm: () => {} });

  const confirm = doc.querySelector('[data-confirm]');
  assert.equal(confirm.disabled, true);

  clickAll(doc, '[data-opcion-plus][data-opcion-id="10"]', 3);
  assert.equal(confirm.disabled, true);

  clickAll(doc, '[data-opcion-plus][data-opcion-id="11"]', 1);
  assert.equal(confirm.disabled, false);
});

test('conjunto: confirm stays disabled if distinct options used exceeds maxOpciones', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const producto = { ...tortaConjunto, maxOpciones: 1 };
  renderOpciones(doc.getElementById('root'), { producto, cantidad: 2, onConfirm: () => {} });

  clickAll(doc, '[data-opcion-plus][data-opcion-id="10"]', 1);
  clickAll(doc, '[data-opcion-plus][data-opcion-id="11"]', 1);

  const confirm = doc.querySelector('[data-confirm]');
  assert.equal(confirm.disabled, true);
});

test('independiente: renders one counter group per unit and requires all filled', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const producto = { ...tortaConjunto, repartoOpciones: 'independiente' };
  renderOpciones(doc.getElementById('root'), { producto, cantidad: 2, onConfirm: () => {} });

  const grupos = doc.querySelectorAll('[data-unidad]');
  assert.equal(grupos.length, 2);

  const confirm = doc.querySelector('[data-confirm]');
  assert.equal(confirm.disabled, true);

  clickAll(doc, '[data-unidad="0"] [data-opcion-plus][data-opcion-id="10"]', 1);
  assert.equal(confirm.disabled, true);

  clickAll(doc, '[data-unidad="1"] [data-opcion-plus][data-opcion-id="11"]', 1);
  assert.equal(confirm.disabled, false);
});

test('onConfirm receives the exact seleccion shape estadoReparto expects', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  let recibido;
  renderOpciones(doc.getElementById('root'), {
    producto: tortaConjunto,
    cantidad: 4,
    onConfirm: (seleccion) => {
      recibido = seleccion;
    },
  });

  clickAll(doc, '[data-opcion-plus][data-opcion-id="10"]', 3);
  clickAll(doc, '[data-opcion-plus][data-opcion-id="11"]', 1);
  doc.querySelector('[data-confirm]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));

  assert.deepEqual(recibido, { 10: 3, 11: 1 });

  recibido = undefined;
  const doc2 = new JSDOM('<div id="root"></div>').window.document;
  const producto = { ...tortaConjunto, repartoOpciones: 'independiente' };
  renderOpciones(doc2.getElementById('root'), {
    producto,
    cantidad: 2,
    onConfirm: (seleccion) => {
      recibido = seleccion;
    },
  });
  clickAll(doc2, '[data-unidad="0"] [data-opcion-plus][data-opcion-id="10"]', 1);
  clickAll(doc2, '[data-unidad="1"] [data-opcion-plus][data-opcion-id="11"]', 1);
  doc2.querySelector('[data-confirm]').dispatchEvent(new doc2.defaultView.Event('click', { bubbles: true }));

  assert.deepEqual(recibido, [10, 11]);
});

test('describirOpciones names the selection for both ways of sharing opciones', () => {
  assert.equal(describirOpciones(tortaConjunto.opciones, { 10: 3, 11: 1 }), '3 Chocolate, 1 Vainilla');
  assert.equal(describirOpciones(tortaConjunto.opciones, [11, 10, 11]), '1 Chocolate, 2 Vainilla');
  assert.equal(describirOpciones([], {}), '');
});

test('choosing too many distinct opciones explains why it cannot be confirmed', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  renderOpciones(doc.getElementById('root'), { producto: { ...tortaConjunto, maxOpciones: 1 }, cantidad: 2, onConfirm: () => {} });
  clickAll(doc, '[data-opcion-plus][data-opcion-id="10"]', 1);
  clickAll(doc, '[data-opcion-plus][data-opcion-id="11"]', 1);
  assert.match(doc.querySelector('[data-resumen]').textContent, /hasta 1 opción/);
});
