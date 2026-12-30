import { el, pantalla } from './dom.js';

const RUTA = '/api/admin-copias';
const cuando = (fecha) =>
  new Date(fecha).toLocaleString('es-AR', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires',
  });
const cuantos = (n) => (n === 1 ? '1 producto' : `${n} productos`);

// Guarda cómo están los productos y permite volver a como estaban.
export function renderCopias(doc, { copias, api, cambiar, volver }) {
  const boton = (texto, clase, onclick) => el(doc, 'button', { type: 'button', class: clase, onclick }, texto);
  const aviso = el(doc, 'p', { class: 'aviso', role: 'status', hidden: true });
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const lista = el(doc, 'div', {});

  // Con todo bloqueado mientras tanto: de a una.
  async function hacer(accion) {
    const botones = [...nodo.querySelectorAll('button')];
    for (const b of botones) b.disabled = true;
    error.textContent = '';
    try {
      await accion();
    } catch (err) {
      error.textContent = err.message;
    }
    for (const b of botones) b.disabled = false;
  }

  const guardar = () =>
    hacer(async () => {
      await cambiar(RUTA, undefined, 'POST');
      aviso.hidden = false;
      aviso.textContent = 'Copia guardada.';
      ({ copias } = await api(RUTA));
      dibujar();
    });

  function volverA(copia) {
    const pregunta = `¿Volver a la copia del ${cuando(copia.creado_en)}? Tus productos quedan como en ese momento: nombres, precios, fotos, sabores y stock. Lo que agregaste después se saca. Antes se guarda una copia de cómo están ahora.`;
    if (!doc.defaultView.confirm(pregunta)) return;
    hacer(async () => {
      await cambiar(`${RUTA}?volver=${copia.id}`, undefined, 'POST');
      await volver(`Listo: tus productos quedaron como en la copia del ${cuando(copia.creado_en)}.`);
    });
  }

  function dibujar() {
    lista.replaceChildren(
      copias.length
        ? el(
            doc,
            'ul',
            { class: 'filas' },
            copias.map((c) =>
              el(
                doc,
                'li',
                { class: 'copia', 'data-copia': c.id },
                el(
                  doc,
                  'div',
                  {},
                  el(doc, 'strong', {}, cuando(c.creado_en)),
                  el(doc, 'p', { class: 'ayuda' }, cuantos(c.cantidad), c.automatica && ' · Automática, antes de volver a otra copia')
                ),
                boton('Volver a esta copia', 'boton-chico', () => volverA(c))
              )
            )
          )
        : el(doc, 'p', { class: 'vacio' }, 'Todavía no hay copias.')
    );
  }

  dibujar();
  const nodo = pantalla(
    doc,
    'Copias de tus productos',
    () => volver(),
    el(doc, 'p', { class: 'ayuda' }, 'Una copia guarda todos los productos con sus precios, fotos y sabores. Si algo sale mal, podés volver a como estaban.'),
    el(doc, 'div', { class: 'copias__guardar' }, boton('Guardar una copia ahora', 'boton-principal', guardar), aviso, error),
    lista
  );
  return nodo;
}
