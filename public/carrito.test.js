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
  franja_minutos: 120,
  tiempo_retiro: 'franja',
  tiempo_envio: 'franja',
  anticipacion_minutos: 0,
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
  if (!fecha) setValue(doc, '[name="hora"]', '10:00');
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
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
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

test('the confirmation screen survives the host clearing the cart afterward, until the customer dismisses it', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) });

  // Mimics how index.html actually wires onCheckout: clear the cart and re-render.
  let cartItems = items;
  const root = doc.getElementById('root');
  function render() {
    renderCarrito(root, {
      items: cartItems,
      config,
      onCheckout: () => {
        cartItems = [];
        render();
      },
    });
  }

  try {
    render();
    abrirYCompletarFormulario(doc);
    await flush();
    doc.querySelector('[data-submit]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    await flush();
    await flush();

    assert.ok(doc.querySelector('[data-confirmacion]'), 'confirmation must still be visible right after success');

    doc.querySelector('[data-seguir]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    assert.equal(doc.querySelector('[data-confirmacion]'), null);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('editing the address text after picking a saved one clears the stale address id', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  let sentBody;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/api/cliente')) {
      return { ok: true, status: 200, json: async () => ({ nombre: 'Mora', direcciones: [{ id: 1, etiqueta: 'Casa', direccion: 'Secreta 1' }] }) };
    }
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  };

  try {
    const envioConfig = { ...config, envio_costo: 0 };
    renderCarrito(doc.getElementById('root'), { items, config: envioConfig, onCheckout: () => {} });
    doc.querySelector('[data-abrir-checkout]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    setValue(doc, '[name="nombre"]', 'Mora');
    setValue(doc, '[name="telefono"]', '1122334455');
    await flush();
    doc.querySelector('[data-direccion-guardada]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    setValue(doc, '[name="tipo_entrega"]', 'envio');
    setValue(doc, '[name="direccion"]', 'Nueva 999');
    setValue(doc, '[name="fecha"]', '2027-03-10');
    setValue(doc, '[name="hora"]', '10:00');

    doc.querySelector('[data-submit]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    await flush();
    await flush();

    assert.equal(sentBody.direccion.id, undefined);
    assert.equal(sentBody.direccion.direccion, 'Nueva 999');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('clicking submit twice in a row sends only one request', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  let llamadas = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/cliente')) return { ok: false, status: 404, json: async () => ({}) };
    llamadas++;
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  };

  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc);
    await flush();
    const submit = doc.querySelector('[data-submit]');
    submit.dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    submit.dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    await flush();
    await flush();

    assert.equal(llamadas, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('a remove button per cart line calls onRemoveItem with that item\'s index', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const dosItems = [
    { productoId: 10, nombre: 'Sorrentinos', cantidad: 1, precioUnitario: 6500, opciones: {} },
    { productoId: 11, nombre: 'Pizza', cantidad: 1, precioUnitario: 7000, opciones: {} },
  ];
  let quitado;
  renderCarrito(doc.getElementById('root'), { items: dosItems, config, onCheckout: () => {}, onRemoveItem: (i) => { quitado = i; } });

  const botones = doc.querySelectorAll('[data-remove]');
  assert.equal(botones.length, 2);
  botones[1].dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
  assert.equal(quitado, 1);
});

test('typed form fields survive a re-render triggered by the cart changing while checkout is open', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const root = doc.getElementById('root');

  renderCarrito(root, { items, config, onCheckout: () => {} });
  doc.querySelector('[data-abrir-checkout]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
  setValue(doc, '[name="nombre"]', 'Mora');

  const masItems = [...items, { productoId: 99, nombre: 'Extra', cantidad: 1, precioUnitario: 1000, opciones: {} }];
  renderCarrito(root, { items: masItems, config, onCheckout: () => {} });

  assert.ok(doc.querySelector('.carrito-form'), 'the checkout form should still be open');
  assert.equal(doc.querySelector('[name="nombre"]').value, 'Mora');
});

test('the checkout form shows a live breakdown of subtotal, discount and shipping', () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const descuentoConfig = { ...config, descuento_pago_pct: 10 };
  renderCarrito(doc.getElementById('root'), { items, config: descuentoConfig, onCheckout: () => {} });
  doc.querySelector('[data-abrir-checkout]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));

  const desglose = doc.querySelector('[data-desglose]').textContent;
  assert.ok(desglose.includes('Subtotal'));
  assert.ok(desglose.includes('Descuento'));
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

function click(doc, selector) {
  doc.querySelector(selector).dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
}

test('the WhatsApp message names the chosen opciones instead of showing internal ids, and the number is digits only', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const doc = dom.window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) =>
    String(url).includes('/api/cliente')
      ? { ok: false, status: 404, json: async () => ({}) }
      : { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 39200, entrega_desde: '10:00', entrega_hasta: '12:00' }) };

  try {
    renderCarrito(doc.getElementById('root'), {
      items: [{ productoId: 9, nombre: 'Torta', cantidad: 4, precioUnitario: 9800, opciones: { 10: 3, 11: 1 }, opcionesTexto: '3 Chocolate, 1 Vainilla' }],
      config: { ...config, telefono: '+54 9 11 0000-0000' },
      onCheckout: () => {},
    });
    abrirYCompletarFormulario(doc);
    await flush();
    click(doc, '[data-submit]');
    await flush();
    await flush();

    const link = new URL(doc.querySelector('[data-whatsapp-link]').href);
    assert.equal(link.pathname, '/5491100000000');
    assert.ok(link.searchParams.get('text').includes('4x Torta (3 Chocolate, 1 Vainilla)'), link.searchParams.get('text'));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('each cart line shows the chosen opciones', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  renderCarrito(doc.getElementById('root'), {
    items: [{ productoId: 9, nombre: 'Torta', cantidad: 1, precioUnitario: 9800, opciones: [10], opcionesTexto: '1 Chocolate' }],
    config,
    onCheckout: () => {},
  });
  assert.ok(doc.querySelector('[data-item]').textContent.includes('1 Chocolate'));
});

test('a complete form can still be submitted, and keeps its saved addresses, after the cart changes', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ nombre: 'Mora', direcciones: [{ id: 1, etiqueta: 'Casa', direccion: 'Calle Falsa 123' }] }),
  });

  try {
    renderCarrito(root, { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc);
    await flush();
    renderCarrito(root, { items: [...items, { ...items[0], productoId: 11 }], config, onCheckout: () => {} });

    assert.equal(doc.querySelector('[data-submit]').disabled, false);
    assert.equal(doc.querySelectorAll('[data-direccion-guardada]').length, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('changing the phone drops the addresses that belonged to the previous phone', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) =>
    String(url).includes('1122334455')
      ? { ok: true, status: 200, json: async () => ({ nombre: 'Mora', direcciones: [{ id: 1, etiqueta: 'Casa', direccion: 'Calle Falsa 123' }] }) }
      : { ok: false, status: 404, json: async () => ({}) };

  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc);
    await flush();
    assert.equal(doc.querySelectorAll('[data-direccion-guardada]').length, 1);
    setValue(doc, '[name="telefono"]', '1199998888');
    await flush();
    assert.equal(doc.querySelectorAll('[data-direccion-guardada]').length, 0);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('the bar button closes the open form so the customer can keep browsing, without losing what they typed', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
  click(doc, '[data-abrir-checkout]');
  setValue(doc, '[name="nombre"]', 'Mora');
  click(doc, '[data-abrir-checkout]');
  assert.equal(doc.querySelector('.carrito-form'), null);
  click(doc, '[data-abrir-checkout]');
  assert.equal(doc.querySelector('[name="nombre"]').value, 'Mora');
});

test('the confirmation takes focus so it is announced and not missed', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url) =>
    String(url).includes('/api/cliente')
      ? { ok: false, status: 404, json: async () => ({}) }
      : { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc);
    await flush();
    click(doc, '[data-submit]');
    await flush();
    await flush();
    assert.ok(doc.activeElement === doc.querySelector('[data-confirmacion]'));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('the customer must pick one of the day\'s time slots, and it is sent with the order and shown back', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const previousFetch = globalThis.fetch;
  let sentBody;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/api/cliente')) return { ok: false, status: 404, json: async () => ({}) };
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  };
  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc, { fecha: '2027-03-10' });
    await flush();
    assert.equal(doc.querySelector('[data-submit]').disabled, true, 'no slot chosen yet');
    assert.ok([...doc.querySelectorAll('[name="hora"] option')].some((o) => o.textContent === '10:00 a 12:00 hs'));

    setValue(doc, '[name="hora"]', '10:00');
    assert.equal(doc.querySelector('[data-submit]').disabled, false);
    click(doc, '[data-submit]');
    await flush();
    await flush();

    assert.equal(sentBody.hora_entrega, '10:00');
    const esperado = '10/03/2027, de 10:00 a 12:00 hs';
    assert.ok(doc.querySelector('[data-confirmacion]').textContent.includes(esperado));
    assert.ok(new URL(doc.querySelector('[data-whatsapp-link]').href).searchParams.get('text').includes(esperado));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('changing the date to one without the chosen slot clears it, and a re-render keeps a valid one', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  // 2027-03-10 es miércoles (3) y 2027-03-11 jueves (4)
  const conf = { ...config, horarios_atencion: [
    { dia_semana: 3, hora_desde: '09:00', hora_hasta: '13:00' },
    { dia_semana: 4, hora_desde: '16:00', hora_hasta: '20:00' },
  ] };
  renderCarrito(root, { items, config: conf, onCheckout: () => {} });
  click(doc, '[data-abrir-checkout]');
  setValue(doc, '[name="fecha"]', '2027-03-10');
  setValue(doc, '[name="hora"]', '11:00');
  renderCarrito(root, { items: [...items, items[0]], config: conf, onCheckout: () => {} });
  assert.equal(doc.querySelector('[name="hora"]').value, '11:00');
  setValue(doc, '[name="fecha"]', '2027-03-11');
  assert.equal(doc.querySelector('[name="hora"]').value, '');
});

test('con envío solo por día, al pasar de retiro a envío desaparece el horario y se puede enviar sin elegirlo', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const previousFetch = globalThis.fetch;
  let sentBody;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/api/cliente')) return { ok: false, status: 404, json: async () => ({}) };
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: null, entrega_hasta: null }) };
  };
  const visible = (sel) => {
    for (let el = doc.querySelector(sel); el; el = el.parentElement) if (el.style.display === 'none') return false;
    return true;
  };
  try {
    renderCarrito(doc.getElementById('root'), { items, config: { ...config, tiempo_envio: 'dia' }, onCheckout: () => {} });
    abrirYCompletarFormulario(doc, { fecha: '2027-03-10' });
    await flush();
    assert.equal(visible('[name="hora"]'), true);
    setValue(doc, '[name="hora"]', '10:00');
    setValue(doc, '[name="tipo_entrega"]', 'envio');
    setValue(doc, '[name="direccion"]', 'Calle Falsa 123');
    assert.equal(visible('[name="hora"]'), false);
    assert.equal(doc.querySelector('[data-submit]').disabled, false);
    click(doc, '[data-submit]');
    await flush();
    await flush();
    assert.equal(sentBody.hora_entrega, null);
    const texto = doc.querySelector('[data-confirmacion]').textContent;
    assert.ok(texto.includes('10/03/2027'));
    assert.ok(!texto.includes(' hs'));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('un día que no llega a la anticipación mínima se avisa y no deja enviar', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const conf = { ...config, tiempo_retiro: 'dia', anticipacion_minutos: 60 * 24 * 3650 };
  renderCarrito(doc.getElementById('root'), { items, config: conf, onCheckout: () => {} });
  abrirYCompletarFormulario(doc, { fecha: '2027-03-10' });
  assert.match(doc.querySelector('[data-fecha-error]').textContent, /Ya no llegamos/);
  assert.equal(doc.querySelector('[data-submit]').disabled, true);
});

// La página puede quedar abierta mientras el dueño cambia los ajustes.
async function pedirConAjustesNuevos({ alAbrir = {}, nuevos, respuestas }) {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const enviados = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/api/cliente')) return { ok: false, status: 404, json: async () => ({}) };
    if (String(url).includes('/api/catalogo')) return { ok: true, status: 200, json: async () => ({ negocio: { ...config, ...nuevos } }) };
    enviados.push(JSON.parse(options.body));
    const [status, cuerpo] = respuestas.shift();
    return { ok: status < 400, status, json: async () => cuerpo };
  };
  try {
    renderCarrito(doc.getElementById('root'), { items, config: { ...config, ...alAbrir }, onCheckout: () => {} });
    abrirYCompletarFormulario(doc, { fecha: '2027-03-10' });
    if (alAbrir.tiempo_retiro !== 'dia') setValue(doc, '[name="hora"]', '10:00');
    click(doc, '[data-submit]');
    for (let i = 0; i < 6; i++) await flush();
    return { doc, enviados, seguir: async (fn) => { fn(); for (let i = 0; i < 6; i++) await flush(); } };
  } finally {
    if (!respuestas.length) globalThis.fetch = previousFetch;
    else pedirConAjustesNuevos.restaurar = () => (globalThis.fetch = previousFetch);
  }
}

test('si el dueño pasó de "solo el día" a franjas, el rechazo trae el campo de horario y se puede reintentar sin perder el pedido', async () => {
  const { doc, enviados, seguir } = await pedirConAjustesNuevos({
    alAbrir: { tiempo_retiro: 'dia' },
    nuevos: { tiempo_retiro: 'franja' },
    respuestas: [
      [400, { error: 'Ese horario no está disponible. Elegí otro.', codigo: 'entrega' }],
      [201, { pedido_id: 1, total: 12000, entrega_desde: '10:00', entrega_hasta: '12:00' }],
    ],
  });
  try {
    assert.match(doc.querySelector('[data-checkout-error]').textContent, /Ese horario no está disponible/);
    assert.notEqual(doc.querySelector('[name="hora"]').closest('label').style.display, 'none');
    assert.equal(doc.querySelector('[data-submit]').disabled, true);
    setValue(doc, '[name="hora"]', '10:00');
    assert.equal(doc.querySelector('[data-submit]').disabled, false);
    await seguir(() => click(doc, '[data-submit]'));
    assert.equal(enviados[1].hora_entrega, '10:00');
    assert.match(doc.querySelector('[data-confirmacion]').textContent, /de 10:00 a 12:00 hs/);
  } finally {
    pedirConAjustesNuevos.restaurar();
  }
});

test('la confirmación muestra el horario que guardó el servidor, no el que tenía la página', async () => {
  const masCorta = await pedirConAjustesNuevos({
    respuestas: [[201, { pedido_id: 1, total: 12000, entrega_desde: '10:00', entrega_hasta: '11:00' }]],
  });
  assert.match(masCorta.doc.querySelector('[data-confirmacion]').textContent, /de 10:00 a 11:00 hs/);
  const soloDia = await pedirConAjustesNuevos({
    respuestas: [[201, { pedido_id: 1, total: 12000, entrega_desde: null, entrega_hasta: null }]],
  });
  assert.ok(!soloDia.doc.querySelector('[data-confirmacion]').textContent.includes(' hs'));
});

test('si se llega al límite de pedidos, ofrece mandarlo por WhatsApp con los datos que están en pantalla', async () => {
  const limite = [429, { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' }];
  const { doc, seguir } = await pedirConAjustesNuevos({ respuestas: [limite, limite, [400, { error: 'otro problema' }]] });
  const link = () => doc.querySelector('[data-whatsapp-link]');
  const texto = () => new URL(link().href).searchParams.get('text');
  try {
    assert.match(doc.querySelector('[data-checkout-error]').textContent, /Demasiados intentos/);
    assert.match(link().href, /^https:\/\/wa\.me\/5491100000000\?/);
    assert.match(texto(), /Quiero hacer este pedido: 2x Sorrentinos jamón y queso/);
    assert.match(texto(), /10\/03\/2027, de 10:00 a 12:00 hs\. Retiro en el local\. A nombre de Mora\. Total: \$\s?13\.000/);
    setValue(doc, '[name="nombre"]', 'Juan');
    setValue(doc, '[name="tipo_entrega"]', 'envio');
    setValue(doc, '[name="direccion"]', 'Calle 123');
    assert.match(texto(), /Envío a Calle 123\. A nombre de Juan\. Total: \$\s?13\.500/);
    await seguir(() => click(doc, '[data-submit]'));
    assert.equal(doc.querySelectorAll('[data-whatsapp-link]').length, 1);
    await seguir(() => click(doc, '[data-submit]'));
    assert.equal(link(), null, 'otro error no es motivo para salir de la tienda');
  } finally {
    pedirConAjustesNuevos.restaurar();
  }
});

test('si se llega al límite y el negocio no cargó su teléfono, no hay botón de WhatsApp', async () => {
  const { doc } = await pedirConAjustesNuevos({ alAbrir: { telefono: null }, respuestas: [[429, { error: 'Demasiados intentos.' }]] });
  assert.match(doc.querySelector('[data-checkout-error]').textContent, /Demasiados intentos/);
  assert.equal(doc.querySelector('[data-whatsapp-link]'), null);
});
