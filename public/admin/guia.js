import { alVolverAtras } from '../atras.js';
import { el } from './dom.js';

const CLAVE = 'namnam_guia_vista';

const PASOS = [
  ['Tus pedidos, por día', 'Arriba ves lo que falta preparar hoy. Abajo están los pedidos ordenados por horario, con los atrasados primero.'],
  ['Marcá cada paso con un toque', 'El botón verde pasa el pedido a la etapa siguiente. Cuando está listo, podés avisarle al cliente por WhatsApp.'],
  ['Enterate al instante', 'Tocá "Activar avisos con sonido" en cada celular o computadora que uses. Cada persona lo activa en el suyo.'],
];

// Sin memoria del navegador no se muestra sola: aparecería cada vez.
export function guiaPendiente(storage) {
  try {
    return storage != null && storage.getItem(CLAVE) == null;
  } catch {
    return false;
  }
}

export function mostrarGuia(rootEl, { storage }) {
  const doc = rootEl.ownerDocument;
  const anterior = doc.activeElement;
  const hoja = el(doc, 'div', { class: 'guia__hoja', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Guía del panel', tabindex: '-1' });
  const fondo = el(doc, 'div', { class: 'guia', 'data-guia': true, onkeydown: (e) => e.key === 'Escape' && cerrar() }, hoja);

  const soltar = alVolverAtras(doc.defaultView, cerrar);
  function cerrar() {
    soltar();
    fondo.remove();
    anterior?.focus?.();
    try {
      storage?.setItem(CLAVE, '1');
    } catch {
      // Sin memoria del navegador no hay dónde anotarlo.
    }
  }

  function paso(i) {
    const [titulo, texto] = PASOS[i];
    const ultimo = i === PASOS.length - 1;
    hoja.replaceChildren(
      el(doc, 'p', { class: 'ayuda' }, `${i + 1} de ${PASOS.length}`),
      el(doc, 'h2', {}, titulo),
      el(doc, 'p', {}, texto),
      el(
        doc,
        'button',
        { type: 'button', class: 'boton-principal', onclick: () => (ultimo ? cerrar() : paso(i + 1)) },
        ultimo ? 'Empezar' : 'Siguiente'
      ),
      ultimo ? '' : el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: cerrar }, 'Saltear')
    );
    hoja.focus();
  }

  rootEl.append(fondo);
  paso(0);
}
