// En iPhone y iPad la página no puede abrir el cartel de instalar: se hace a
// mano desde Compartir. Un iPad se presenta como una Mac con pantalla táctil.
const esIphone = ({ userAgent, maxTouchPoints }) =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

export const faltaInstalarEnIphone = (window) =>
  esIphone(window.navigator) && !window.matchMedia('(display-mode: standalone)').matches;

// Hay que crearlo al abrir la página: el navegador avisa una sola vez que se
// puede instalar.
export function crearInstalador(window) {
  const oyentes = [];
  let oferta = null;
  const cambiar = (nueva) => {
    oferta = nueva;
    oyentes.forEach((fn) => fn());
  };
  window.addEventListener('beforeinstallprompt', (evento) => {
    evento.preventDefault();
    cambiar(evento);
  });
  window.addEventListener('appinstalled', () => cambiar(null));

  const comoApp = () => window.matchMedia('(display-mode: standalone)').matches;
  return {
    comoApp,
    // 'boton', 'pasos' (iPhone) o null si no se puede o ya está instalada.
    modo: () => {
      if (comoApp()) return null;
      if (faltaInstalarEnIphone(window)) return 'pasos';
      return oferta ? 'boton' : null;
    },
    // Cada oferta sirve una sola vez, acepte o no.
    instalar: () => {
      const { prompt } = oferta;
      const abrir = prompt.bind(oferta);
      cambiar(null);
      return abrir();
    },
    alCambiar: (fn) => oyentes.push(fn),
  };
}

export function renderInstalar(contenedor, instalador, { texto, pasos, clase = 'boton-instalar' }) {
  const doc = contenedor.ownerDocument;
  contenedor.setAttribute('data-instalar', '');
  function dibujar() {
    contenedor.replaceChildren();
    const modo = instalador.modo();
    if (!modo) return;
    const boton = doc.createElement('button');
    boton.type = 'button';
    boton.className = clase;
    boton.textContent = texto;
    boton.addEventListener('click', () => {
      if (modo === 'boton') {
        instalador.instalar();
        return;
      }
      const p = doc.createElement('p');
      p.setAttribute('role', 'status');
      p.textContent = pasos;
      contenedor.replaceChildren(p);
    });
    contenedor.append(boton);
  }
  instalador.alCambiar(dibujar);
  dibujar();
}
