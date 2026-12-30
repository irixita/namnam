// Las fotos de un producto. Si son varias se pasan con el dedo o, en la compu,
// con las flechas. La que no carga se saltea; sin ninguna, va el nombre.
export function renderFotos(doc, { nombre, fotos = [] }) {
  const crear = (etiqueta, clase) => {
    const nodo = doc.createElement(etiqueta);
    nodo.className = clase;
    return nodo;
  };
  const cuadro = crear('div', 'card__foto');
  const tira = crear('div', 'fotos__tira');
  const puntos = crear('div', 'fotos__puntos');
  puntos.setAttribute('aria-hidden', 'true');

  const actual = () => Math.round(tira.scrollLeft / tira.clientWidth) || 0;
  const marcar = () => [...puntos.children].forEach((p, i) => (p.className = i === actual() ? 'activo' : ''));
  const flecha = (texto, paso, etiqueta) => {
    const boton = crear('button', `fotos__flecha fotos__flecha--${paso < 0 ? 'anterior' : 'siguiente'}`);
    boton.type = 'button';
    boton.textContent = texto;
    boton.setAttribute('aria-label', `${etiqueta} de ${nombre}`);
    boton.addEventListener('click', () => {
      const total = tira.children.length;
      tira.scrollLeft = ((actual() + paso + total) % total) * tira.clientWidth;
    });
    return boton;
  };
  const flechas = [flecha('‹', -1, 'Foto anterior'), flecha('›', 1, 'Foto siguiente')];
  tira.addEventListener('scroll', marcar);

  function acomodar() {
    const imagenes = [...tira.children];
    const total = imagenes.length;
    imagenes.forEach((img, i) => (img.alt = total > 1 ? `${nombre}, foto ${i + 1} de ${total}` : nombre));
    if (total > 1) {
      puntos.replaceChildren(...imagenes.map(() => doc.createElement('span')));
      marcar();
      return;
    }
    for (const nodo of [puntos, ...flechas]) nodo.remove();
    if (total) return;
    tira.remove();
    cuadro.setAttribute('data-picture-slot', '');
    cuadro.prepend(`Foto: ${nombre}`);
  }

  for (const url of fotos) {
    const img = doc.createElement('img');
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      acomodar();
    });
    img.src = url;
    tira.append(img);
  }
  cuadro.append(tira, puntos, ...flechas);
  acomodar();
  return cuadro;
}
