const MAXIMO = 9999;

// − valor +. En cero, el − queda apagado.
export function armarContador(doc, { nombre, valor, alRestar, alSumar }) {
  const boton = (texto, marca, etiqueta, alTocar) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'contador__boton';
    b.setAttribute(marca, '');
    b.setAttribute('aria-label', etiqueta);
    b.textContent = texto;
    b.addEventListener('click', alTocar);
    return b;
  };
  valor.classList.add('contador__valor');
  const nodo = doc.createElement('div');
  nodo.className = 'contador';
  nodo.append(boton('−', 'data-menos', `Uno menos de ${nombre}`, alRestar), valor, boton('+', 'data-mas', `Uno más de ${nombre}`, alSumar));
  return { nodo, marcar: (n) => nodo.classList.toggle('contador--cero', n === 0) };
}

export const TACHO = 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5';

// Un dibujo de línea; el nombre lo pone el botón que lo lleva.
export function crearIcono(doc, trazo) {
  const SVG = 'http://www.w3.org/2000/svg';
  const dibujo = doc.createElementNS(SVG, 'svg');
  dibujo.setAttribute('class', 'icono');
  dibujo.setAttribute('viewBox', '0 0 24 24');
  dibujo.setAttribute('aria-hidden', 'true');
  const linea = doc.createElementNS(SVG, 'path');
  linea.setAttribute('d', trazo);
  dibujo.append(linea);
  return dibujo;
}

export function crearTacho(doc, etiqueta, alTocar) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.className = 'boton-tacho';
  b.setAttribute('aria-label', etiqueta);
  b.append(crearIcono(doc, TACHO));
  b.addEventListener('click', alTocar);
  return b;
}

// Con la cantidad también para escribir. Avisa en cada cambio.
export function crearContador(doc, { cantidad, nombre, alCambiar }) {
  let actual = cantidad;

  const input = doc.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', `Cantidad de ${nombre}`);
  input.value = String(actual);

  // Sin tocar lo que se está escribiendo si ya vale eso.
  const poner = (n) => {
    actual = n;
    if (input.value === '' || Number(input.value) !== n) input.value = String(n);
    marcar(n);
  };
  const cambiar = (n) => {
    if (n === actual) return;
    poner(n);
    alCambiar(n);
  };

  const mover = (paso) => () => cambiar(Math.min(MAXIMO, Math.max(0, actual + paso)));
  const { nodo, marcar } = armarContador(doc, { nombre, valor: input, alRestar: mover(-1), alSumar: mover(1) });
  marcar(actual);

  // Tocar el número lo selecciona: lo que se escribe lo reemplaza.
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 4);
    // Vacío o en cero puede ser un número a medio escribir.
    if (Number(input.value) > 0) cambiar(Number(input.value));
  });
  input.addEventListener('change', () => {
    const n = Number(input.value);
    input.value = String(n);
    cambiar(n);
  });

  return { nodo, poner };
}
