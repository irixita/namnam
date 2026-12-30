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

function crearGrupo(doc, producto, counts, onChange, { exclusivo }) {
  const grupo = doc.createElement('div');
  grupo.className = 'opciones-grupo';

  const spans = {};

  for (const opcion of producto.opciones) {
    const fila = doc.createElement('div');
    fila.className = 'opciones-fila';
    fila.setAttribute('data-opcion', String(opcion.id));

    const nombre = doc.createElement('span');
    nombre.textContent = opcion.nombre;

    const minus = doc.createElement('button');
    minus.textContent = '−';
    minus.className = 'contador__boton';
    minus.setAttribute('aria-label', `Quitar ${opcion.nombre}`);
    minus.setAttribute('data-opcion-minus', '');
    minus.setAttribute('data-opcion-id', String(opcion.id));
    minus.addEventListener('click', () => {
      if ((counts[opcion.id] ?? 0) > 0) counts[opcion.id]--;
      refrescar();
      onChange();
    });

    const count = doc.createElement('span');
    count.className = 'contador__valor';
    count.setAttribute('data-opcion-count', '');
    count.setAttribute('data-opcion-id', String(opcion.id));
    count.textContent = '0';
    spans[opcion.id] = count;

    const plus = doc.createElement('button');
    plus.textContent = '+';
    plus.className = 'contador__boton';
    plus.setAttribute('aria-label', `Agregar ${opcion.nombre}`);
    plus.setAttribute('data-opcion-plus', '');
    plus.setAttribute('data-opcion-id', String(opcion.id));
    plus.addEventListener('click', () => {
      if (exclusivo) {
        for (const otro of producto.opciones) counts[otro.id] = 0;
        counts[opcion.id] = 1;
      } else {
        counts[opcion.id] = (counts[opcion.id] ?? 0) + 1;
      }
      refrescar();
      onChange();
    });

    const contador = doc.createElement('div');
    contador.className = 'contador';
    contador.append(minus, count, plus);
    fila.append(nombre, contador);
    grupo.appendChild(fila);
  }

  function refrescar() {
    for (const opcion of producto.opciones) {
      spans[opcion.id].textContent = String(counts[opcion.id] ?? 0);
    }
  }

  return grupo;
}

export function renderOpciones(rootEl, { producto, cantidad, onConfirm }) {
  const doc = rootEl.ownerDocument;
  rootEl.innerHTML = '';

  const resumen = doc.createElement('p');
  resumen.className = 'opciones-resumen';
  resumen.setAttribute('data-resumen', '');
  resumen.setAttribute('role', 'status');

  const confirm = doc.createElement('button');
  confirm.className = 'boton-principal';
  confirm.textContent = 'Agregar al pedido';
  confirm.setAttribute('data-confirm', '');
  confirm.disabled = true;

  const independiente = producto.repartoOpciones === 'independiente';
  const porUnidad = independiente ? Array.from({ length: cantidad }, () => ({})) : null;
  const counts = independiente ? null : {};

  function seleccion() {
    if (independiente) {
      return porUnidad.map((unidadCounts) => {
        const entry = Object.entries(unidadCounts).find(([, v]) => v > 0);
        return entry ? Number(entry[0]) : null;
      });
    }
    const out = {};
    for (const [opcionId, cant] of Object.entries(counts)) {
      if (cant > 0) out[opcionId] = cant;
    }
    return out;
  }

  function actualizar() {
    const estado = estadoReparto({
      cantidad,
      maxOpciones: producto.maxOpciones,
      repartoOpciones: producto.repartoOpciones,
      seleccion: seleccion(),
    });
    const sobranDistintas = !independiente && estado.distintosUsados > producto.maxOpciones;
    resumen.textContent = sobranDistintas
      ? `Podés combinar hasta ${producto.maxOpciones} ${producto.maxOpciones === 1 ? 'opción' : 'opciones'}.`
      : `Elegiste ${estado.asignado} de ${cantidad}`;
    confirm.disabled = !estado.completo;
  }

  rootEl.appendChild(resumen);

  if (independiente) {
    for (let i = 0; i < cantidad; i++) {
      const contenedor = doc.createElement('div');
      contenedor.setAttribute('data-unidad', String(i));
      if (cantidad > 1) {
        const titulo = doc.createElement('p');
        titulo.className = 'opciones-unidad';
        titulo.textContent = `Unidad ${i + 1}`;
        contenedor.appendChild(titulo);
      }
      contenedor.appendChild(crearGrupo(doc, producto, porUnidad[i], actualizar, { exclusivo: true }));
      rootEl.appendChild(contenedor);
    }
  } else {
    rootEl.appendChild(crearGrupo(doc, producto, counts, actualizar, { exclusivo: false }));
  }

  rootEl.appendChild(confirm);
  confirm.addEventListener('click', () => {
    if (confirm.disabled) return;
    onConfirm(seleccion());
  });

  actualizar();
}
