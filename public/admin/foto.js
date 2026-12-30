import { el } from './dom.js';

const LADO_MAXIMO = 1200;
const LARGO_MAXIMO = 900000; // en base64: unos 650 KB
const NO_ABRE = 'No pudimos abrir esa foto. Probá con otra.';

function abrirImagen(doc, archivo) {
  const { URL } = doc.defaultView;
  const url = URL.createObjectURL(archivo);
  return new Promise((listo, falla) => {
    const img = doc.createElement('img');
    img.onload = () => listo(img);
    img.onerror = () => falla(new Error(NO_ABRE));
    img.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

// La vuelve a dibujar más chica y devuelve el JPEG en base64. De paso se
// pierden los datos de la cámara, como el lugar donde se sacó.
export async function achicarFoto(doc, archivo) {
  const img = await abrirImagen(doc, archivo);
  const escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
  const lienzo = doc.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(img.naturalWidth * escala));
  lienzo.height = Math.max(1, Math.round(img.naturalHeight * escala));
  const dibujo = lienzo.getContext('2d');
  dibujo.imageSmoothingQuality = 'high';
  dibujo.fillStyle = 'white'; // el fondo transparente saldría negro
  dibujo.fillRect(0, 0, lienzo.width, lienzo.height);
  dibujo.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  for (const calidad of [0.82, 0.65, 0.45]) {
    const [tipo, datos] = lienzo.toDataURL('image/jpeg', calidad).split(',');
    if (tipo.includes('image/jpeg') && datos.length <= LARGO_MAXIMO) return datos;
  }
  throw new Error(NO_ABRE);
}

// Elegir, cambiar o quitar la foto. `valor()` da la nueva, null si se quitó la
// que tenía, o undefined si no hay nada que guardar.
export function campoFoto(doc, { url, achicar, alOcupar, alFallar }) {
  let nueva;
  let turno = 0;
  const cuadro = el(doc, 'div', { class: 'foto__cuadro' });
  const archivo = el(doc, 'input', { type: 'file', accept: 'image/*', hidden: true, 'aria-label': 'Foto', onchange: alElegir });
  const elegir = el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: () => archivo.click() });
  const quitar = el(doc, 'button', { type: 'button', class: 'boton-enlace', onclick: alQuitar }, 'Quitar foto');

  function dibujar() {
    const actual = nueva === undefined ? url : nueva && `data:image/jpeg;base64,${nueva}`;
    cuadro.replaceChildren(actual ? el(doc, 'img', { src: actual, alt: 'Foto del producto' }) : 'Sin foto');
    elegir.textContent = actual ? 'Cambiar foto' : 'Elegir foto';
    quitar.hidden = !actual;
  }
  function alQuitar() {
    turno++;
    nueva = url ? null : undefined;
    alOcupar(false);
    dibujar();
    elegir.focus();
  }
  async function alElegir() {
    const [elegida] = archivo.files;
    if (!elegida) return;
    const mio = ++turno;
    alFallar('');
    alOcupar(true);
    elegir.textContent = 'Preparando…';
    try {
      const lista = await achicar(doc, elegida);
      if (mio === turno) nueva = lista;
    } catch (err) {
      if (mio === turno) alFallar(err.message);
    }
    if (mio !== turno) return;
    archivo.value = ''; // para poder elegir la misma de nuevo
    alOcupar(false);
    dibujar();
  }

  dibujar();
  const nodo = el(doc, 'div', { class: 'foto', 'data-foto': true }, cuadro, el(doc, 'div', { class: 'foto__botones' }, elegir, quitar), archivo);
  return { nodo, valor: () => nueva };
}
