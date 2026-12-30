import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { iniciarPanel } from '../public/admin/panel.js';

const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

function memoria() {
  const datos = new Map();
  return { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v) };
}

async function abrir(storage, { conSesion = true } = {}) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'http://localhost/admin/' });
  const doc = window.document;
  const ajustes = {
    tiempo_retiro: 'franja', tiempo_envio: 'franja', franja_minutos: 120, anticipacion_minutos: 0,
    horario_corte: null, horarios_atencion: [], dias_bloqueados: [],
  };
  await iniciarPanel(doc.getElementById('root'), {
    fetch: async (ruta) => ({
      ok: conSesion,
      status: conSesion ? 200 : 401,
      json: async () => (ruta === '/api/admin-ajustes' ? ajustes : { negocio: { nombre: 'N' }, pedidos: [] }),
    }),
    ahora: () => new Date('2027-01-13T13:00:00Z'),
    storage,
  });
  await flush();
  const guia = () => doc.querySelector('[data-guia]');
  const tocar = async (texto) => {
    const boton = [...doc.querySelectorAll('button')].find((b) => b.textContent === texto);
    assert.ok(boton, `no está el botón "${texto}"`);
    boton.click();
    await flush();
  };
  return { window, doc, guia, tocar };
}

test('la guía aparece la primera vez, se puede saltear y no vuelve a aparecer', async () => {
  const storage = memoria();
  const primera = await abrir(storage);
  assert.ok(primera.guia());
  await primera.tocar('Saltear');
  assert.equal(primera.guia(), null);
  assert.equal((await abrir(storage)).guia(), null);
});

test('la guía tiene tres pasos: ver, marcar listo y activar avisos', async () => {
  const storage = memoria();
  const { guia, tocar } = await abrir(storage);
  assert.match(guia().textContent, /1 de 3.*preparar/s);
  await tocar('Siguiente');
  assert.match(guia().textContent, /2 de 3.*listo/s);
  await tocar('Siguiente');
  assert.match(guia().textContent, /3 de 3.*avisos/s);
  await tocar('Empezar');
  assert.equal(guia(), null);
  assert.equal((await abrir(storage)).guia(), null);
});

test('se cierra con Escape y se reabre desde Ajustes', async () => {
  const { window, doc, guia, tocar } = await abrir(memoria());
  guia().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(guia(), null);
  doc.querySelector('[data-vista="ajustes"]').click();
  await flush();
  await tocar('Ver la guía de nuevo');
  assert.match(guia().textContent, /1 de 3/);
});

test('no aparece sobre el ingreso', async () => {
  assert.equal((await abrir(memoria(), { conSesion: false })).guia(), null);
});

test('si localStorage no está disponible, el panel funciona igual', async () => {
  const roto = {
    getItem: () => {
      throw new Error('bloqueado');
    },
    setItem: () => {
      throw new Error('bloqueado');
    },
  };
  for (const storage of [roto, null]) {
    const { doc, guia, tocar } = await abrir(storage);
    assert.equal(guia(), null);
    assert.match(doc.body.textContent, /Todavía no hay pedidos/);
    doc.querySelector('[data-vista="ajustes"]').click();
    await flush();
    await tocar('Ver la guía de nuevo');
    await tocar('Saltear');
    assert.equal(guia(), null);
  }
});
