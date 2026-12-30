import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { alVolverAtras, prepararAtras } from './atras.js';

const espera = () => new Promise((r) => setTimeout(r, 25));

function celular(estado = null) {
  const { window } = new JSDOM('', { url: 'https://tienda.test/' });
  const abiertas = [];
  const c = { window, abiertas, lugar: () => window.history.state?.atras ?? 0 };
  if (estado) window.history.pushState(estado, '');
  c.abrir = (nombre, { puede = () => true } = {}) => {
    abiertas.push(nombre);
    const sacar = () => abiertas.splice(abiertas.indexOf(nombre), 1);
    const soltar = alVolverAtras(window, () => puede() && void sacar());
    return () => {
      sacar();
      soltar();
    };
  };
  c.atras = async () => {
    window.history.back();
    await espera();
  };
  return c;
}

test('"atrás" cierra de a una, empezando por la última, y recién después sale', async () => {
  const c = celular();
  c.abrir('lista');
  c.abrir('producto');
  assert.equal(c.lugar(), 2);
  await c.atras();
  assert.deepEqual(c.abiertas, ['lista']);
  await c.atras();
  assert.deepEqual(c.abiertas, []);
  assert.equal(c.lugar(), 0);
});

test('lo que se cierra con su botón no deja un "atrás" de más; lo que se abre enseguida ocupa su lugar', async () => {
  const c = celular();
  const cerrar = c.abrir('una');
  cerrar();
  c.abrir('otra');
  await espera();
  assert.equal(c.lugar(), 1);
  await c.atras();
  assert.deepEqual(c.abiertas, []);

  c.abrir('tercera')();
  await espera();
  assert.equal(c.lugar(), 0);

  // Se abre justo mientras el navegador vuelve.
  c.abrir('cuarta')();
  await new Promise((r) => setTimeout(r, 1));
  c.abrir('quinta');
  await espera();
  assert.equal(c.lugar(), 1);
  await c.atras();
  assert.deepEqual(c.abiertas, []);
});

test('si no se quiso cerrar, sigue abierta y el próximo "atrás" vuelve a preguntar', async () => {
  const c = celular();
  let puede = false;
  c.abrir('pedido', { puede: () => puede });
  for (let i = 0; i < 2; i++) {
    await c.atras();
    assert.deepEqual(c.abiertas, ['pedido']);
    assert.equal(c.lugar(), 1);
  }
  puede = true;
  await c.atras();
  assert.deepEqual(c.abiertas, []);
  assert.equal(c.lugar(), 0);
});

test('después de recargar la página no queda un "atrás" que no hace nada', async () => {
  const c = celular({ atras: 1 });
  prepararAtras(c.window);
  await espera();
  assert.equal(c.lugar(), 0);
});
