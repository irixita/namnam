import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { diasDelMes, renderCalendario } from '../public/admin/calendario.js';

// 30/12/2026, 10:00 en Argentina
const ahora = () => new Date('2026-12-30T13:00:00Z');

let id = 0;
const pedido = (datos) => ({
  id: ++id,
  entrega_desde: '11:00',
  entrega_hasta: '13:00',
  tipo_entrega: 'retiro',
  estado: 'pendiente',
  pagado: false,
  total: 1000,
  cliente: { id: 1, nombre: 'Mora', telefono: '1', frecuente: false },
  items: [{ producto_id: 1, nombre: 'Torta', cantidad: 1, opciones: [] }],
  ...datos,
});

async function abrir(pedidos, extra = {}) {
  const { window } = new JSDOM('<div id="root"></div>');
  const doc = window.document;
  const root = doc.getElementById('root');
  const rutas = [];
  const contexto = {
    ahora,
    memoria: {},
    api: async (ruta) => {
      rutas.push(ruta);
      const { desde, hasta } = Object.fromEntries(new URL(ruta, 'http://x').searchParams);
      return { negocio: { nombre: 'Nam Nam' }, pedidos: pedidos.filter((p) => p.fecha_entrega >= desde && p.fecha_entrega <= hasta) };
    },
    cambiarPedido: async (pedidoId, cambios) => ({ ...pedidos.find((p) => p.id === pedidoId), ...cambios }),
    mostrar: async () => {
      root.replaceChildren();
      await renderCalendario(root, contexto);
    },
    ...extra,
  };
  await contexto.mostrar();
  const flush = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  const tocar = async (selector) => {
    const b = root.querySelector(selector);
    assert.ok(b, selector);
    b.click();
    await flush();
  };
  const cantidad = (fecha) => root.querySelector(`[data-dia="${fecha}"] [data-cantidad]`)?.textContent;
  return { window, root, rutas, contexto, tocar, cantidad };
}

test('diasDelMes: enero de 2027 empieza con cuatro huecos y termina el 31', () => {
  const dias = diasDelMes(2027, 1);
  assert.deepEqual(dias.slice(0, 5), [null, null, null, null, '2027-01-01']);
  assert.equal(dias.at(-1), '2027-01-31');
  assert.equal(dias.length, 35);
  assert.equal(diasDelMes(2028, 2).filter(Boolean).length, 29);
});

test('cada día muestra cuántos pedidos no cancelados tiene; tocarlo muestra su resumen y sus pedidos', async () => {
  const a = pedido({ fecha_entrega: '2026-12-31' });
  const b = pedido({ fecha_entrega: '2026-12-31', estado: 'cancelado' });
  const viejo = pedido({ fecha_entrega: '2026-12-10', estado: 'entregado' });
  const { root, tocar, cantidad } = await abrir([a, b, viejo]);
  assert.equal(cantidad('2026-12-31'), '1');
  assert.equal(cantidad('2026-12-10'), '1');
  assert.equal(cantidad('2026-12-11'), undefined);

  await tocar('[data-dia="2026-12-31"]');
  assert.match(root.textContent, /Mañana.*Falta preparar:1 × Torta/s);
  assert.ok(root.querySelector(`[data-pedido="${a.id}"]`));

  await tocar('[data-dia="2026-12-10"]');
  assert.ok(root.querySelector(`[data-pedido="${viejo.id}"]`), 'los entregados de días pasados también se ven');
  assert.equal(root.querySelector(`[data-pedido="${a.id}"]`), null);

  await tocar('[data-dia="2026-12-11"]');
  assert.match(root.textContent, /Sin pedidos para este día\./);
});

test('un cambio hecho desde el calendario se refleja en la cantidad y sigue ahí al volver al día', async () => {
  const p = pedido({ fecha_entrega: '2026-12-31' });
  const { window, root, tocar, cantidad } = await abrir([p]);
  window.confirm = () => true;
  await tocar('[data-dia="2026-12-31"]');
  await tocar('.boton-peligro');
  assert.equal(cantidad('2026-12-31'), undefined);
  await tocar('[data-dia="2026-12-30"]');
  await tocar('[data-dia="2026-12-31"]');
  assert.match(root.querySelector(`[data-pedido="${p.id}"]`).textContent, /Cancelado/);
});

test('pasar de diciembre a enero pide el rango del mes nuevo, y volver recupera el anterior', async () => {
  const { root, rutas, tocar } = await abrir([]);
  assert.match(root.textContent, /Diciembre 2026/);
  await tocar('[data-mes="siguiente"]');
  assert.equal(rutas.at(-1), '/api/admin-pedidos?desde=2027-01-01&hasta=2027-01-31');
  assert.match(root.textContent, /Enero 2027/);
  await tocar('[data-mes="anterior"]');
  assert.equal(rutas.at(-1), '/api/admin-pedidos?desde=2026-12-01&hasta=2026-12-31');
});

test('al recargar conserva el mes y el día elegidos', async () => {
  const p = pedido({ fecha_entrega: '2027-01-05' });
  const { root, contexto, tocar } = await abrir([p]);
  await tocar('[data-mes="siguiente"]');
  await tocar('[data-dia="2027-01-05"]');
  await contexto.mostrar();
  assert.match(root.textContent, /Enero 2027/);
  assert.ok(root.querySelector(`[data-pedido="${p.id}"]`));
});
