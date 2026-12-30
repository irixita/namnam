import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

const NOMBRE = 'namnam_admin';
const DURACION_MS = 30 * 24 * 3600 * 1000;
const ATRIBUTOS = 'HttpOnly; Secure; SameSite=Strict; Path=/';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const respuesta = (statusCode, error) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify({ error }) });

export const SIN_CONFIGURAR = respuesta(503, 'El panel todavía no está configurado.');

// La clave de firma sale de la contraseña: cambiarla cierra todas las sesiones.
const claves = new Map();
function claveDe(password) {
  if (!claves.has(password)) claves.set(password, scryptSync(password, 'namnam-admin', 32));
  return claves.get(password);
}

function firmar(password, vence) {
  return createHmac('sha256', claveDe(password)).update(String(vence)).digest('hex');
}

// Identifica la contraseña actual sin revelarla: los avisos solo van a los
// dispositivos que entraron con ella.
export function huellaPassword() {
  return createHmac('sha256', claveDe(process.env.ADMIN_PASSWORD)).update('avisos').digest('hex');
}

function iguales(a, b) {
  const hash = (v) => createHash('sha256').update(String(v)).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export function passwordCorrecta(candidata) {
  return typeof candidata === 'string' && iguales(candidata, process.env.ADMIN_PASSWORD);
}

export function crearCookie({ password, ahora }) {
  const vence = ahora + DURACION_MS;
  return `${NOMBRE}=${vence}.${firmar(password, vence)}; ${ATRIBUTOS}; Max-Age=${DURACION_MS / 1000}`;
}

export const COOKIE_VENCIDA = `${NOMBRE}=; ${ATRIBUTOS}; Max-Age=0`;

export function negocioAdmin() {
  return Number(process.env.ADMIN_NEGOCIO_ID ?? 1);
}

// null si la sesión es válida; si no, la respuesta que hay que devolver.
export function requerirAdmin(event, { ahora = Date.now() } = {}) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return SIN_CONFIGURAR;

  const cookies = event.headers?.cookie ?? '';
  const valor = cookies
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${NOMBRE}=`))
    ?.slice(NOMBRE.length + 1);
  const [, vence, firma] = /^(\d+)\.([0-9a-f]{64})$/.exec(valor ?? '') ?? [];
  if (!vence || !iguales(firma, firmar(password, vence)) || Number(vence) <= ahora) {
    return respuesta(401, 'Tenés que ingresar.');
  }
  return null;
}
