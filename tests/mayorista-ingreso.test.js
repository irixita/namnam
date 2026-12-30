import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { crearInvitacion, quitarAcceso, sesionMayorista } from '../netlify/lib/mayorista.js';
import { requerirAdmin } from '../netlify/lib/sesion.js';
import { handler as ingreso } from '../netlify/functions/mayorista-ingreso.js';
import { handler as invitacion } from '../netlify/functions/mayorista-invitacion.js';
import { conIp, crearMayorista, crearNegocio, ipNueva, telefonoNuevo } from './ayuda.js';

let pool;
before(() => (pool = getPool()));
after(() => pool.end());

const CLAVE = 'fideos con tuco';
const post = (handler, cuerpo, ip = ipNueva()) => handler({ httpMethod: 'POST', headers: conIp(ip), body: JSON.stringify(cuerpo) });
const cookieDe = (res) => res.headers['Set-Cookie'].split(';')[0];
const sesion = (cookie, negocioId) => sesionMayorista(pool, { headers: { cookie } }, negocioId);

// Un mayorista con contraseña ya creada.
async function conClave() {
  const { negocioId } = await crearNegocio(pool);
  const m = await crearMayorista(pool, negocioId);
  const res = await post(invitacion, { token: await crearInvitacion(pool, m.clienteId), password: CLAVE });
  assert.equal(res.statusCode, 204);
  return { negocioId, ...m, cookie: cookieDe(res) };
}

test('la invitación se consulta sin gastarse, crea la contraseña una vez y deja la sesión abierta', async () => {
  const { negocioId } = await crearNegocio(pool);
  const { clienteId } = await crearMayorista(pool, negocioId, { nombre: 'Almacén Zoe' });
  const token = await crearInvitacion(pool, clienteId);
  for (let i = 0; i < 2; i++) {
    const res = await post(invitacion, { token });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), { nombre: 'Almacén Zoe' });
    assert.match(res.headers['Cache-Control'], /no-store/);
  }
  for (const corta of ['1234567', '', 12345678, 'x'.repeat(201)]) {
    assert.equal((await post(invitacion, { token, password: corta })).statusCode, 400);
  }
  const res = await post(invitacion, { token, password: CLAVE });
  assert.equal(res.statusCode, 204);
  assert.match(res.headers['Set-Cookie'], /^namnam_mayorista=[\w-]{43}; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=7776000$/);
  assert.equal((await sesion(cookieDe(res), negocioId)).cliente_id, clienteId);
  assert.equal((await post(invitacion, { token, password: CLAVE })).statusCode, 410);
  assert.equal((await post(invitacion, { token })).statusCode, 410);
});

test('dos usos simultáneos de la misma invitación: uno crea la contraseña y el otro recibe 410', async () => {
  const { negocioId } = await crearNegocio(pool);
  const { clienteId } = await crearMayorista(pool, negocioId);
  const token = await crearInvitacion(pool, clienteId);
  const res = await Promise.all(['primera clave', 'segunda clave'].map((password) => post(invitacion, { token, password })));
  assert.deepEqual(res.map((r) => r.statusCode).sort(), [204, 410]);
});

test('una invitación vencida, reemplazada, inventada o de una cuenta sin acceso responde 410', async () => {
  const { negocioId } = await crearNegocio(pool);
  const { clienteId } = await crearMayorista(pool, negocioId);
  const usar = async (token) => (await post(invitacion, { token, password: CLAVE })).statusCode;
  const vieja = await crearInvitacion(pool, clienteId);
  const nueva = await crearInvitacion(pool, clienteId);
  assert.equal(await usar(vieja), 410);
  await pool.query("UPDATE mayorista_claves SET invitacion_vence = now() - interval '1 second' WHERE cliente_id = $1", [clienteId]);
  assert.equal(await usar(nueva), 410);
  const otra = await crearInvitacion(pool, clienteId);
  await quitarAcceso(pool, clienteId);
  assert.equal(await usar(otra), 410);
  for (const malo of ['inventada', undefined, null, 5, {}]) assert.equal(await usar(malo), 410);
});

test('ingresa con el teléfono escrito de otra forma; teléfono desconocido y contraseña equivocada dan la misma respuesta', async () => {
  const { negocioId, clienteId, telefono } = await conClave();
  const res = await post(ingreso, { negocio_id: negocioId, telefono: `+54 9 ${telefono.slice(0, 2)} ${telefono.slice(2)}`, password: CLAVE });
  assert.equal(res.statusCode, 204);
  assert.equal((await sesion(cookieDe(res), negocioId)).cliente_id, clienteId);
  const mala = await post(ingreso, { negocio_id: negocioId, telefono, password: 'otra cosa' });
  const desconocido = await post(ingreso, { negocio_id: negocioId, telefono: telefonoNuevo(), password: CLAVE });
  assert.equal(mala.statusCode, 401);
  assert.deepEqual([mala.statusCode, mala.body], [desconocido.statusCode, desconocido.body]);
  for (const cuerpo of [{}, { negocio_id: negocioId, telefono: {}, password: [] }, { negocio_id: 'x', telefono, password: CLAVE }]) {
    assert.equal((await post(ingreso, cuerpo)).statusCode, 401);
  }
});

test('sin contraseña creada no se puede ingresar', async () => {
  const { negocioId } = await crearNegocio(pool);
  const { telefono } = await crearMayorista(pool, negocioId);
  for (const password of ['', 'null', 'undefined']) {
    assert.equal((await post(ingreso, { negocio_id: negocioId, telefono, password })).statusCode, 401);
  }
});

test('una contraseña nueva cierra las sesiones anteriores', async () => {
  const { negocioId, clienteId, cookie, telefono } = await conClave();
  assert.ok(await sesion(cookie, negocioId));
  await post(invitacion, { token: await crearInvitacion(pool, clienteId), password: 'una clave nueva' });
  assert.equal(await sesion(cookie, negocioId), null);
  assert.equal((await post(ingreso, { negocio_id: negocioId, telefono, password: CLAVE })).statusCode, 401);
});

test('quitar el acceso corta la sesión y la contraseña en el momento', async () => {
  const { negocioId, clienteId, cookie, telefono } = await conClave();
  await quitarAcceso(pool, clienteId);
  assert.equal(await sesion(cookie, negocioId), null);
  assert.equal((await post(ingreso, { negocio_id: negocioId, telefono, password: CLAVE })).statusCode, 401);
});

test('una sesión no sirve vencida, en otro negocio, ni en una función admin', async () => {
  const { negocioId, cookie } = await conClave();
  const otro = await crearNegocio(pool);
  assert.equal(await sesion(cookie, otro.negocioId), null);
  process.env.ADMIN_PASSWORD = 'una clave de prueba';
  assert.equal(requerirAdmin({ headers: { cookie } }).statusCode, 401);
  assert.equal(requerirAdmin({ headers: { cookie: cookie.replace('namnam_mayorista', 'namnam_admin') } }).statusCode, 401);
  for (const mala of ['', 'namnam_mayorista=', 'namnam_mayorista=abc']) assert.equal(await sesion(mala, negocioId), null);
  await pool.query("UPDATE mayorista_sesiones SET vence_en = now() - interval '1 second' WHERE cliente_id = (SELECT cliente_id FROM mayoristas WHERE negocio_id = $1)", [negocioId]);
  assert.equal(await sesion(cookie, negocioId), null);
});

test('el intento 11 responde 429, por conexión y por teléfono desde conexiones distintas; un ingreso correcto los borra', async () => {
  const { negocioId, telefono } = await conClave();
  const ip = ipNueva();
  for (let i = 0; i < 10; i++) {
    assert.equal((await post(ingreso, { negocio_id: negocioId, telefono: telefonoNuevo(), password: 'x' }, ip)).statusCode, 401);
  }
  assert.equal((await post(ingreso, { negocio_id: negocioId, telefono, password: CLAVE }, ip)).statusCode, 429);

  const probar = (password) => post(ingreso, { negocio_id: negocioId, telefono, password });
  for (let i = 0; i < 9; i++) assert.equal((await probar('x')).statusCode, 401);
  assert.equal((await probar(CLAVE)).statusCode, 204);
  for (let i = 0; i < 10; i++) assert.equal((await probar('x')).statusCode, 401);
  assert.equal((await probar(CLAVE)).statusCode, 429);
});

test('la base no guarda la contraseña, la invitación ni la sesión en claro', async () => {
  const { clienteId, cookie } = await conClave();
  const token = await crearInvitacion(pool, clienteId);
  const { rows } = await pool.query(
    'SELECT row_to_json(c)::text || row_to_json(s)::text AS todo FROM mayorista_claves c JOIN mayorista_sesiones s USING (cliente_id) WHERE cliente_id = $1',
    [clienteId]
  );
  assert.equal(rows.length, 1);
  for (const secreto of [CLAVE, token, cookie.split('=')[1]]) assert.ok(!rows[0].todo.includes(secreto));
});

test('salir borra la sesión', async () => {
  const { negocioId, cookie } = await conClave();
  const res = await ingreso({ httpMethod: 'DELETE', headers: { cookie } });
  assert.equal(res.statusCode, 204);
  assert.match(res.headers['Set-Cookie'], /^namnam_mayorista=;.*Max-Age=0$/);
  assert.equal(await sesion(cookie, negocioId), null);
});
