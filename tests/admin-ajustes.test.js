import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getPool } from '../db/client.js';
import { crearCookie } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-ajustes.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { renderAjustes } from '../public/admin/ajustes.js';
import { primeraEntrega } from '../public/admin/reglas.js';
import { crearNegocio } from './ayuda.js';

process.env.ADMIN_PASSWORD = 'una clave de prueba';
const cookie = crearCookie({ password: process.env.ADMIN_PASSWORD, ahora: Date.now() }).split(';')[0];
const get = (headers = { cookie }) => handler({ httpMethod: 'GET', headers });
const patch = (body, headers = { cookie }) => handler({ httpMethod: 'PATCH', headers, body: JSON.stringify(body) });

let pool;
let negocioId;
test.before(async () => {
  pool = getPool();
  ({ negocioId } = await crearNegocio(pool));
  process.env.ADMIN_NEGOCIO_ID = String(negocioId);
});
test.after(() => pool.end());

test('GET y PATCH sin sesión responden 401 y no cambian nada', async () => {
  assert.equal((await get({})).statusCode, 401);
  assert.equal((await patch({ tiempo_envio: 'dia' }, {})).statusCode, 401);
  assert.equal(JSON.parse((await get()).body).tiempo_envio, 'franja');
});

test('PATCH guarda solo lo que recibe y /api/catalogo lo devuelve', async () => {
  const res = await patch({ tiempo_envio: 'dia', anticipacion_minutos: 180 });
  assert.equal(res.statusCode, 200);
  const esperado = { tiempo_retiro: 'franja', tiempo_envio: 'dia', franja_minutos: 120, anticipacion_minutos: 180 };
  const recibido = JSON.parse(res.body);
  const publico = JSON.parse((await catalogo({ queryStringParameters: { negocio_id: String(negocioId) } })).body).negocio;
  for (const [clave, valor] of Object.entries(esperado)) {
    assert.equal(recibido[clave], valor, clave);
    assert.equal(publico[clave], valor, clave);
  }
  assert.equal(recibido.horarios_atencion.length, 7);
});

test('PATCH rechaza con 400 modos desconocidos, franjas no ofrecidas y anticipación fuera de rango, sin guardar nada', async () => {
  const antes = (await get()).body;
  for (const malo of [
    { tiempo_retiro: 'nunca' },
    { franja_minutos: 90 },
    { franja_minutos: '120' },
    { anticipacion_minutos: -1 },
    { anticipacion_minutos: 20161 },
    { anticipacion_minutos: 1.5 },
    { tiempo_retiro: 'dia', franja_minutos: 0 },
    { nombre: 'Otro' },
    {},
  ]) {
    assert.equal((await patch(malo)).statusCode, 400, JSON.stringify(malo));
  }
  assert.equal((await get()).body, antes);
});

// 13/01/2027 (miércoles), 10:55 en Argentina
const ahora = () => new Date('2027-01-13T13:55:00Z');
const ajustes = {
  tiempo_retiro: 'franja',
  tiempo_envio: 'dia',
  franja_minutos: 120,
  anticipacion_minutos: 0,
  horario_corte: null,
  dias_bloqueados: [],
  horarios_atencion: [0, 1, 2, 3, 4, 5, 6].map((dia_semana) => ({ dia_semana, hora_desde: '09:00:00', hora_hasta: '20:00:00' })),
};

test('primeraEntrega: respeta anticipación, días bloqueados y horario límite', () => {
  const primera = (extra, modo = 'franja') => primeraEntrega({ ...ajustes, ...extra }, modo, ahora());
  assert.deepEqual(primera({}), { fecha: '2027-01-13', franja: { desde: '11:00', hasta: '13:00' } });
  assert.deepEqual(primera({ anticipacion_minutos: 180 }), { fecha: '2027-01-13', franja: { desde: '15:00', hasta: '17:00' } });
  assert.deepEqual(primera({}, 'dia'), { fecha: '2027-01-13', franja: null });
  assert.equal(primera({ dias_bloqueados: ['2027-01-13', '2027-01-14'] }).fecha, '2027-01-15');
  assert.equal(primera({ horario_corte: '10:00' }).fecha, '2027-01-14');
  assert.equal(primera({ horarios_atencion: [] }), null);
});

async function abrir({ fallar = false } = {}) {
  const { window } = new JSDOM('<div id="root"></div>');
  const doc = window.document;
  const root = doc.getElementById('root');
  const enviados = [];
  const s = { fallar, enviados };
  const api = async (ruta, { method = 'GET', body } = {}) => {
    if (method === 'GET') return ajustes;
    if (s.fallar) throw new Error('No hay conexión.');
    enviados.push(body);
    return { ...ajustes, ...s.deOtraPersona, ...body };
  };
  await renderAjustes(root, { api, ahora });
  const elegir = (nombre, valor) => {
    const campo = doc.querySelector(`[name="${nombre}"]`);
    campo.value = valor;
    assert.equal(campo.value, String(valor), `${nombre} no ofrece ${valor}`);
    campo.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  const guardar = async () => {
    doc.querySelector('form').dispatchEvent(new window.Event('submit', { cancelable: true, bubbles: true }));
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  };
  return { s, doc, elegir, guardar, estado: () => doc.querySelector('[role="status"]').textContent };
}

test('la pantalla muestra los valores guardados, los cambia y confirma "Guardado"', async () => {
  const { s, doc, elegir, guardar, estado } = await abrir();
  assert.equal(doc.querySelector('[name="tiempo_envio"]').value, 'dia');
  assert.equal(doc.querySelector('[name="franja_minutos"]').value, '120');
  elegir('tiempo_envio', 'franja');
  elegir('franja_minutos', '180');
  elegir('anticipacion_minutos', '1440');
  await guardar();
  assert.deepEqual(s.enviados, [{ tiempo_envio: 'franja', franja_minutos: 180, anticipacion_minutos: 1440 }]);
  assert.match(estado(), /Guardado/);
  elegir('franja_minutos', '60');
  assert.doesNotMatch(estado(), /Guardado/);
});

test('si no se pudo guardar lo dice y conserva lo elegido', async () => {
  const { doc, elegir, guardar, estado } = await abrir({ fallar: true });
  elegir('franja_minutos', '180');
  await guardar();
  assert.match(estado(), /No hay conexión/);
  assert.equal(doc.querySelector('[name="franja_minutos"]').value, '180');
  assert.equal(doc.querySelector('button[type="submit"]').disabled, false);
});

test('la vista previa cambia al elegir otra anticipación, antes de guardar', async () => {
  const { s, doc, elegir } = await abrir();
  const previa = () => doc.querySelector('[data-previa]').textContent;
  assert.match(previa(), /Retiro: Hoy, de 11:00 a 13:00/);
  assert.match(previa(), /Envío: Hoy/);
  elegir('anticipacion_minutos', '180');
  assert.match(previa(), /Retiro: Hoy, de 15:00 a 17:00/);
  elegir('anticipacion_minutos', '1440');
  assert.match(previa(), /Retiro: Mañana, de 11:00 a 13:00/);
  assert.equal(s.enviados.length, 0);
});

test('la duración de la franja solo aparece si alguna entrega es por franja', async () => {
  const { doc, elegir } = await abrir();
  const campo = doc.querySelector('[name="franja_minutos"]').closest('label');
  assert.equal(campo.hidden, false);
  elegir('tiempo_retiro', 'dia');
  assert.equal(campo.hidden, true);
});

test('guardar no pisa lo que cambió otra persona mientras tanto, y lo muestra', async () => {
  const { s, doc, elegir, guardar } = await abrir();
  s.deOtraPersona = { anticipacion_minutos: 1440 };
  elegir('tiempo_retiro', 'dia');
  await guardar();
  assert.deepEqual(s.enviados, [{ tiempo_retiro: 'dia' }]);
  assert.equal(doc.querySelector('[name="anticipacion_minutos"]').value, '1440');
  await guardar();
  assert.equal(s.enviados.length, 1, 'sin cambios no hay nada que mandar');
});
