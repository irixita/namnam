import { crearContador } from './contador.js';
import { estadoReparto } from './pedido-reglas.js';

// Acepta las dos formas de selección: {opcionId: cantidad} o [opcionId, ...].
export function describirOpciones(opciones, seleccion) {
  const cantidades = Array.isArray(seleccion)
    ? seleccion.reduce((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {})
    : seleccion;
  return opciones
    .filter((opcion) => cantidades[opcion.id] > 0)
    .map((opcion) => `${cantidades[opcion.id]} ${opcion.nombre}`)
    .join(', ');
}

// Se pone cuántas unidades de cada opción. onConfirm recibe {opcionId: cantidad}.
export function renderOpciones(rootEl, { producto, onConfirm }) {
  const doc = rootEl.ownerDocument;
  const cantidades = {};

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
    const sobran =
      conLimite &&
      !estadoReparto({ cantidad: total, maxOpciones: producto.maxOpciones, repartoOpciones: 'conjunto', seleccion: elegidas }).completo;
    resumen.textContent = sobran ? limite : `Poné cuántas querés de cada una.${conLimite ? ` ${limite}` : ''}`;
    resumen.classList.toggle('opciones-resumen--error', sobran);
    confirm.textContent = total ? `Agregar ${total} al pedido` : 'Agregar al pedido';
    confirm.disabled = total === 0 || sobran;
  }

  const grupo = doc.createElement('div');
  grupo.className = 'opciones-grupo';
  for (const opcion of producto.opciones) {
    const fila = doc.createElement('div');
    fila.className = 'opciones-fila';
    fila.setAttribute('data-opcion-id', String(opcion.id));
    const nombre = doc.createElement('span');
    nombre.textContent = opcion.nombre;
    const { nodo } = crearContador(doc, {
      cantidad: 0,
      nombre: opcion.nombre,
      alCambiar: (n) => {
        cantidades[opcion.id] = n;
        actualizar();
      },
    });
    fila.append(nombre, nodo);
    grupo.appendChild(fila);
  }

  confirm.addEventListener('click', () => onConfirm(seleccion()));
  rootEl.replaceChildren(resumen, grupo, confirm);
  actualizar();
}
