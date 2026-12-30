import { crearContador } from './contador.js';

// Lo elegido en un texto. Los sabores van con " + " porque algunos tienen coma
// en el nombre; en un combo, cada parte dice qué es.
export function textoOpciones(elegidas) {
  const partes = [...new Set(elegidas.map((o) => o.parte))];
  return partes
    .map((parte) => {
      const suyas = elegidas.filter((o) => o.parte === parte);
      return (parte ? `${parte}: ` : '') + suyas.map((o) => `${o.cantidad} ${o.nombre}`).join(' + ');
    })
    .join(' · ');
}
export const porRenglones = (texto) => texto.replaceAll(' · ', '\n');

// Acepta las dos formas de selección: {opcionId: cantidad} o [opcionId, ...].
export function describirOpciones(opciones, seleccion) {
  const cantidades = Array.isArray(seleccion)
    ? seleccion.reduce((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {})
    : seleccion;
  return textoOpciones(opciones.filter((o) => cantidades[o.id] > 0).map((o) => ({ ...o, cantidad: cantidades[o.id] })));
}

// Se pone cuántas unidades de cada opción; en una promo, justo las que
// trae; en un combo, justo las de cada parte. onConfirm recibe {opcionId: cantidad}.
export function renderOpciones(rootEl, { producto, onConfirm }) {
  const doc = rootEl.ownerDocument;
  const cantidades = {};
  const { unidades, partes } = producto;
  const grupos = partes
    ? partes.map((parte) => ({ ...parte, opciones: producto.opciones.filter((o) => o.parte === parte.nombre) }))
    : [{ unidades, opciones: producto.opciones }];
  const alActualizar = [];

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

  const totalDe = (opciones) => opciones.reduce((total, o) => total + (cantidades[o.id] ?? 0), 0);
  const faltanEn = (grupo) => (grupo.unidades ? grupo.unidades - totalDe(grupo.opciones) : 0);

  function consigna(total) {
    if (partes) {
      const pendientes = grupos.filter(faltanEn).map((g) => g.nombre);
      return pendientes.length ? `Falta completar: ${pendientes.join(', ')}.` : 'Listo, ya está todo elegido.';
    }
    const faltan = faltanEn(grupos[0]);
    if (total && faltan > 0) return `Falta${faltan > 1 ? 'n' : ''} ${faltan} de ${unidades}.`;
    if (total && faltan < 0) return `Sobra${faltan < -1 ? 'n' : ''} ${-faltan}: son ${unidades}.`;
    if (total && unidades) return `Listo, ya están las ${unidades}.`;
    return unidades ? `Repartí las ${unidades} unidades entre los sabores que quieras.` : 'Poné cuántas querés de cada una.';
  }

  function actualizar() {
    const total = totalDe(producto.opciones);
    const pasaLimite = conLimite && Object.keys(seleccion()).length > producto.maxOpciones;
    resumen.textContent = pasaLimite ? limite : `${consigna(total)}${conLimite && !(total && unidades) ? ` ${limite}` : ''}`;
    resumen.classList.toggle('opciones-resumen--error', pasaLimite || grupos.some((g) => faltanEn(g) < 0));
    confirm.textContent = total && !unidades ? `Agregar ${total} al pedido` : 'Agregar al pedido';
    confirm.disabled = total === 0 || pasaLimite || grupos.some((g) => faltanEn(g) !== 0);
    for (const refrescar of alActualizar) refrescar();
  }

  function tituloDeParte(grupo) {
    const titulo = doc.createElement('h3');
    titulo.className = 'opciones-parte';
    const estado = doc.createElement('span');
    estado.setAttribute('data-estado', '');
    titulo.append(grupo.nombre, estado);
    alActualizar.push(() => {
      const faltan = faltanEn(grupo);
      estado.textContent = `${grupo.unidades - faltan} de ${grupo.unidades}`;
      estado.classList.toggle('opciones-parte--lista', faltan === 0);
      estado.classList.toggle('opciones-parte--sobra', faltan < 0);
    });
    return titulo;
  }

  function botonCompletar(grupo, opcion, poner) {
    const boton = doc.createElement('button');
    boton.type = 'button';
    boton.className = 'opciones-completar';
    boton.setAttribute('data-completar', '');
    boton.setAttribute('aria-label', `Completar ${partes ? `${grupo.nombre} ` : ''}con ${opcion.nombre}`);
    boton.textContent = 'Completar';
    boton.addEventListener('click', () => {
      cantidades[opcion.id] = (cantidades[opcion.id] ?? 0) + faltanEn(grupo);
      poner(cantidades[opcion.id]);
      actualizar();
    });
    alActualizar.push(() => {
      boton.disabled = faltanEn(grupo) <= 0;
    });
    return boton;
  }

  function filaDeOpcion(grupo, opcion) {
    const fila = doc.createElement('div');
    fila.className = 'opciones-fila';
    fila.setAttribute('data-opcion-id', String(opcion.id));
    const nombre = doc.createElement('span');
    nombre.textContent = opcion.nombre;
    fila.append(nombre);
    // Con una sola opción en la parte no hay nada que elegir.
    if (partes && grupo.opciones.length === 1) {
      cantidades[opcion.id] = grupo.unidades;
      return fila;
    }
    const { nodo, poner } = crearContador(doc, {
      cantidad: 0,
      nombre: partes ? `${opcion.nombre}, ${grupo.nombre}` : opcion.nombre,
      alCambiar: (n) => {
        cantidades[opcion.id] = n;
        actualizar();
      },
    });
    if (unidades) nombre.append(botonCompletar(grupo, opcion, poner));
    fila.append(nodo);
    return fila;
  }

  const contenido = grupos.map((grupo) => {
    const nodo = doc.createElement('div');
    nodo.className = 'opciones-grupo';
    if (partes) {
      nodo.setAttribute('data-parte', '');
      nodo.append(tituloDeParte(grupo));
    }
    nodo.append(...grupo.opciones.map((opcion) => filaDeOpcion(grupo, opcion)));
    return nodo;
  });

  confirm.addEventListener('click', () => onConfirm(seleccion()));
  if (partes) {
    // La lista es larga: lo que falta y el botón quedan siempre a la vista.
    const pie = doc.createElement('div');
    pie.className = 'opciones-pie';
    pie.append(resumen, confirm);
    rootEl.replaceChildren(...contenido, pie);
  } else rootEl.replaceChildren(resumen, ...contenido, confirm);
  actualizar();
}
