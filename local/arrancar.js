// La app completa en una computadora, para probarla sin publicar nada: la misma
// tienda, el mismo panel y el mismo servidor, con una base de datos propia.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir, networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateVAPIDKeys } from 'web-push';
import { abrirBase, borrarBase } from './base.js';
import { paginaBase } from './ver-base.js';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
// Fuera de la app: al bajar una versión nueva, los datos de prueba siguen.
const CARPETA = process.env.NAMNAM_DATOS ?? path.join(homedir(), 'NamNam-prueba');
const DATOS = path.join(CARPETA, 'datos');
const PUERTO = Number(process.env.NAMNAM_PUERTO ?? 4000);
const PUERTO_BASE = PUERTO + 1433;
// Cada espacio en su puerto y con su propia sesión, como si fueran tres
// aparatos distintos: entrar como mayorista no cambia lo que ve un cliente.
const ESPACIOS = { tienda: PUERTO + 1, panel: PUERTO + 2, mayorista: PUERTO + 3 };
const PASSWORD = 'prueba';

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

let base = null;
let negocioId = null;
// La última que creó el panel: se abre desde la portada, sin mandar mensajes.
let invitacion = null;
const deLaApp = (archivo) => import(pathToFileURL(path.join(RAIZ, archivo)).href);

// Lo mismo que corre al publicar.
async function preparar() {
  base = await abrirBase(DATOS, PUERTO_BASE);
  process.env.DATABASE_URL = base.direccion;
  const { getPool } = await deLaApp('db/client.js');
  const { runMigrations } = await deLaApp('db/migrate.js');
  const { seed } = await deLaApp('db/seed.js');
  const { cargarCatalogo } = await deLaApp('db/cargar-catalogo.js');
  const pool = getPool();
  await runMigrations(pool);
  ({ negocioId } = await seed(pool));
  // Los del catálogo de ejemplo ya no están en la tienda publicada.
  const { rows: ejemplos } = await pool.query('SELECT id FROM productos WHERE negocio_id = $1', [negocioId]);
  if (await cargarCatalogo(pool, negocioId)) {
    const ids = ejemplos.map((p) => p.id);
    await pool.query('DELETE FROM opciones WHERE producto_id = ANY($1)', [ids]);
    await pool.query('DELETE FROM productos WHERE id = ANY($1)', [ids]);
  }
  await pool.end();
  process.env.ADMIN_NEGOCIO_ID = String(negocioId);
}

function clavesDeAvisos() {
  const archivo = path.join(CARPETA, 'avisos.json');
  if (!existsSync(archivo)) writeFileSync(archivo, JSON.stringify(generateVAPIDKeys()));
  const { publicKey, privateKey } = JSON.parse(readFileSync(archivo, 'utf8'));
  Object.assign(process.env, { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, URL: 'https://prueba.invalid' });
}

const deEsta = (pedido) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(pedido.socket.remoteAddress);
const maquina = (pedido) => (pedido.headers.host ?? 'localhost').replace(/:\d+$/, '');

function responder(res, estado, cuerpo, cabeceras = {}) {
  res.writeHead(estado, { 'Cache-Control': 'no-store', ...cabeceras });
  res.end(cuerpo);
}

async function leer(pedido) {
  const partes = [];
  for await (const parte of pedido) partes.push(parte);
  return Buffer.concat(partes).toString('utf8');
}

// Las cookies no distinguen puertos: a cada espacio se le guardan con su nombre.
const suyas = (cookies = '', espacio) =>
  cookies.split(/;\s*/).filter((c) => c.startsWith(`${espacio}.`)).map((c) => c.slice(espacio.length + 1)).join('; ');
// Sin "Secure": en la misma wifi se entra sin https.
const guardada = (cookie, espacio) => `${espacio}.${cookie}`.replace(/;\s*Secure/i, '');

async function atenderApi(funciones, espacio, url, pedido, res) {
  const funcion = funciones.get(url.pathname.slice('/api/'.length));
  if (!funcion) return responder(res, 404, 'No existe');
  const r = await funcion({
    httpMethod: pedido.method,
    headers: { ...pedido.headers, cookie: suyas(pedido.headers.cookie, espacio) },
    queryStringParameters: Object.fromEntries(url.searchParams),
    body: await leer(pedido),
  });
  if (espacio === 'panel' && url.searchParams.get('accion') === 'invitar') invitacion = JSON.parse(r.body).token ?? invitacion;
  const cabeceras = { ...r.headers };
  if (cabeceras['Set-Cookie']) cabeceras['Set-Cookie'] = guardada(cabeceras['Set-Cookie'], espacio);
  responder(res, r.statusCode, r.isBase64Encoded ? Buffer.from(r.body, 'base64') : r.body, cabeceras);
}

// A qué espacio le toca una dirección, para mandarla ahí si se abrió en otro:
// el link de invitación que arma el panel es para el mayorista.
function espacioDe(ruta, actual) {
  if (ruta.startsWith('/admin/')) return 'panel';
  if (ruta.startsWith('/mayorista/') || ruta === '/tienda/') return 'mayorista';
  return actual;
}

const PORTADAS = { panel: '/admin/', mayorista: '/mayorista/?pedir' };

function atenderEspacio(funciones, espacio) {
  return async (pedido, res) => {
    const url = new URL(pedido.url, 'http://local');
    if (url.pathname.startsWith('/api/')) return atenderApi(funciones, espacio, url, pedido, res);
    if (url.pathname === '/' && PORTADAS[espacio]) return responder(res, 302, '', { Location: PORTADAS[espacio] });
    const toca = espacioDe(url.pathname, espacio);
    if (toca !== espacio && url.pathname.endsWith('/')) {
      return responder(res, 302, '', { Location: `http://${maquina(pedido)}:${ESPACIOS[toca]}${url.pathname}${url.search}` });
    }
    const publica = path.join(RAIZ, 'public');
    const ruta = url.pathname === '/tienda/' ? '/' : decodeURIComponent(url.pathname);
    const archivo = path.join(publica, ruta.endsWith('/') ? `${ruta}index.html` : ruta);
    if (!archivo.startsWith(publica) || !existsSync(archivo) || !TIPOS[path.extname(archivo)]) return responder(res, 404, 'No existe');
    responder(res, 200, readFileSync(archivo), { 'Content-Type': TIPOS[path.extname(archivo)] });
  };
}

// Para abrirla desde un celular en la misma wifi.
const enLaWifi = () =>
  Object.values(networkInterfaces())
    .flat()
    .filter((i) => i.family === 'IPv4' && !i.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(i.address))
    .map((i) => `http://${i.address}:${PUERTO}`);

async function atenderInicio(pedido, res) {
  const { pathname, searchParams } = new URL(pedido.url, 'http://local');
  const html = { 'Content-Type': TIPOS['.html'] };
  if (pathname === '/datos.json') {
    return responder(res, 200, JSON.stringify({ espacios: ESPACIOS, password: PASSWORD, wifi: enLaWifi(), puertoBase: PUERTO_BASE, esta: deEsta(pedido) }), {
      'Content-Type': 'application/json',
    });
  }
  // Los datos y el borrado, solo desde esta computadora.
  if (pathname === '/base' && deEsta(pedido)) return responder(res, 200, await paginaBase(searchParams.get('tabla')), html);
  if (pathname === '/empezar-de-cero' && pedido.method === 'POST' && deEsta(pedido)) {
    await base.cerrar();
    borrarBase(DATOS);
    invitacion = null;
    await preparar();
    return responder(res, 204, '');
  }
  if (pathname === '/invitacion') {
    if (!invitacion) return responder(res, 200, 'Todavía no hay una invitación. Primero autorizá a un mayorista en el Panel, en Clientes.', { 'Content-Type': 'text/plain; charset=utf-8' });
    return responder(res, 302, '', { Location: `http://${maquina(pedido)}:${ESPACIOS.mayorista}/mayorista/#${invitacion}` });
  }
  if (pathname !== '/') return responder(res, 404, 'No existe');
  return responder(res, 200, readFileSync(new URL('./inicio.html', import.meta.url)), html);
}

const escuchar = (atender, puerto) =>
  new Promise((listo, falla) => {
    http
      .createServer((pedido, res) => {
        atender(pedido, res).catch((err) => {
          console.error(err);
          if (!res.headersSent) responder(res, 500, 'Algo falló.');
        });
      })
      .on('error', falla)
      .listen(puerto, listo);
  });

function abrirNavegador(direccion) {
  if (process.env.NAMNAM_SIN_NAVEGADOR) return;
  const [programa, ...datos] =
    { win32: ['cmd', '/c', 'start', '', direccion], darwin: ['open', direccion] }[process.platform] ?? ['xdg-open', direccion];
  spawn(programa, datos, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

const inicio = `http://localhost:${PUERTO}`;
try {
  // Primero la portada: si ya hay una abierta, no se toca su base de datos.
  await escuchar(async (pedido, res) => (negocioId ? atenderInicio(pedido, res) : responder(res, 503, 'Preparando…')), PUERTO);
} catch (err) {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log('Ya estaba abierta en otra ventana.');
  abrirNavegador(inicio);
  process.exit(0);
}

console.log('Preparando la copia de prueba. La primera vez tarda un poco…');
process.env.ADMIN_PASSWORD = PASSWORD;
await preparar();
clavesDeAvisos();

const funciones = new Map();
for (const archivo of readdirSync(path.join(RAIZ, 'netlify/functions')).filter((f) => f.endsWith('.js'))) {
  funciones.set(archivo.slice(0, -3), (await deLaApp(`netlify/functions/${archivo}`)).handler);
}
for (const [espacio, puerto] of Object.entries(ESPACIOS)) await escuchar(atenderEspacio(funciones, espacio), puerto);

console.log(`\nLista. Se abre sola en el navegador: ${inicio}`);
for (const direccion of enLaWifi()) console.log(`Desde un celular en la misma wifi: ${direccion}`);
console.log('\nDejá esta ventana abierta mientras la usás. Para terminar, cerrala.');
abrirNavegador(inicio);

let cerrando = false;
for (const señal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(señal, async () => {
    if (cerrando) return;
    cerrando = true;
    await base.cerrar().catch(() => {});
    process.exit(0);
  });
}
