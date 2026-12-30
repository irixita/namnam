import { crearIcono } from '../contador.js';

const FLECHA = 'M15 5l-7 7 7 7';

// Crea un elemento. Los textos van siempre como texto (nunca como HTML):
// el panel muestra datos que escriben los clientes.
export function el(doc, etiqueta, atributos = {}, ...hijos) {
  const nodo = doc.createElement(etiqueta);
  for (const [clave, valor] of Object.entries(atributos)) {
    if (valor == null || valor === false) continue;
    if (clave.startsWith('on')) nodo.addEventListener(clave.slice(2), valor);
    else nodo.setAttribute(clave, valor === true ? '' : valor);
  }
  nodo.append(...hijos.flat().filter((h) => h != null && h !== false));
  return nodo;
}

// Un botón que prende y apaga algo, con la etiqueta que se ve cuando está
// prendido. `guardar` recibe el valor nuevo; si falla, todo queda como estaba.
export function interruptor(doc, { activo, etiqueta, clase, textos: [prender, apagar], guardar }) {
  const marca = el(doc, 'span', { class: `marca ${clase}` }, etiqueta);
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const boton = el(doc, 'button', { type: 'button', class: 'boton-chico', onclick: alternar });
  function dibujar() {
    marca.hidden = !activo;
    boton.textContent = activo ? apagar : prender;
  }
  async function alternar() {
    boton.disabled = true;
    error.textContent = '';
    try {
      await guardar(!activo);
      activo = !activo;
      dibujar();
    } catch (err) {
      error.textContent = err.message;
    }
    boton.disabled = false;
  }
  dibujar();
  return { marca, error, boton };
}

export const campo = (doc, texto, control, atributos = {}) => el(doc, 'label', { class: 'campo', ...atributos }, el(doc, 'span', {}, texto), control);

// opciones: [[valor, texto], ...]
export const lista = (doc, nombre, opciones, elegida) =>
  el(doc, 'select', { name: nombre }, opciones.map(([valor, texto]) => el(doc, 'option', { value: valor, selected: valor === elegida }, texto)));

// Un formulario que ocupa la vista. Marcado en uso: un pedido nuevo no lo borra.
// `puedeSalir`, si viene, pregunta antes de perder lo escrito.
export function pantalla(doc, titulo, alVolver, ...hijos) {
  const nodo = el(
    doc,
    'div',
    { class: 'pantalla', 'data-en-uso': true },
    el(
      doc,
      'div',
      { class: 'pantalla__titulo' },
      el(doc, 'button', { type: 'button', class: 'boton-icono', 'aria-label': 'Volver', 'data-volver': true, onclick: () => nodo.puedeSalir() && alVolver() }, crearIcono(doc, FLECHA)),
      el(doc, 'h2', { tabindex: '-1' }, titulo)
    ),
    ...hijos.filter(Boolean)
  );
  nodo.puedeSalir = () => true;
  return nodo;
}
