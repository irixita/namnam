import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { telefonoCanonico } from '../../public/pedido-reglas.js';

const NOMBRE = 'namnam_mayorista';
const DIAS_SESION = 90;
const ATRIBUTOS = 'HttpOnly; Secure; SameSite=Strict; Path=/';

export const COOKIE_MAYORISTA_VENCIDA = `${NOMBRE}=; ${ATRIBUTOS}; Max-Age=0`;

// Códigos al azar de 32 bytes: en la base va solo su hash.
const codigoNuevo = () => randomBytes(32).toString('base64url');
const hashDe = (codigo) => createHash('sha256').update(String(codigo)).digest('hex');

const derivar = promisify(scrypt);
const LARGO = 32;

async function cifrar(password) {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString('hex')}$${(await derivar(password, sal, LARGO)).toString('hex')}`;
}

// Sin contraseña guardada calcula lo mismo y falla: la demora no debe revelar
// si ese teléfono es de un mayorista.
async function coincide(password, guardada) {
  const [, sal, hash] = (guardada ?? '').split('$');
  const calculado = await derivar(password, Buffer.from(sal ?? '', 'hex'), LARGO);
  return hash != null && timingSafeEqual(calculado, Buffer.from(hash, 'hex'));
}

// El cliente de un mayorista guarda su teléfono con +. Los pedidos sin ingresar
// guardan solo números, así que escribir su teléfono nunca llega a sus datos.
export const telefonoDeCuenta = (telefono) => `+549${telefonoCanonico(telefono)}`;

export const passwordValida = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 200;

export async function crearInvitacion(db, clienteId) {
  const token = codigoNuevo();
  await db.query(
    `INSERT INTO mayorista_claves (cliente_id, invitacion_hash, invitacion_vence)
     VALUES ($1, $2, now() + interval '7 days')
     ON CONFLICT (cliente_id) DO UPDATE
       SET invitacion_hash = EXCLUDED.invitacion_hash, invitacion_vence = EXCLUDED.invitacion_vence`,
    [clienteId, hashDe(token)]
  );
  return token;
}

const INVITACION_VIGENTE = `k.invitacion_hash = $1 AND k.invitacion_vence > now() AND m.activo`;

// El nombre de quien fue invitado, sin gastar la invitación.
export async function verInvitacion(db, token) {
  const { rows } = await db.query(
    `SELECT c.nombre FROM mayorista_claves k
     JOIN mayoristas m USING (cliente_id) JOIN clientes c ON c.id = k.cliente_id
     WHERE ${INVITACION_VIGENTE}`,
    [hashDe(token)]
  );
  return rows[0]?.nombre ?? null;
}

// En una sola consulta: si llega dos veces a la vez, solo una la encuentra.
export async function usarInvitacion(db, token, password) {
  const { rows } = await db.query(
    `WITH usada AS (
       UPDATE mayorista_claves k SET password_hash = $2, invitacion_hash = NULL, invitacion_vence = NULL
       FROM mayoristas m WHERE m.cliente_id = k.cliente_id AND ${INVITACION_VIGENTE}
       RETURNING k.cliente_id
     ), cerradas AS (
       DELETE FROM mayorista_sesiones WHERE cliente_id IN (SELECT cliente_id FROM usada)
     )
     SELECT cliente_id FROM usada`,
    [hashDe(token), await cifrar(password)]
  );
  return rows[0]?.cliente_id ?? null;
}

export async function ingresar(db, { negocioId, telefono, password }) {
  const { rows } = await db.query(
    `SELECT cliente_id, password_hash FROM mayoristas JOIN mayorista_claves USING (cliente_id)
     WHERE negocio_id = $1 AND telefono_canonico = $2 AND activo`,
    [negocioId, telefonoCanonico(telefono)]
  );
  return (await coincide(password, rows[0]?.password_hash)) ? rows[0].cliente_id : null;
}

// Devuelve la cookie completa.
export async function abrirSesion(db, clienteId) {
  const token = codigoNuevo();
  await db.query('DELETE FROM mayorista_sesiones WHERE vence_en < now()');
  await db.query(
    'INSERT INTO mayorista_sesiones (token_hash, cliente_id, vence_en) VALUES ($1, $2, now() + make_interval(days => $3))',
    [hashDe(token), clienteId, DIAS_SESION]
  );
  return `${NOMBRE}=${token}; ${ATRIBUTOS}; Max-Age=${DIAS_SESION * 24 * 3600}`;
}

function codigoDe(event) {
  return (event.headers?.cookie ?? '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${NOMBRE}=`))
    ?.slice(NOMBRE.length + 1);
}

export async function sesionMayorista(db, event, negocioId) {
  const codigo = codigoDe(event);
  if (!codigo) return null;
  const { rows } = await db.query(
    `SELECT c.id AS cliente_id, c.nombre, c.telefono, m.descuento_pct
     FROM mayorista_sesiones s
     JOIN mayoristas m USING (cliente_id) JOIN clientes c ON c.id = m.cliente_id
     WHERE s.token_hash = $1 AND s.vence_en > now() AND m.activo AND m.negocio_id = $2`,
    [hashDe(codigo), negocioId]
  );
  return rows.length ? { ...rows[0], descuento_pct: Number(rows[0].descuento_pct) } : null;
}

export async function cerrarSesion(db, event) {
  const codigo = codigoDe(event);
  if (codigo) await db.query('DELETE FROM mayorista_sesiones WHERE token_hash = $1', [hashDe(codigo)]);
}

// Sin contraseña, invitación ni sesiones: hay que invitarlo de nuevo.
export async function borrarClaves(db, clienteId) {
  await db.query('DELETE FROM mayorista_claves WHERE cliente_id = $1', [clienteId]);
  await db.query('DELETE FROM mayorista_sesiones WHERE cliente_id = $1', [clienteId]);
}

export async function quitarAcceso(db, clienteId) {
  await db.query(
    `WITH baja AS (UPDATE mayoristas SET activo = false WHERE cliente_id = $1),
          claves AS (DELETE FROM mayorista_claves WHERE cliente_id = $1)
     DELETE FROM mayorista_sesiones WHERE cliente_id = $1`,
    [clienteId]
  );
}
