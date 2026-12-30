const MAXIMO = 9999;

// − cantidad +, con la cantidad también para escribir. Avisa en cada cambio.
export function crearContador(doc, { cantidad, nombre, alCambiar }) {
  let actual = cantidad;

  const input = doc.createElement('input');
  input.className = 'contador__valor';
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', `Cantidad de ${nombre}`);
  input.value = String(actual);

  // Sin tocar lo que se está escribiendo si ya vale eso.
  const poner = (n) => {
    actual = n;
    if (input.value === '' || Number(input.value) !== n) input.value = String(n);
  };
  const cambiar = (n) => {
    if (n === actual) return;
    poner(n);
    alCambiar(n);
  };

  function boton(texto, marca, etiqueta, paso) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'contador__boton';
    b.setAttribute(marca, '');
    b.setAttribute('aria-label', etiqueta);
    b.textContent = texto;
    b.addEventListener('click', () => cambiar(Math.min(MAXIMO, Math.max(0, actual + paso))));
    return b;
  }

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

  const nodo = doc.createElement('div');
  nodo.className = 'contador';
  nodo.append(boton('−', 'data-menos', `Uno menos de ${nombre}`, -1), input, boton('+', 'data-mas', `Uno más de ${nombre}`, 1));
  return { nodo, poner };
}
