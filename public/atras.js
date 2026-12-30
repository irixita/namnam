// El botón "atrás" del celular (o su gesto) cierra lo último que se abrió, en
// lugar de sacar a la persona de la app. Cada cosa abierta tiene su lugar en el
// historial del navegador.
const porVentana = new WeakMap();

function crear(ventana) {
  const { history } = ventana;
  const capas = [];
  let lugar = history.state?.atras ?? 0;
  let moviendo = false;

  function mover(pasos) {
    moviendo = true;
    history.go(pasos);
  }

  function igualar() {
    if (moviendo) return; // Al llegar se vuelve a fijar.
    while (lugar < capas.length) history.pushState({ atras: ++lugar }, '');
    if (lugar > capas.length) mover(capas.length - lugar);
  }

  ventana.addEventListener('popstate', (evento) => {
    lugar = evento.state?.atras ?? 0;
    if (moviendo) {
      moviendo = false;
      igualar();
      return;
    }
    while (capas.length > lugar) {
      const capa = capas.at(-1);
      if (capa.cerrar() === false) {
        // No se quiso cerrar: vuelve a su lugar, que sigue adelante.
        mover(capas.length - lugar);
        return;
      }
      if (capas.includes(capa)) capas.splice(capas.indexOf(capa), 1);
    }
    igualar();
  });

  // Quedó de antes de recargar la página: ya no hay nada abierto ahí.
  igualar();

  return (cerrar) => {
    const capa = { cerrar };
    capas.push(capa);
    igualar();
    return () => {
      const i = capas.indexOf(capa);
      if (i === -1) return;
      capas.splice(i, 1);
      // Suele abrirse otra cosa enseguida: así aprovecha el mismo lugar.
      ventana.setTimeout(igualar, 0);
    };
  };
}

// Al cargar la página. Sin esto, si se recargó con algo abierto, los primeros
// "atrás" no harían nada.
export function prepararAtras(ventana) {
  if (!porVentana.has(ventana)) porVentana.set(ventana, crear(ventana));
  return porVentana.get(ventana);
}

// Avisa que se abrió algo. `cerrar` lo cierra, y devuelve false si no se pudo.
// Devuelve lo que hay que llamar cuando se cierra de otra forma.
export const alVolverAtras = (ventana, cerrar) => prepararAtras(ventana)(cerrar);
