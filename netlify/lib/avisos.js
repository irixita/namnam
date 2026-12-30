import { sendNotification } from 'web-push';
import { formatPrecio } from '../../public/catalogo.js';
import { huellaPassword } from './sesion.js';

const VENCIDA = [404, 410];

// null si falta configurar los avisos en el servidor.
export function clavePublica() {
  const { VAPID_PUBLIC_KEY: publica, VAPID_PRIVATE_KEY: privada, URL: sitio } = process.env;
  return publica && privada && sitio ? publica : null;
}

function enviarPush(destino, mensaje, timeout) {
  return sendNotification(destino, mensaje, {
    vapidDetails: {
      subject: process.env.URL,
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    },
    TTL: 24 * 3600,
    urgency: 'high',
    timeout,
  });
}

function conLimite(promesa, ms) {
  let reloj;
  const limite = new Promise((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error('el servicio de avisos no respondió')), ms);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(reloj));
}

// Nunca lanza: lo que se avisa ya está guardado y no puede fallar por el aviso.
async function avisar(db, negocioId, datos, { enviar = enviarPush, timeoutMs = 3000 } = {}) {
  try {
    if (!clavePublica() || !process.env.ADMIN_PASSWORD) return;
    // Solo a los dispositivos que entraron con la contraseña actual.
    const { rows } = await db.query(
      'SELECT id, endpoint, p256dh, auth FROM suscripciones_push WHERE negocio_id = $1 AND sesion = $2',
      [negocioId, huellaPassword()]
    );
    const mensaje = JSON.stringify(datos);
    const vencidas = [];
    await Promise.all(
      rows.map(async ({ id, endpoint, p256dh, auth }) => {
        try {
          await conLimite(
            Promise.resolve().then(() => enviar({ endpoint, keys: { p256dh, auth } }, mensaje, timeoutMs)),
            timeoutMs
          );
        } catch (err) {
          if (VENCIDA.includes(err.statusCode)) vencidas.push(id);
          else console.error('no se pudo mandar un aviso:', err.statusCode ?? '', err.message);
        }
      })
    );
    if (vencidas.length) await db.query('DELETE FROM suscripciones_push WHERE id = ANY($1)', [vencidas]);
  } catch (err) {
    console.error('no se pudo mandar un aviso:', err.message);
  }
}

export const avisarPedidoNuevo = (db, negocioId, { pedidoId, clienteNombre, cuando, total }, opciones) =>
  avisar(
    db,
    negocioId,
    { titulo: 'Pedido nuevo', cuerpo: `${String(clienteNombre).slice(0, 80)}\n${cuando}\n${formatPrecio(total)}`, pedido_id: pedidoId },
    opciones
  );

export const avisarSolicitud = (db, negocioId, nombre, opciones) =>
  avisar(db, negocioId, { titulo: 'Quieren comprar por mayor', cuerpo: `${nombre}\nAutorizalo o rechazalo en Clientes.` }, opciones);
