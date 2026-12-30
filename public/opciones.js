import { estadoReparto } from './pedido-reglas.js';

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
    minus.textContent = '-';
    minus.setAttribute('data-opcion-minus', '');
    minus.setAttribute('data-opcion-id', String(opcion.id));
    minus.addEventListener('click', () => {
      if ((counts[opcion.id] ?? 0) > 0) counts[opcion.id]--;
      refrescar();
      onChange();
    });

    const count = doc.createElement('span');
    count.setAttribute('data-opcion-count', '');
    count.setAttribute('data-opcion-id', String(opcion.id));
    count.textContent = '0';
    spans[opcion.id] = count;

    const plus = doc.createElement('button');
    plus.textContent = '+';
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

    fila.append(nombre, minus, count, plus);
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
  resumen.setAttribute('data-resumen', '');

  const confirm = doc.createElement('button');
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
    resumen.textContent = `${estado.asignado}/${cantidad}`;
    confirm.disabled = !estado.completo;
  }

  rootEl.appendChild(resumen);

  if (independiente) {
    for (let i = 0; i < cantidad; i++) {
      const contenedor = doc.createElement('div');
      contenedor.setAttribute('data-unidad', String(i));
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
