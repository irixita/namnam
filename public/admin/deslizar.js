// Pasar de una pestaña a la de al lado deslizando, como en un carrusel: la
// pantalla sigue al dedo y, si no alcanza, vuelve a su lugar.
const DECIDE = 10;
// En los bordes empieza el gesto de "atrás" del celular.
const BORDE = 24;
const RAPIDO = 300;

// `mueve` devuelve lo que sigue al dedo, o null si ahora no se puede.
// `hay` y `alPasar` reciben 1 (la que sigue) o -1 (la anterior).
export function crearDeslizar(doc, { mueve, hay, alPasar }) {
  const ventana = doc.defaultView;
  let gesto = null;

  function soltar(vuelve) {
    const { nodo, sigue } = gesto;
    gesto = null;
    if (!sigue) return;
    nodo.style.transition = vuelve ? 'transform 0.2s ease-out' : '';
    nodo.style.transform = '';
  }

  doc.addEventListener('touchstart', (evento) => {
    if (gesto) soltar(true); // Un segundo dedo: es otra cosa.
    const { clientX: x, clientY: y } = evento.touches[0];
    if (evento.touches.length > 1 || x < BORDE || x > ventana.innerWidth - BORDE) return;
    const nodo = evento.target.closest('input, select, textarea') ? null : mueve();
    if (nodo) gesto = { nodo, x, y, dx: 0, sigue: false, desde: Date.now() };
  }, { passive: true });

  doc.addEventListener(
    'touchmove',
    (evento) => {
      if (!gesto) return;
      const dx = evento.touches[0].clientX - gesto.x;
      const dy = evento.touches[0].clientY - gesto.y;
      if (!gesto.sigue) {
        if (Math.hypot(dx, dy) < DECIDE) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.5) {
          gesto = null; // Está bajando por la lista.
          return;
        }
        gesto.sigue = true;
        gesto.nodo.style.transition = '';
      }
      if (evento.cancelable) evento.preventDefault();
      gesto.dx = dx;
      // Donde no hay más pestañas se resiste.
      gesto.nodo.style.transform = `translateX(${hay(dx < 0 ? 1 : -1) ? dx : dx / 5}px)`;
    },
    { passive: false }
  );

  doc.addEventListener('touchend', () => {
    if (!gesto) return;
    const { sigue, dx, desde } = gesto;
    const hacia = dx < 0 ? 1 : -1;
    const alcanza = Math.abs(dx) > (Date.now() - desde < RAPIDO ? 40 : ventana.innerWidth / 4);
    const pasa = sigue && alcanza && hay(hacia);
    soltar(!pasa);
    if (pasa) alPasar(hacia);
  });
  doc.addEventListener('touchcancel', () => gesto && soltar(true));
}
