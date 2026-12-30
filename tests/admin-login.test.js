import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { crearCookie, requerirAdmin } from '../netlify/lib/sesion.js';
import { handler } from '../netlify/functions/admin-login.js';
import { conIp, ipNueva } from './ayuda.js';

const PASSWORD = 'una clave de prueba';
process.env.ADMIN_PASSWORD = PASSWORD;

test.before(async () => {
  const pool = getPool();
  await runMigrations(pool);
  await pool.end();
});

const soloCookie = (setCookie) => setCookie.split(';')[0];
const conCookie = (cookie) => ({ headers: { cookie } });
const ingresar = (password, ip = ipNueva()) =>
  handler({ httpMethod: 'POST', headers: conIp(ip), body: JSON.stringify({ password }) });

test('la contraseña correcta devuelve una cookie HttpOnly, Secure y SameSite=Strict que requerirAdmin acepta', async () => {
  const res = await ingresar(PASSWORD);
  assert.equal(res.statusCode, 204);
  const setCookie = res.headers['Set-Cookie'];
  for (const atributo of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(setCookie.includes(atributo), atributo);
  assert.equal(requerirAdmin(conCookie(`otra=1; ${soloCookie(setCookie)}`)), null);
});

test('una contraseña incorrecta, vacía o que no es texto devuelve 401 sin cookie', async () => {
  for (const password of ['otra', '', null, { a: 1 }]) {
    const res = await ingresar(password);
    assert.equal(res.statusCode, 401);
    assert.equal(res.headers['Set-Cookie'], undefined);
  }
  assert.equal((await handler({ httpMethod: 'POST', headers: conIp(ipNueva()), body: '{' })).statusCode, 401);
});

test('requerirAdmin rechaza con 401: sin cookie, vencida, firma cambiada, vencimiento cambiado, firmada con otra contraseña', () => {
  const ahora = Date.now();
  const buena = soloCookie(crearCookie({ password: PASSWORD, ahora }));
  const [vence, firma] = buena.replace('namnam_admin=', '').split('.');
  assert.equal(requerirAdmin(conCookie(buena), { ahora }), null);

  const casos = {
    'sin encabezados': {},
    'sin cookie': { headers: {} },
    vencida: conCookie(soloCookie(crearCookie({ password: PASSWORD, ahora: ahora - 31 * 24 * 3600 * 1000 }))),
    'firma cambiada': conCookie(`namnam_admin=${vence}.${firma.replace(/^./, (c) => (c === '0' ? '1' : '0'))}`),
    'firma vacía': conCookie(`namnam_admin=${vence}.`),
    'vencimiento cambiado': conCookie(`namnam_admin=${Number(vence) + 1000}.${firma}`),
    'otra contraseña': conCookie(soloCookie(crearCookie({ password: 'otra', ahora }))),
  };
  for (const [nombre, event] of Object.entries(casos)) {
    assert.equal(requerirAdmin(event, { ahora })?.statusCode, 401, nombre);
  }
});

test('sin ADMIN_PASSWORD, login y requerirAdmin responden 503', async () => {
  const cookie = soloCookie(crearCookie({ password: '', ahora: Date.now() }));
  try {
    for (const valor of [undefined, '']) {
      if (valor === undefined) delete process.env.ADMIN_PASSWORD;
      else process.env.ADMIN_PASSWORD = valor;
      assert.equal((await ingresar('')).statusCode, 503);
      assert.equal(requerirAdmin(conCookie(cookie)).statusCode, 503);
    }
  } finally {
    process.env.ADMIN_PASSWORD = PASSWORD;
  }
});

test('después de 10 intentos fallidos desde una ip, el siguiente responde 429 aunque la contraseña sea correcta', async () => {
  const ip = ipNueva();
  for (let i = 0; i < 10; i++) assert.equal((await ingresar('mala', ip)).statusCode, 401);
  assert.equal((await ingresar(PASSWORD, ip)).statusCode, 429);
  assert.equal((await ingresar(PASSWORD)).statusCode, 204);
});

test('un ingreso correcto borra los intentos fallidos anteriores', async () => {
  const ip = ipNueva();
  for (let i = 0; i < 9; i++) await ingresar('mala', ip);
  assert.equal((await ingresar(PASSWORD, ip)).statusCode, 204);
  for (let i = 0; i < 9; i++) assert.equal((await ingresar('mala', ip)).statusCode, 401);
});

test('DELETE cierra la sesión venciendo la cookie, y otros métodos responden 405', async () => {
  const res = await handler({ httpMethod: 'DELETE', headers: {} });
  assert.equal(res.statusCode, 204);
  assert.match(res.headers['Set-Cookie'], /^namnam_admin=;.*Max-Age=0/);
  assert.equal((await handler({ httpMethod: 'GET', headers: {} })).statusCode, 405);
});
