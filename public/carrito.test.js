import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderCarrito } from './carrito.js';
import { formatFecha, hoyEnNegocio, sumarDias } from './pedido-reglas.js';

const HOY = hoyEnNegocio(new Date());
const BLOQUEADA = sumarDias(HOY, 5);
const FECHA = sumarDias(HOY, 10);
const diaDeSemana = (fecha) => new Date(`${fecha}T00:00:00Z`).getUTCDay();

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
  dias_bloqueados: [BLOQUEADA],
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
  if (fecha !== null) setValue(doc, '[name="fecha"]', fecha ?? FECHA);
  if (fecha === undefined) setValue(doc, '[name="hora"]', '10:00');
}

test('the cart bar total matches calcularTotal', () => {
  const dom = new JSDOM('<div id="root"></div>');
  renderCarrito(dom.window.document.getElementById('root'), { items, config, onCheckout: () => {} });
  const total = dom.window.document.querySelector('[data-total]').textContent;
  assert.ok(total.includes('13.000'));
});

test('el día se elige de una lista con nombre, que no incluye los bloqueados ni los que no se atiende', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const cerrado = diaDeSemana(sumarDias(HOY, 2));
  const conf = { ...config, horarios_atencion: everyDayAllHours.filter((h) => h.dia_semana !== cerrado) };
  renderCarrito(doc.getElementById('root'), { items, config: conf, onCheckout: () => {} });
  click(doc, '[data-abrir-checkout]');
  const opciones = [...doc.querySelectorAll('[name="fecha"] option')];
  assert.equal(opciones[0].textContent, 'Elegí un día');
  const fechas = opciones.slice(1).map((o) => o.value);
  assert.ok(fechas.includes(FECHA));
  assert.ok(!fechas.includes(BLOQUEADA));
  assert.ok(fechas.every((f) => diaDeSemana(f) !== cerrado && f >= HOY));
  const manana = opciones.find((o) => o.value === sumarDias(HOY, 1)).textContent;
  assert.match(manana, /^Mañana, [a-zé]+á?[a-z]* \d{1,2} de [a-z]+$/);
  assert.match(opciones.at(-1).textContent, /^[A-Z][a-zéá]+ \d{1,2} de [a-z]+$/);
  assert.equal(doc.querySelector('[data-submit]').disabled, true);
});

test('viene puesto el primer día disponible, y no pisa el que se elige', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const abrir = (extra) => {
    const root = doc.getElementById('root');
    delete root.__carritoEstado;
    renderCarrito(root, { items, config: { ...config, ...extra }, onCheckout: () => {} });
    click(doc, '[data-abrir-checkout]');
    return doc.querySelector('[name="fecha"]');
  };
  const primero = abrir({});
  assert.equal(primero.value, primero.options[1].value);
  assert.equal(doc.querySelector('[name="hora"]').disabled, false, 'ya se puede elegir el horario');

  // Hoy no se entrega: viene puesto mañana.
  assert.equal(abrir({ dias_bloqueados: [HOY] }).value, sumarDias(HOY, 1));

  setValue(doc, '[name="fecha"]', FECHA);
  setValue(doc, '[name="tipo_entrega"]', 'envio');
  assert.equal(doc.querySelector('[name="fecha"]').value, FECHA);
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

// Un celular: la tienda se vuelve a abrir en el mismo navegador.
async function enCelular(probar) {
  const { window } = new JSDOM('<div id="root"></div>', { url: 'https://tienda.test/' });
  const doc = window.document;
  const pedidos = [];
  const consultas = [];
  const anterior = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    consultas.push(String(url));
    pedidos.push(JSON.parse(options.body));
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  };
  const abrir = (extra = {}) => {
    const root = doc.getElementById('root');
    delete root.__carritoEstado;
    renderCarrito(root, { items, config: { ...config, ...extra }, onCheckout: () => {} });
    click(doc, '[data-abrir-checkout]');
  };
  const enviar = async () => {
    setValue(doc, '[name="fecha"]', FECHA);
    setValue(doc, '[name="hora"]', '10:00');
    click(doc, '[data-submit]');
    await flush();
    await flush();
  };
  const datos = () => ['nombre', 'telefono', 'direccion'].map((n) => doc.querySelector(`[name="${n}"]`)?.value);
  try {
    await probar({ window, doc, abrir, enviar, datos, pedidos, consultas, poner: (n, v) => setValue(doc, `[name="${n}"]`, v) });
  } finally {
    globalThis.fetch = anterior;
  }
}

test('después de un pedido, el celular recuerda nombre, teléfono y dirección para el siguiente', () =>
  enCelular(async ({ doc, abrir, enviar, datos, pedidos, poner }) => {
    abrir();
    assert.deepEqual(datos(), ['', '', '']);
    assert.equal(doc.querySelector('[data-recordado]'), null);
    poner('nombre', 'Mora');
    poner('telefono', '1122334455');
    poner('tipo_entrega', 'envio');
    poner('direccion', 'Calle Falsa 123');
    await enviar();
    assert.match(doc.querySelector('[data-confirmacion]').textContent, /La próxima vez, tus datos ya van a estar cargados en este dispositivo/);

    abrir();
    assert.deepEqual(datos(), ['Mora', '1122334455', 'Calle Falsa 123']);
    assert.ok(doc.querySelector('[data-recordado]'));
    // Un retiro no hace olvidar la dirección, y lo corregido reemplaza a lo anterior.
    poner('nombre', 'Mora Paz');
    await enviar();
    assert.equal(pedidos[1].cliente_nombre, 'Mora Paz');
    abrir();
    assert.deepEqual(datos(), ['Mora Paz', '1122334455', 'Calle Falsa 123']);
  }));

test('"No soy yo" borra los datos del celular y deja los campos vacíos', () =>
  enCelular(async ({ window, doc, abrir, enviar, datos, poner }) => {
    abrir();
    poner('nombre', 'Mora');
    poner('telefono', '1122334455');
    await enviar();
    abrir();
    click(doc, '[data-no-soy-yo]');
    assert.deepEqual(datos(), ['', '', '']);
    assert.equal(doc.querySelector('[data-recordado]'), null);
    assert.equal(doc.querySelector('[data-submit]').disabled, true);
    assert.equal(window.localStorage.length, 0);
    abrir();
    assert.deepEqual(datos(), ['', '', '']);
  }));

test('escribir un teléfono no consulta ni muestra datos de nadie', () =>
  enCelular(async ({ doc, abrir, datos, consultas, poner }) => {
    abrir();
    poner('telefono', '1122334455');
    await flush();
    assert.deepEqual(consultas, []);
    assert.deepEqual(datos(), ['', '1122334455', '']);
    assert.equal(doc.querySelector('[data-direccion-guardada]'), null);
  }));

test('el pedido de un mayorista no usa ni cambia los datos recordados en el celular', () =>
  enCelular(async ({ doc, abrir, enviar, datos, poner }) => {
    abrir();
    poner('nombre', 'Mora');
    poner('telefono', '1122334455');
    poner('direccion', 'Calle Falsa 123');
    await enviar();
    abrir({ mayorista: { nombre: 'Almacén Zoe', minimo: null, direcciones: [] } });
    assert.equal(doc.querySelector('[data-recordado]'), null);
    assert.equal(datos()[2], '');
    poner('tipo_entrega', 'envio');
    poner('direccion', 'Depósito 10');
    await enviar();
    assert.doesNotMatch(doc.querySelector('[data-confirmacion]').textContent, /La próxima vez/);
    abrir();
    assert.deepEqual(datos(), ['Mora', '1122334455', 'Calle Falsa 123']);
  }));

test('si el navegador no deja guardar, o lo guardado está roto, se pide igual', () =>
  enCelular(async ({ window, doc, abrir, enviar, datos, poner }) => {
    for (const roto of ['{', 'null', '[]', '{"nombre":5}']) {
      window.localStorage.setItem('namnam-datos-1', roto);
      abrir();
      assert.deepEqual(datos(), ['', '', '']);
    }
    Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('bloqueado'); } });
    abrir();
    poner('nombre', 'Mora');
    poner('telefono', '1122334455');
    await enviar();
    assert.doesNotMatch(doc.querySelector('[data-confirmacion]').textContent, /La próxima vez/);
  }));

test('avisa si el teléfono parece incompleto, sin impedir el pedido', () =>
  enCelular(async ({ doc, abrir, enviar, poner }) => {
    const aviso = () => doc.querySelector('[data-telefono-aviso]').textContent;
    abrir();
    poner('telefono', '381332211');
    assert.match(aviso(), /Revisá el teléfono/);
    poner('telefono', '+54 9 381 555-1234');
    assert.equal(aviso(), '');
    poner('telefono', '381332211');
    poner('nombre', 'Mora');
    await enviar();
    assert.ok(doc.querySelector('[data-confirmacion]'));
  }));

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
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  };

  try {
    const envioConfig = {
      ...config,
      envio_costo: 0,
      mayorista: { nombre: 'Almacén Zoe', minimo: null, direcciones: [{ id: 1, etiqueta: 'Casa', direccion: 'Secreta 1' }] },
    };
    renderCarrito(doc.getElementById('root'), { items, config: envioConfig, onCheckout: () => {} });
    doc.querySelector('[data-abrir-checkout]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    doc.querySelector('[data-direccion-guardada]').dispatchEvent(new doc.defaultView.Event('click', { bubbles: true }));
    setValue(doc, '[name="tipo_entrega"]', 'envio');
    setValue(doc, '[name="direccion"]', 'Nueva 999');
    setValue(doc, '[name="fecha"]', FECHA);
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
  globalThis.fetch = async () => ({ ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 39200, entrega_desde: '10:00', entrega_hasta: '12:00' }) });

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

test('a complete form can still be submitted, and keeps its saved addresses, after the cart changes', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  const conf = {
    ...config,
    mayorista: { nombre: 'Almacén Zoe', minimo: null, direcciones: [{ id: 1, etiqueta: 'Casa', direccion: 'Calle Falsa 123' }] },
  };
  renderCarrito(root, { items, config: conf, onCheckout: () => {} });
  click(doc, '[data-abrir-checkout]');
  setValue(doc, '[name="fecha"]', FECHA);
  setValue(doc, '[name="hora"]', '10:00');
  renderCarrito(root, { items: [...items, { ...items[0], productoId: 11 }], config: conf, onCheckout: () => {} });
  assert.equal(doc.querySelector('[data-submit]').disabled, false);
  assert.equal(doc.querySelectorAll('[data-direccion-guardada]').length, 1);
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
  globalThis.fetch = async () => ({ ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) });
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
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: '10:00', entrega_hasta: '12:00' }) };
  };
  try {
    renderCarrito(doc.getElementById('root'), { items, config, onCheckout: () => {} });
    abrirYCompletarFormulario(doc, { fecha: FECHA });
    await flush();
    assert.equal(doc.querySelector('[data-submit]').disabled, true, 'no slot chosen yet');
    assert.ok([...doc.querySelectorAll('[name="hora"] option')].some((o) => o.textContent === '10:00 a 12:00 hs'));

    setValue(doc, '[name="hora"]', '10:00');
    assert.equal(doc.querySelector('[data-submit]').disabled, false);
    click(doc, '[data-submit]');
    await flush();
    await flush();

    assert.equal(sentBody.hora_entrega, '10:00');
    const esperado = `${formatFecha(FECHA)}, de 10:00 a 12:00 hs`;
    assert.ok(doc.querySelector('[data-confirmacion]').textContent.includes(esperado));
    assert.ok(new URL(doc.querySelector('[data-whatsapp-link]').href).searchParams.get('text').includes(esperado));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('changing the date to one without the chosen slot clears it, and a re-render keeps a valid one', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const root = doc.getElementById('root');
  const conf = { ...config, horarios_atencion: [
    { dia_semana: diaDeSemana(FECHA), hora_desde: '09:00', hora_hasta: '13:00' },
    { dia_semana: diaDeSemana(sumarDias(FECHA, 1)), hora_desde: '16:00', hora_hasta: '20:00' },
  ] };
  renderCarrito(root, { items, config: conf, onCheckout: () => {} });
  click(doc, '[data-abrir-checkout]');
  setValue(doc, '[name="fecha"]', FECHA);
  setValue(doc, '[name="hora"]', '11:00');
  renderCarrito(root, { items: [...items, items[0]], config: conf, onCheckout: () => {} });
  assert.equal(doc.querySelector('[name="hora"]').value, '11:00');
  setValue(doc, '[name="fecha"]', sumarDias(FECHA, 1));
  assert.equal(doc.querySelector('[name="hora"]').value, '');
});

test('con envío solo por día, al pasar de retiro a envío desaparece el horario y se puede enviar sin elegirlo', async () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const previousFetch = globalThis.fetch;
  let sentBody;
  globalThis.fetch = async (url, options) => {
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 201, json: async () => ({ pedido_id: 5, total: 13000, entrega_desde: null, entrega_hasta: null }) };
  };
  const visible = (sel) => {
    for (let el = doc.querySelector(sel); el; el = el.parentElement) if (el.style.display === 'none') return false;
    return true;
  };
  try {
    renderCarrito(doc.getElementById('root'), { items, config: { ...config, tiempo_envio: 'dia' }, onCheckout: () => {} });
    abrirYCompletarFormulario(doc, { fecha: FECHA });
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
    assert.ok(texto.includes(formatFecha(FECHA)));
    assert.ok(!texto.includes(' hs'));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('si no hay ningún día para pedir, lo dice y no deja enviar', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const conf = { ...config, tiempo_retiro: 'dia', anticipacion_minutos: 60 * 24 * 3650 };
  renderCarrito(doc.getElementById('root'), { items, config: conf, onCheckout: () => {} });
  click(doc, '[data-abrir-checkout]');
  assert.match(doc.querySelector('[data-fecha-error]').textContent, /No hay días disponibles/);
  assert.equal(doc.querySelector('[name="fecha"]').disabled, true);
  assert.equal(doc.querySelector('[data-submit]').disabled, true);
});

// La página puede quedar abierta mientras el dueño cambia los ajustes.
async function pedirConAjustesNuevos({ alAbrir = {}, fecha = FECHA, nuevos, respuestas }) {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const enviados = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).includes('/api/catalogo')) return { ok: true, status: 200, json: async () => ({ negocio: { ...config, ...nuevos } }) };
    enviados.push(JSON.parse(options.body));
    const [status, cuerpo] = respuestas.shift();
    return { ok: status < 400, status, json: async () => cuerpo };
  };
  try {
    renderCarrito(doc.getElementById('root'), { items, config: { ...config, ...alAbrir }, onCheckout: () => {} });
    abrirYCompletarFormulario(doc, { fecha });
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
    assert.ok(texto().includes(formatFecha(FECHA)));
    assert.match(texto(), /, de 10:00 a 12:00 hs\. Retiro en el local\. A nombre de Mora\. Total: \$\s?13\.000/);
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

test('si bloquean el día elegido con la página abierta, avisa y pide otro', async () => {
  const { doc } = await pedirConAjustesNuevos({
    nuevos: { dias_bloqueados: [FECHA] },
    respuestas: [[400, { error: 'Esa fecha no está disponible.', codigo: 'entrega' }]],
  });
  assert.equal(doc.querySelector('[name="fecha"]').value, '');
  assert.match(doc.querySelector('[data-fecha-error]').textContent, /ya no está disponible/);
  assert.equal(doc.querySelector('[data-submit]').disabled, true);
});

test('si se rechaza el día que venía puesto, no lo cambia solo por otro', async () => {
  const { doc } = await pedirConAjustesNuevos({
    alAbrir: { tiempo_retiro: 'dia' },
    fecha: null,
    nuevos: { tiempo_retiro: 'dia', dias_bloqueados: [HOY, sumarDias(HOY, 1)] },
    respuestas: [[400, { error: 'Esa fecha no está disponible.', codigo: 'entrega' }]],
  });
  assert.equal(doc.querySelector('[name="fecha"]').value, '');
  assert.equal(doc.querySelector('[data-submit]').disabled, true);
});

test('la cantidad se cambia en el carrito sin perder el foco ni lo cargado, y el total acompaña', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document;
  const cambios = [];
  const quitados = [];
  renderCarrito(doc.getElementById('root'), {
    items: [
      items[0],
      { productoId: 9, nombre: 'Torta', cantidad: 1, precioUnitario: 1000, opciones: [10], opcionesTexto: '1 Chocolate' },
      { productoId: 5, nombre: 'Ñoquis', cantidad: 2, precioUnitario: 500, opciones: { 1: 1, 2: 1 }, opcionesTexto: '1 Papa, 1 Batata' },
    ],
    config,
    onCheckout: () => {},
    onCantidad: (indice, n) => cambios.push([indice, n]),
    onRemoveItem: (indice) => quitados.push(indice),
  });
  const [pasta, torta, noquis] = doc.querySelectorAll('[data-item]');
  assert.match(torta.textContent, /Torta \(Chocolate\)/);
  assert.equal(noquis.querySelector('input'), null);
  assert.match(noquis.textContent, /2x Ñoquis \(1 Papa, 1 Batata\)/);

  click(doc, '[data-abrir-checkout]');
  setValue(doc, '[name="nombre"]', 'Mora');
  const input = pasta.querySelector('input');
  input.focus();
  input.value = '10';
  input.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  assert.deepEqual(cambios, [[0, 10]]);
  assert.equal(doc.activeElement, input);
  assert.equal(doc.querySelector('[data-total]').textContent, '$67.000');
  assert.match(doc.querySelector('[data-desglose]').textContent, /Total: \$67\.000/);
  assert.equal(doc.querySelector('[data-count]').textContent, '13 productos');
  assert.equal(doc.querySelector('[name="nombre"]').value, 'Mora');

  torta.querySelector('[data-menos]').click();
  assert.deepEqual(quitados, [1]);
});
