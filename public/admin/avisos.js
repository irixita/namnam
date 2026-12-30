import { el } from './dom.js';

const CADA_MINUTO = 60000;
const SIN_AVISOS = 'Mientras tanto, la lista se actualiza sola cada minuto si la tenés abierta.';

// Todo lo que depende del navegador real, separado para poder probar el resto.
export function crearNavegador(window) {
  const { navigator, Notification, document } = window;
  const registro = () => navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' });
  let audio = null;

  return {
    soporta: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    // En iPhone y iPad los avisos solo existen si el panel está en la pantalla de inicio.
    faltaInstalar: () =>
      (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) &&
      !window.matchMedia('(display-mode: standalone)').matches,
    permiso: () => Notification.permission,
    pedirPermiso: () => {
      audio ??= new window.AudioContext(); // el sonido también necesita un toque
      return Notification.requestPermission();
    },
    suscripcion: async () => (await (await registro()).pushManager.getSubscription())?.toJSON() ?? null,
    suscribir: async (clavePublica) => {
      await registro();
      const { pushManager } = await navigator.serviceWorker.ready;
      const base64 = clavePublica.replace(/-/g, '+').replace(/_/g, '/');
      const applicationServerKey = Uint8Array.from(window.atob(base64), (c) => c.charCodeAt(0));
      return (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })).toJSON();
    },
    desuscribir: async () => (await (await registro()).pushManager.getSubscription())?.unsubscribe(),
    alLlegarAviso: (fn) =>
      navigator.serviceWorker?.addEventListener('message', (e) => e.data?.tipo === 'pedido-nuevo' && fn()),
    sonar: () => {
      if (document.visibilityState !== 'visible') return;
      audio ??= new window.AudioContext();
      audio.resume().then(() => {
        for (const [i, frecuencia] of [880, 1175, 880, 1175].entries()) {
          const inicio = audio.currentTime + i * 0.22;
          const tono = audio.createOscillator();
          const volumen = audio.createGain();
          tono.frequency.value = frecuencia;
          volumen.gain.setValueAtTime(0.4, inicio);
          volumen.gain.exponentialRampToValueAtTime(0.001, inicio + 0.2);
          tono.connect(volumen).connect(audio.destination);
          tono.start(inicio);
          tono.stop(inicio + 0.2);
        }
      }, () => {});
    },
  };
}

// Mantiene el cartel de avisos y, si no se pueden activar, la recarga por minuto.
export function crearAvisos({ doc, navegador, api, recargar }) {
  let contenedor = null;
  let reloj = null;
  let turno = 0;

  navegador.alLlegarAviso(() => {
    if (!contenedor) return;
    navegador.sonar();
    recargar();
  });

  function recargarPorMinuto(activo) {
    clearInterval(reloj);
    reloj = activo
      ? setInterval(() => {
          if (doc.visibilityState === 'visible') recargar();
        }, CADA_MINUTO)
      : null;
  }

  const explicar = (...contenido) => contenedor.replaceChildren(el(doc, 'div', { class: 'avisos' }, contenido));

  function ofrecer(clave, error) {
    const boton = el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: activar }, 'Activar avisos con sonido');
    async function activar() {
      const mio = turno;
      boton.disabled = true;
      try {
        if ((await navegador.pedirPermiso()) === 'granted') await guardar(await navegador.suscribir(clave));
        if (mio === turno) await actualizar();
      } catch (err) {
        console.error('no se pudieron activar los avisos:', err);
        if (mio === turno) ofrecer(clave, 'No se pudieron activar los avisos. Probá de nuevo.');
      }
    }
    explicar(
      el(doc, 'p', {}, 'Enterate de cada pedido nuevo aunque tengas el panel cerrado.'),
      error && el(doc, 'p', { class: 'aviso-error', role: 'alert' }, error),
      boton
    );
  }

  const guardar = ({ endpoint, keys }) => api('/api/admin-avisos', { method: 'POST', body: { endpoint, keys } });

  async function actualizar() {
    const mio = ++turno;
    let activos = false;
    try {
      const { clave_publica: clave } = await api('/api/admin-avisos');
      if (mio !== turno) return;
      if (!clave) explicar('Los avisos con sonido todavía no están configurados. ', SIN_AVISOS);
      else if (navegador.faltaInstalar()) {
        explicar(
          'Para recibir avisos en el iPhone, abrí esta página en Safari, tocá Compartir y después "Agregar a inicio". ',
          'Entrá desde ese ícono y activalos. ',
          SIN_AVISOS
        );
      } else if (!navegador.soporta()) explicar('Este navegador no permite avisos. ', SIN_AVISOS);
      else if (navegador.permiso() === 'denied') {
        explicar('Los avisos están bloqueados en este navegador. Permitilos en los ajustes del sitio. ', SIN_AVISOS);
      } else {
        const suscripcion = navegador.permiso() === 'granted' ? await navegador.suscripcion() : null;
        if (mio !== turno) return;
        if (suscripcion) {
          // Se vuelve a guardar en cada ingreso: vale para la contraseña actual.
          await guardar(suscripcion);
          if (mio !== turno) return;
          contenedor.replaceChildren();
          activos = true;
        } else ofrecer(clave);
      }
    } catch (err) {
      if (mio !== turno) return;
      if (err.status !== 401) explicar('No pudimos comprobar los avisos. ', SIN_AVISOS);
    }
    recargarPorMinuto(!activos);
  }

  return {
    iniciar(donde) {
      contenedor = donde;
      return actualizar();
    },
    detener() {
      turno++;
      contenedor = null;
      recargarPorMinuto(false);
    },
    // Corta los avisos en este dispositivo, primero en el navegador para que no
    // dependa del servidor. Devuelve qué suscripción borrar allá, si había.
    async olvidar() {
      if (!navegador.soporta() || navegador.permiso() !== 'granted') return null;
      const suscripcion = await navegador.suscripcion();
      if (!suscripcion) return null;
      await navegador.desuscribir();
      return suscripcion.endpoint;
    },
  };
}
