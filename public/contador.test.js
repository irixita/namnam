import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { crearContador } from './contador.js';

function armar(cantidad) {
  const doc = new JSDOM('').window.document;
  const avisos = [];
  const { nodo, poner } = crearContador(doc, { cantidad, nombre: 'Pan', alCambiar: (n) => avisos.push(n) });
  doc.body.append(nodo);
  const input = nodo.querySelector('input');
  const evento = (tipo) => input.dispatchEvent(new doc.defaultView.Event(tipo, { bubbles: true }));
  return {
    avisos, input, poner,
    tocar: (sel) => nodo.querySelector(sel).click(),
    teclear: (v) => { input.value = v; evento('input'); },
    dejar: () => evento('change'),
  };
}

test('suma y resta de a uno, sin bajar de cero', () => {
  const c = armar(1);
  c.tocar('[data-mas]');
  c.tocar('[data-menos]');
  c.tocar('[data-menos]');
  c.tocar('[data-menos]');
  assert.deepEqual(c.avisos, [2, 1, 0]);
  assert.equal(c.input.value, '0');
});

test('la cantidad escrita vale mientras se escribe; vacía espera, y al dejarla vacía es cero', () => {
  const c = armar(3);
  c.teclear('');
  assert.deepEqual(c.avisos, []);
  c.teclear('1');
  c.teclear('12');
  c.dejar();
  assert.deepEqual(c.avisos, [1, 12]);
  c.tocar('[data-mas]');
  assert.equal(c.input.value, '13');
  c.teclear('');
  c.dejar();
  assert.equal(c.avisos.at(-1), 0);
});

test('solo acepta números enteros razonables', () => {
  const c = armar(1);
  c.teclear('-2,5x');
  assert.equal(c.input.value, '25');
  c.teclear('123456');
  assert.deepEqual([c.input.value, c.avisos.at(-1)], ['1234', 1234]);
  c.poner(9999);
  c.tocar('[data-mas]');
  assert.equal(c.input.value, '9999');
});
