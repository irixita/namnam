import { crearTacho } from '../contador.js';
import { el } from './dom.js';

const CANTIDAD_MAXIMA = 5;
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

// Las fotos de un producto, en orden. `valor()` da la lista completa: las que ya
// tenía con su dirección y las nuevas en base64.
export function campoFotos(doc, { fotos: previas, achicar, alOcupar, alFallar }) {
  let fotos = [...previas];
  const filas = el(doc, 'ul', { class: 'fotos' });
  const archivo = el(doc, 'input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, 'aria-label': 'Fotos', onchange: alElegir });
  const sumar = el(doc, 'button', { type: 'button', class: 'boton-secundario con-mas', onclick: () => archivo.click() });
  const nodo = el(doc, 'div', { class: 'fotos-editar', 'data-foto': true, tabindex: '-1' }, filas, sumar, archivo);

  const cambiar = (nuevas) => {
    fotos = nuevas;
    dibujar();
    nodo.focus(); // el botón que se tocó ya no está
  };
  const fila = (foto, i) => {
    const resto = fotos.filter((otra) => otra !== foto);
    return el(
      doc,
      'li',
      {},
      el(doc, 'img', { src: foto.startsWith('/api/') ? foto : `data:image/jpeg;base64,${foto}`, alt: `Foto ${i + 1}` }),
      i
        ? el(
            doc,
            'button',
            { type: 'button', class: 'boton-chico', 'aria-label': `Poner primera la foto ${i + 1}`, onclick: () => cambiar([foto, ...resto]) },
            'Poner primera'
          )
        : el(doc, 'span', { class: 'marca' }, 'Principal'),
      crearTacho(doc, `Quitar la foto ${i + 1}`, () => cambiar(resto))
    );
  };
  function dibujar() {
    filas.replaceChildren(...fotos.map(fila));
    filas.hidden = !fotos.length;
    sumar.hidden = fotos.length >= CANTIDAD_MAXIMA;
    sumar.textContent = fotos.length ? 'Agregar otra foto' : 'Agregar fotos';
  }
  async function alElegir() {
    const elegidas = [...archivo.files];
    if (!elegidas.length) return;
    alFallar('');
    alOcupar((sumar.disabled = true));
    sumar.textContent = 'Preparando…';
    for (const elegida of elegidas) {
      if (fotos.length >= CANTIDAD_MAXIMA) {
        alFallar(`Entran hasta ${CANTIDAD_MAXIMA} fotos por producto.`);
        break;
      }
      try {
        const lista = await achicar(doc, elegida);
        if (!fotos.includes(lista)) fotos = [...fotos, lista];
      } catch (err) {
        alFallar(err.message);
      }
    }
    archivo.value = ''; // para poder elegir la misma de nuevo
    alOcupar((sumar.disabled = false));
    dibujar();
  }

  dibujar();
  return { nodo, valor: () => fotos };
}
