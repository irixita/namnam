import { campo, el } from './dom.js';

const mismo = (a, b) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');

// Una lista de sabores, talles o colores para agregar y quitar.
export function editorOpciones(doc, { opciones, alCambiar, alFallar }) {
  let actuales = [...opciones];
  const filas = el(doc, 'ul', { class: 'filas' });
  const nueva = el(doc, 'input', { name: 'opcion', autocomplete: 'off', maxlength: 60 });

  function dibujar() {
    filas.replaceChildren(
      ...actuales.map((o) =>
        el(
          doc,
          'li',
          {},
          o,
          el(
            doc,
            'button',
            {
              type: 'button',
              class: 'boton-chico boton-chico--quitar',
              'aria-label': `Quitar ${o}`,
              onclick: () => {
                actuales = actuales.filter((otra) => otra !== o);
                dibujar();
                nueva.focus();
              },
            },
            'Quitar'
          )
        )
      )
    );
    alCambiar?.();
  }

  // Devuelve si se pudo; con el campo vacío no hay nada que sumar.
  function sumar() {
    const texto = nueva.value.trim();
    alFallar('');
    if (!texto) return true;
    if (actuales.some((o) => mismo(o, texto))) {
      alFallar(`La opción "${texto}" ya está.`);
      return false;
    }
    actuales.push(texto);
    nueva.value = '';
    dibujar();
    return true;
  }
  function alSumar() {
    sumar();
    nueva.focus();
  }
  nueva.addEventListener('keydown', (evento) => {
    if (evento.key !== 'Enter') return;
    evento.preventDefault();
    alSumar();
  });

  dibujar();
  const agregar = el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: alSumar }, 'Agregar');
  return {
    nodos: [filas, el(doc, 'div', { class: 'sumar' }, campo(doc, 'Opción nueva', nueva), agregar)],
    valor: () => actuales,
    sumar,
  };
}

// Las partes de un combo: qué es cada una, cuántas trae y entre qué se elige.
export function editorPartes(doc, { partes, alFallar }) {
  const lista = el(doc, 'div', { class: 'partes' });
  let editores = [];

  const vacia = () => ({ nombre: '', unidades: '', opciones: [] });
  function agregar(parte = vacia()) {
    const nombre = el(doc, 'input', { name: 'parte_nombre', value: parte.nombre, autocomplete: 'off', maxlength: 40, placeholder: 'Ej.: Tartas' });
    const unidades = el(doc, 'input', { name: 'parte_unidades', value: parte.unidades, autocomplete: 'off', inputmode: 'numeric', maxlength: 4, placeholder: 'Ej.: 3' });
    const opciones = editorOpciones(doc, { opciones: parte.opciones, alFallar });
    const titulo = el(doc, 'h3', {});
    const nodo = el(
      doc,
      'div',
      { class: 'parte', 'data-parte': true, role: 'group' },
      el(
        doc,
        'div',
        { class: 'parte__titulo' },
        titulo,
        el(doc, 'button', { type: 'button', class: 'boton-chico boton-chico--quitar', 'data-quitar-parte': true, onclick: () => quitar(editor) }, 'Quitar parte')
      ),
      el(doc, 'div', { class: 'parte__datos' }, campo(doc, 'Qué trae', nombre), campo(doc, 'Cuántas', unidades)),
      ...opciones.nodos
    );
    const editor = { nodo, titulo, nombre, unidades, opciones };
    editores.push(editor);
    lista.append(nodo);
    numerar();
    return editor;
  }
  function numerar() {
    editores.forEach((e, i) => {
      e.titulo.textContent = `Parte ${i + 1}`;
      e.nodo.setAttribute('aria-label', `Parte ${i + 1}`);
    });
    otra.hidden = editores.length >= 10;
  }
  function quitar(editor) {
    editores = editores.filter((e) => e !== editor);
    editor.nodo.remove();
    numerar();
    otra.focus();
  }
  const otra = el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: () => agregar().nombre.focus() }, 'Agregar otra parte');

  for (const parte of partes) agregar(parte);
  while (editores.length < 2) agregar();

  return {
    nodos: [lista, otra],
    sumar: () => editores.every((e) => e.opciones.sumar()),
    // Lanza un error con el texto para mostrar si a alguna le falta algo.
    valor() {
      if (editores.length < 2) throw new Error('Un combo lleva por lo menos 2 partes.');
      return editores.map((e, i) => {
        const nombre = e.nombre.value.trim();
        const unidades = Number(e.unidades.value.trim());
        if (!nombre) throw new Error(`Falta qué trae la parte ${i + 1}.`);
        if (!(Number.isInteger(unidades) && unidades > 0 && unidades <= 1000)) throw new Error(`Revisá cuántas trae "${nombre}": tiene que ser un número.`);
        if (!e.opciones.valor().length) throw new Error(`Agregá por lo menos una opción en "${nombre}".`);
        return { nombre, unidades, opciones: e.opciones.valor() };
      });
    },
  };
}
