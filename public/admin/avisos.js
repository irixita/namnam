import { faltaInstalarEnIphone } from '../instalar.js';
import { el } from './dom.js';

const CADA_MINUTO = 60000;
const DEMORA_MAXIMA = 3000;
const SIN_AVISOS = 'Mientras tanto, la lista se actualiza sola cada minuto si la tenés abierta.';

// Todo lo que depende del navegador real, separado para poder probar el resto.
export function crearNavegador(window) {
  const { navigator, Notification, document } = window;
  const registro = () => navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' });

  return {
    soporta: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    // En iPhone y iPad los avisos solo existen si el panel está en la pantalla de inicio.
    faltaInstalar: () => faltaInstalarEnIphone(window),
    permiso: () => Notification.permission,
    pedirPermiso: () => Notification.requestPermission(),
    // Hasta el primer toque, el navegador no deja sonar a una página recién abierta.
    sonidoHabilitado: () => navigator.userActivation?.hasBeenActive ?? true,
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
      navigator.serviceWorker?.addEventListener('message', (e) => e.data?.tipo === 'pedido-nuevo' && fn(e.data.suena)),
    // También con la pantalla bloqueada: el sonido de la notificación depende
    // de cada teléfono, y este no. Ahí repite, porque nadie está mirando.
    sonar: async () => {
      const llego = Date.now();
      // Uno nuevo cada vez: después de un rato en segundo plano puede quedar mudo.
      const audio = new window.AudioContext();
      await audio.resume();
      // Sin un toque previo, el navegador recién libera el audio más tarde.
      if (Date.now() - llego > DEMORA_MAXIMA) return audio.close();
      const veces = document.visibilityState === 'visible' ? 1 : 3;
      for (let i = 0; i < veces * 4; i++) {
        const inicio = audio.currentTime + i * 0.22 + Math.floor(i / 4) * 0.5;
        const tono = audio.createOscillator();
        const volumen = audio.createGain();
        tono.frequency.value = i % 2 ? 1175 : 880;
        volumen.gain.setValueAtTime(0.4, inicio);
        volumen.gain.exponentialRampToValueAtTime(0.001, inicio + 0.2);
        tono.connect(volumen).connect(audio.destination);
        tono.start(inicio);
        tono.stop(inicio + 0.2);
        if (i === veces * 4 - 1) tono.onended = () => audio.close();
      }
    },
  };
}

// Mantiene el cartel de avisos y, si no se pueden activar, la recarga por minuto.
export function crearAvisos({ doc, navegador, api, recargar }) {
  let contenedor = null;
  let reloj = null;
  let turno = 0;

  navegador.alLlegarAviso((suena) => {
    if (!contenedor) return;
    if (suena) sonar();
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

  const sonar = () => navegador.sonar().catch((err) => console.error('no se pudo hacer sonar el aviso:', err));

  // Con los avisos activos queda una línea para probar que se escuchan.
  function mostrarActivos() {
    const falta = !navegador.sonidoHabilitado();
    const texto = el(doc, 'span', { role: 'status' }, falta ? 'Tocá la pantalla para que suenen los pedidos.' : 'Avisos activados.');
    if (falta) doc.addEventListener('click', () => (texto.textContent = 'Avisos activados.'), { once: true, capture: true });
    const probar = () => {
      sonar();
      texto.textContent = '¿No se escuchó? Subí el volumen multimedia.';
    };
    const boton = el(doc, 'button', { type: 'button', class: 'boton-enlace', onclick: probar }, 'Probar sonido');
    contenedor.replaceChildren(el(doc, 'div', { class: 'avisos-activos' }, texto, boton));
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
          mostrarActivos();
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
