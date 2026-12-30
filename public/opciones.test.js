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

function armar(producto) {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const recibidos = [];
  renderOpciones(doc.getElementById('root'), { producto, onConfirm: (seleccion) => recibidos.push(seleccion) });
  return {
    doc,
    recibidos,
    confirmar: doc.querySelector('[data-confirm]'),
    resumen: () => doc.querySelector('[data-resumen]').textContent,
    poner: (id, n) => {
      const input = doc.querySelector(`[data-opcion-id="${id}"] input`);
      input.value = String(n);
      input.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
      input.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
    },
  };
}

test('se pone cuántas de cada sabor; el botón dice el total y confirma solo lo elegido', () => {
  const o = armar(tortaConjunto);
  assert.equal(o.confirmar.disabled, true);
  o.poner(10, 3);
  o.poner(11, 1);
  assert.equal(o.confirmar.disabled, false);
  assert.equal(o.confirmar.textContent, 'Agregar 4 al pedido');
  o.poner(11, 0);
  o.confirmar.click();
  assert.deepEqual(o.recibidos, [{ 10: 3 }]);
});

test('conjunto: no deja combinar más sabores que el máximo y lo explica', () => {
  const o = armar({ ...tortaConjunto, maxOpciones: 1 });
  assert.match(o.resumen(), /hasta 1 opción/);
  o.poner(10, 1);
  o.poner(11, 1);
  assert.equal(o.confirmar.disabled, true);
  assert.match(o.resumen(), /hasta 1 opción/);
  o.confirmar.click();
  assert.deepEqual(o.recibidos, []);
});

test('independiente: cada unidad es de un sabor, así que se pueden llevar todos', () => {
  const o = armar({ ...tortaConjunto, maxOpciones: 1, repartoOpciones: 'independiente' });
  assert.doesNotMatch(o.resumen(), /hasta/);
  o.poner(10, 1);
  o.poner(11, 2);
  assert.equal(o.confirmar.disabled, false);
});

test('describirOpciones names the selection for both ways of sharing opciones', () => {
  assert.equal(describirOpciones(tortaConjunto.opciones, { 10: 3, 11: 1 }), '3 Chocolate + 1 Vainilla');
  assert.equal(describirOpciones(tortaConjunto.opciones, [11, 10, 11]), '1 Chocolate + 2 Vainilla');
  assert.equal(describirOpciones([], {}), '');
});

test('una promo: hay que repartir justo las que trae, y "Completar" pone las que faltan', () => {
  const o = armar({ ...tortaConjunto, unidades: 8 });
  const completar = (id) => o.doc.querySelector(`[data-opcion-id="${id}"] [data-completar]`);
  assert.match(o.resumen(), /Repartí las 8/);
  o.poner(10, 3);
  assert.equal(o.confirmar.disabled, true);
  assert.match(o.resumen(), /Faltan 5/);
  o.poner(11, 6);
  assert.equal(o.confirmar.disabled, true);
  assert.match(o.resumen(), /Sobra 1\b/);
  assert.equal(completar(10).disabled, true);
  o.poner(11, 0);
  completar(11).click();
  assert.equal(o.doc.querySelector('[data-opcion-id="11"] input').value, '5');
  assert.equal(o.confirmar.disabled, false);
  assert.equal(o.confirmar.textContent, 'Agregar al pedido');
  o.confirmar.click();
  assert.deepEqual(o.recibidos, [{ 10: 3, 11: 5 }]);
});

test('una promo con tope de sabores distintos', () => {
  const o = armar({ ...tortaConjunto, maxOpciones: 1, unidades: 4 });
  assert.match(o.resumen(), /hasta 1 opción/);
  o.poner(10, 2);
  o.poner(11, 2);
  assert.equal(o.confirmar.disabled, true);
  assert.match(o.resumen(), /hasta 1 opción/);
});

const combo = {
  maxOpciones: 5,
  repartoOpciones: 'conjunto',
  unidades: 6,
  partes: [{ nombre: 'Sorrentinos (docenas)', unidades: 2 }, { nombre: 'Tartas', unidades: 3 }, { nombre: 'Salsa', unidades: 1 }],
  opciones: [
    { id: 1, nombre: 'Jamón y queso', parte: 'Sorrentinos (docenas)' },
    { id: 2, nombre: 'Ricota', parte: 'Sorrentinos (docenas)' },
    { id: 3, nombre: 'Jamón y queso', parte: 'Tartas' },
    { id: 4, nombre: 'Choclo', parte: 'Tartas' },
    { id: 5, nombre: 'Fileto', parte: 'Salsa' },
  ],
};

test('un combo se completa por partes; lo que no tiene elección ya viene puesto', () => {
  const o = armar(combo);
  const estado = (i) => o.doc.querySelectorAll('[data-parte] [data-estado]')[i].textContent;
  const completar = (id) => o.doc.querySelector(`[data-opcion-id="${id}"] [data-completar]`);
  assert.deepEqual([0, 1, 2].map(estado), ['0 de 2', '0 de 3', '1 de 1']);
  assert.equal(o.doc.querySelector('[data-opcion-id="5"] input'), null);
  assert.equal(completar(1).getAttribute('aria-label'), 'Completar Sorrentinos (docenas) con Jamón y queso');
  assert.equal(o.doc.querySelector('[data-opcion-id="3"] input').getAttribute('aria-label').includes('Tartas'), true);
  completar(1).click();
  assert.equal(o.doc.querySelector('[data-opcion-id="1"] input').value, '2', 'completa solo su parte');
  assert.match(o.resumen(), /Falta completar: Tartas\./);
  o.poner(4, 4);
  assert.match(o.resumen(), /Tartas/);
  assert.equal(o.confirmar.disabled, true, 'sobra una tarta aunque lo demás esté bien');
  o.poner(4, 1);
  completar(3).click();
  assert.equal(o.confirmar.disabled, false);
  o.confirmar.click();
  assert.deepEqual(o.recibidos, [{ 1: 2, 3: 2, 4: 1, 5: 1 }]);
  assert.equal(
    describirOpciones(combo.opciones, o.recibidos[0]),
    'Sorrentinos (docenas): 2 Jamón y queso · Tartas: 2 Jamón y queso + 1 Choclo · Salsa: 1 Fileto'
  );
});
