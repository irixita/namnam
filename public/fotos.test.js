import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderFotos } from './fotos.js';

const { window } = new JSDOM('');
const armar = (fotos) => {
  const nodo = renderFotos(window.document, { nombre: 'Burritos', fotos });
  const tira = nodo.querySelector('.fotos__tira');
  if (tira) Object.defineProperty(tira, 'clientWidth', { value: 100 });
  const mover = (x) => {
    tira.scrollLeft = x;
    tira.dispatchEvent(new window.Event('scroll'));
  };
  const actual = () => [...nodo.querySelectorAll('.fotos__puntos span')].map((p) => (p.className ? 1 : 0)).join('');
  return { nodo, tira, mover, actual, imgs: () => [...nodo.querySelectorAll('img')] };
};

test('con una sola foto no hay puntos ni flechas', () => {
  const { nodo, imgs } = armar(['/a']);
  assert.deepEqual(imgs().map((i) => i.alt), ['Burritos']);
  assert.equal(nodo.querySelectorAll('.fotos__puntos, button').length, 0);
});

test('con varias se pasan, y los puntos marcan cuál se ve', () => {
  const { nodo, tira, mover, actual, imgs } = armar(['/a', '/b', '/c']);
  assert.deepEqual(imgs().map((i) => i.alt), ['Burritos, foto 1 de 3', 'Burritos, foto 2 de 3', 'Burritos, foto 3 de 3']);
  assert.equal(actual(), '100');
  mover(96);
  assert.equal(actual(), '010');
  const [anterior, siguiente] = nodo.querySelectorAll('button');
  siguiente.click();
  assert.equal(tira.scrollLeft, 200);
  mover(200);
  siguiente.click();
  assert.equal(tira.scrollLeft, 0, 'después de la última vuelve a la primera');
  mover(0);
  anterior.click();
  assert.equal(tira.scrollLeft, 200);
});

test('la foto que no carga se saltea; si no queda ninguna, va el recuadro con el nombre', () => {
  const { nodo, actual, imgs } = armar(['/a', '/b', '/c']);
  const falla = () => imgs()[0].dispatchEvent(new window.Event('error'));
  falla();
  assert.equal(actual(), '10');
  falla();
  assert.equal(nodo.querySelectorAll('.fotos__puntos, button').length, 0);
  falla();
  assert.equal(imgs().length, 0);
  assert.match(nodo.textContent, /Foto: Burritos/);
  assert.match(armar([]).nodo.textContent, /Foto: Burritos/);
});
