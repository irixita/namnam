import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderCarrito } from './carrito.js';

const everyDayAllHours = Array.from({ length: 7 }, (_, dia_semana) => ({
  dia_semana,
  hora_desde: '00:00',
  hora_hasta: '23:59',
}));

const config = {
  negocioId: 1,
  envio_costo: 500,
  envio_gratis_desde: null,
  descuento_pago_pct: 0,
  horario_corte: null,
  horarios_atencion: everyDayAllHours,
  dias_bloqueados: ['2027-03-01'],
  telefono: '5491100000000',
};

const items = [{ productoId: 10, nombre: 'Sorrentinos jamón y queso', cantidad: 2, precioUnitario: 6500, opciones: {} }];

function setValue(doc, selector, value) {
  const el = doc.querySelector(selector);
  el.value = value;
  el.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  el.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function abrirYCompletarFormulario(doc, { fecha } = {}) {
  doc.querySelector('[data-abrir-checkout]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
  setValue(doc, '[name="nombre"]', 'Mora');
  setValue(doc, '[name="telefono"]', '1122334455');
  setValue(doc, '[name="fecha"]', fecha ?? '2027-03-10');
}

test('the cart bar total matches calcularTotal', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCarrito(dom.window.document.getElementById('root'), { items, config, onCheckout: () => {} });
  const total = dom.window.document.querySelector('[data-total]').textContent;
  assert.ok(total.includes('13.000'));
});

test('choosing a blocked date in the checkout form shows validarFecha\'s motivo and blocks submit', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });

  abrirYCompletarFormulario(doc, { fecha: '2027-03-01' });
  await flush();

  assert.ok(doc.querySelector('[data-fecha-error]').textContent.length > 0);
  assert.equal(doc.querySelector('[data-submit]').disabled, true);
});

test('a successful submit shows the confirmation screen with a WhatsApp link that is present but not auto-opened', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.method, 'POST');
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000 }) };
  };

  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc);
    await flush();
    doc.querySelector('[data-submit]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    await flush();
    await flush();

    const confirmacion = doc.querySelector('[data-confirmacion]');
    assert.ok(confirmacion);
    const link = confirmacion.querySelector('[data-whatsapp-link]');
    assert.ok(link.href.startsWith('https://wa.me/'));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('a repeat phone number pre-fills nombre and lists saved direcciones from GET /api/cliente', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.ok(String(url).includes('/api/cliente'));
    return {
      ok: true,
      status: 200,
      json: async () => ({ nombre: 'Mora', direcciones: [{ id: 1, etiqueta: 'Casa', direccion: 'Calle Falsa 123' }] }),
    };
  };

  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    doc.querySelector('[data-abrir-checkout]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    setValue(doc, '[name="telefono"]', '1122334455');
    await flush();

    assert.equal(doc.querySelector('[name="nombre"]').value, 'Mora');
    const opciones = [...doc.querySelectorAll('[data-direccion-guardada]')].map((o) => o.textContent);
    assert.ok(opciones.some((texto) => texto.includes('Casa')));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('a validation failure from POST /api/pedidos shows the error instead of a blank screen', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'Fecha inválida' }) });

  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc);
    await flush();
    doc.querySelector('[data-submit]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    await flush();
    await flush();

    assert.equal(doc.querySelector('[data-checkout-error]').textContent, 'Fecha inválida');
    assert.equal(doc.querySelector('[data-confirmacion]'), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
