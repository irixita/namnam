import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { renderAjustes } from '../public/admin/ajustes.js';
import { crearInstalador, renderInstalar } from '../public/instalar.js';

const publico = (ruta) => new URL(`../public${ruta}`, import.meta.url);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';

function ventana({ userAgent = 'Mozilla/5.0 (Linux; Android 15)', comoApp = false } = {}) {
  const { window } = new JSDOM('<div id="aca"></div>');
  Object.defineProperty(window.navigator, 'userAgent', { value: userAgent });
  window.matchMedia = () => ({ matches: comoApp });
  const instalador = crearInstalador(window);
  const caja = window.document.getElementById('aca');
  // Lo que hace Chrome cuando la página se puede instalar.
  const ofrecer = (outcome = 'accepted') => {
    const evento = new window.Event('beforeinstallprompt', { cancelable: true });
    evento.abiertas = 0;
    evento.prompt = async () => void evento.abiertas++;
    evento.userChoice = Promise.resolve({ outcome });
    window.dispatchEvent(evento);
    return evento;
  };
  return { window, instalador, caja, ofrecer };
}
const TEXTOS = { texto: 'Instalar la app', pasos: 'Tocá Compartir.' };
const espera = () => new Promise((r) => setTimeout(r, 5));

test('el botón aparece recién cuando el navegador deja instalar, abre su cartel y se va al instalar', async () => {
  const { window, instalador, caja, ofrecer } = ventana();
  renderInstalar(caja, instalador, TEXTOS);
  assert.equal(caja.textContent, '');
  const evento = ofrecer();
  assert.equal(evento.defaultPrevented, true);
  const boton = caja.querySelector('button');
  assert.equal(boton.textContent, 'Instalar la app');
  boton.click();
  await espera();
  assert.equal(evento.abiertas, 1);
  assert.equal(caja.textContent, '');
  assert.equal(window.document.querySelector('button'), null);
});

test('si cancela, el botón vuelve cuando el navegador lo ofrece otra vez', async () => {
  const { instalador, caja, ofrecer } = ventana();
  renderInstalar(caja, instalador, TEXTOS);
  ofrecer('dismissed');
  caja.querySelector('button').click();
  await espera();
  assert.equal(caja.textContent, '');
  ofrecer();
  assert.ok(caja.querySelector('button'));
});

test('en iPhone el botón muestra los pasos; ya instalada no ofrece nada', () => {
  const iphone = ventana({ userAgent: IPHONE });
  renderInstalar(iphone.caja, iphone.instalador, TEXTOS);
  assert.doesNotMatch(iphone.caja.textContent, /Compartir/);
  iphone.caja.querySelector('button').click();
  assert.match(iphone.caja.textContent, /Tocá Compartir/);

  for (const userAgent of [IPHONE, undefined]) {
    const app = ventana({ userAgent, comoApp: true });
    renderInstalar(app.caja, app.instalador, TEXTOS);
    assert.equal(app.caja.textContent, '');
    assert.equal(app.instalador.comoApp(), true);
  }
});

test('Ajustes ofrece instalar el panel solo cuando se puede', async () => {
  const { instalador, caja, ofrecer } = ventana();
  const ajustes = {
    tiempo_retiro: 'dia', tiempo_envio: 'dia', franja_minutos: 60, anticipacion_minutos: 0,
    minimo_mayorista: null, telefono: null, horario_corte: null, horarios_atencion: [], dias_bloqueados: [],
  };
  await renderAjustes(caja, { api: async () => ajustes, ahora: () => new Date(), mostrarGuia() {}, instalador });
  assert.doesNotMatch(caja.textContent, /Instalar/);
  ofrecer();
  assert.match(caja.querySelector('[data-instalar]').textContent, /Instalar el panel/);
});

test('el panel y la tienda se instalan por separado, y sus íconos existen', () => {
  const leer = (ruta) => JSON.parse(readFileSync(publico(ruta)));
  const panel = leer('/admin/manifest.webmanifest');
  const tienda = leer('/tienda/manifest.webmanifest');
  assert.deepEqual([panel.scope, tienda.scope], ['/admin/', '/tienda/']);
  for (const m of [panel, tienda]) {
    assert.ok(m.start_url.startsWith(m.scope));
    assert.equal(m.display, 'standalone');
    assert.deepEqual(new Set(m.icons.map((i) => i.purpose)), new Set(['any', 'maskable']));
    for (const { src } of m.icons) assert.ok(existsSync(publico(src)), src);
  }
  // La misma página se abre desde / y desde /tienda/: nada puede ser relativo.
  assert.doesNotMatch(readFileSync(publico('/index.html'), 'utf8'), /(from |src=|href=)['"](?!\/|https:)/);
});
