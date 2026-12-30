import { crearContador } from './contador.js';

// Acepta las dos formas de selección: {opcionId: cantidad} o [opcionId, ...].
export function describirOpciones(opciones, seleccion) {
  const cantidades = Array.isArray(seleccion)
    ? seleccion.reduce((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {})
    : seleccion;
  return opciones
    .filter((opcion) => cantidades[opcion.id] > 0)
    .map((opcion) => `${cantidades[opcion.id]} ${opcion.nombre}`)
    .join(' + '); // hay sabores con coma en el nombre
}

// Se pone cuántas unidades de cada opción; en una promo, justo las que trae.
// onConfirm recibe {opcionId: cantidad}.
export function renderOpciones(rootEl, { producto, onConfirm }) {
  const doc = rootEl.ownerDocument;
  const cantidades = {};
  const { unidades } = producto;
  const completar = [];

  const resumen = doc.createElement('p');
  resumen.className = 'opciones-resumen';
  resumen.setAttribute('data-resumen', '');
  resumen.setAttribute('role', 'status');

  const confirm = doc.createElement('button');
  confirm.className = 'boton-principal';
  confirm.setAttribute('data-confirm', '');

  // Si cada unidad es de una sola opción, no hay nada que combinar.
  const conLimite = producto.repartoOpciones !== 'independiente' && producto.maxOpciones < producto.opciones.length;
  const limite = `Podés combinar hasta ${producto.maxOpciones} ${producto.maxOpciones === 1 ? 'opción' : 'opciones'}.`;

  const seleccion = () => Object.fromEntries(Object.entries(cantidades).filter(([, n]) => n > 0));

  function actualizar() {
    const elegidas = seleccion();
    const total = Object.values(elegidas).reduce((a, b) => a + b, 0);
    const pasaLimite = conLimite && Object.keys(elegidas).length > producto.maxOpciones;
    const faltan = unidades ? unidades - total : 0;
    let consigna = unidades ? `Repartí las ${unidades} unidades entre los sabores que quieras.` : 'Poné cuántas querés de cada una.';
    if (total && faltan) consigna = faltan > 0 ? `Falta${faltan > 1 ? 'n' : ''} ${faltan} de ${unidades}.` : `Sobra${faltan < -1 ? 'n' : ''} ${-faltan}: son ${unidades}.`;
    else if (total && unidades) consigna = `Listo, ya están las ${unidades}.`;
    resumen.textContent = pasaLimite ? limite : `${consigna}${conLimite && !(total && unidades) ? ` ${limite}` : ''}`;
    resumen.classList.toggle('opciones-resumen--error', pasaLimite || faltan < 0);
    confirm.textContent = total && !unidades ? `Agregar ${total} al pedido` : 'Agregar al pedido';
    confirm.disabled = total === 0 || pasaLimite || faltan !== 0;
    for (const boton of completar) boton.disabled = faltan <= 0;
  }

  const grupo = doc.createElement('div');
  grupo.className = 'opciones-grupo';
  for (const opcion of producto.opciones) {
    const fila = doc.createElement('div');
    fila.className = 'opciones-fila';
    fila.setAttribute('data-opcion-id', String(opcion.id));
    const nombre = doc.createElement('span');
    nombre.textContent = opcion.nombre;
    const { nodo, poner } = crearContador(doc, {
      cantidad: 0,
      nombre: opcion.nombre,
      alCambiar: (n) => {
        cantidades[opcion.id] = n;
        actualizar();
      },
    });
    if (unidades) {
      const boton = doc.createElement('button');
      boton.type = 'button';
      boton.className = 'opciones-completar';
      boton.setAttribute('data-completar', '');
      boton.setAttribute('aria-label', `Completar con ${opcion.nombre}`);
      boton.textContent = 'Completar';
      boton.addEventListener('click', () => {
        const total = Object.values(cantidades).reduce((a, b) => a + b, 0);
        cantidades[opcion.id] = (cantidades[opcion.id] ?? 0) + unidades - total;
        poner(cantidades[opcion.id]);
        actualizar();
      });
      completar.push(boton);
      nombre.append(boton);
    }
    fila.append(nombre, nodo);
    grupo.appendChild(fila);
  }

  confirm.addEventListener('click', () => onConfirm(seleccion()));
  rootEl.replaceChildren(resumen, grupo, confirm);
  actualizar();
}
