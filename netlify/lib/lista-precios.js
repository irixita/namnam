import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { hoyEnNegocio } from '../../public/pedido-reglas.js';
import { precioDe } from '../../public/precios.js';
import { responder } from './respuestas.js';

const HOJA = [595, 842]; // A4
const MARGEN = 50;
const ANCHO = HOJA[0] - 2 * MARGEN;
const ANCHO_NOMBRE = ANCHO - 100;
const TINTA = rgb(0.16, 0.2, 0.24);
const SUAVE = rgb(0.42, 0.46, 0.5);
const VERDE = rgb(0.18, 0.49, 0.29);
const LINEA = rgb(0.87, 0.89, 0.91);

const plata = (n) => `$${n.toLocaleString('es-AR')}`;
const fechaLarga = (fecha) =>
  new Date(`${fecha}T00:00:00Z`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Lo que hoy se puede comprar, con el precio que paga quien recibe la lista.
async function leerLista(db, negocioId, mayorista) {
  const negocio = await db.query('SELECT nombre FROM negocios WHERE id = $1', [negocioId]);
  const { rows } = await db.query(
    `SELECT p.nombre, p.precio, p.descuento_pct, p.categoria_id, c.nombre AS categoria,
       ARRAY(SELECT COALESCE(o.parte || ': ', '') || string_agg(o.nombre, ', ' ORDER BY o.orden, o.id) FROM opciones o
         WHERE o.producto_id = p.id AND o.activa GROUP BY o.parte ORDER BY min(o.orden)) AS opciones
     FROM productos p JOIN categorias c ON c.id = p.categoria_id
     WHERE p.negocio_id = $1 AND p.disponible AND NOT p.oculto AND p.borrado_en IS NULL
     ORDER BY c.orden, c.id, p.orden, p.id`,
    [negocioId]
  );
  return {
    negocio: negocio.rows[0]?.nombre ?? '',
    para: mayorista?.nombre,
    productos: rows.map((p) => ({ ...p, precio: precioDe(p, mayorista?.descuento_pct).precio_con_descuento })),
  };
}

// Corta por palabras; una sola que no entra, por letras.
function renglones(texto, fuente, tamano, ancho) {
  const entra = (t) => fuente.widthOfTextAtSize(t, tamano) <= ancho;
  const lineas = [''];
  for (const palabra of texto.split(' ')) {
    const junta = `${lineas.at(-1)} ${palabra}`.trim();
    if (entra(junta)) {
      lineas[lineas.length - 1] = junta;
      continue;
    }
    if (lineas.at(-1)) lineas.push('');
    for (const letra of palabra) {
      if (!entra(lineas.at(-1) + letra)) lineas.push('');
      lineas[lineas.length - 1] += letra;
    }
  }
  return lineas;
}

async function dibujar({ negocio, para, productos }, hoy) {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(`Lista de precios · ${fechaLarga(hoy)}`);
  // Estas letras no tienen emojis: lo que no se puede escribir se saltea.
  const letras = new Set(normal.getCharacterSet());
  const limpiar = (texto) =>
    [...texto.normalize('NFC').replace(/\s+/g, ' ')].filter((l) => letras.has(l.codePointAt(0))).join('').replace(/ +/g, ' ').trim();

  let hoja;
  let y;
  const hojaNueva = () => {
    hoja = pdf.addPage(HOJA);
    y = HOJA[1] - MARGEN;
  };
  const asegurar = (alto) => {
    if (y - alto < MARGEN) hojaNueva();
  };
  const escribir = (texto, { fuente = normal, tamano, color = TINTA, x = MARGEN, alto = y }) =>
    hoja.drawText(texto, { x, y: alto, size: tamano, font: fuente, color });

  // Con cada bloque que se escribe, `y` baja hasta su último renglón.
  const parrafo = (lineas, opciones, salto) => {
    for (const linea of lineas) {
      y -= salto;
      escribir(linea, opciones);
    }
  };

  hojaNueva();
  parrafo(renglones(limpiar(negocio), negrita, 24, ANCHO), { fuente: negrita, tamano: 24 }, 26);
  parrafo([`Lista de precios · ${fechaLarga(hoy)}`], { tamano: 11, color: SUAVE }, 20);
  if (para) parrafo(renglones(limpiar(`Precios para ${para}`), normal, 11, ANCHO), { tamano: 11, color: SUAVE }, 16);

  let categoria = null;
  for (const p of productos) {
    const nombre = renglones(limpiar(p.nombre), negrita, 12, ANCHO_NOMBRE);
    const opciones = p.opciones.length ? renglones(limpiar(p.opciones.join('. ')), normal, 10, ANCHO_NOMBRE) : [];
    // 50 opciones largas no entran en una hoja: se parten; el resto va entero.
    const alto = Math.min(nombre.length * 15 + opciones.length * 13 + 16, 400);
    if (p.categoria_id !== categoria) {
      asegurar(alto + 40);
      y -= 14;
      parrafo(renglones(limpiar(p.categoria), negrita, 14, ANCHO), { fuente: negrita, tamano: 14, color: VERDE }, 18);
      y -= 4;
      categoria = p.categoria_id;
    } else {
      asegurar(alto);
      hoja.drawLine({ start: { x: MARGEN, y }, end: { x: HOJA[0] - MARGEN, y }, thickness: 0.7, color: LINEA });
    }
    const arriba = y - 18;
    y -= 3;
    parrafo(nombre, { fuente: negrita, tamano: 12 }, 15);
    const precio = plata(p.precio);
    escribir(precio, { fuente: negrita, tamano: 12, alto: arriba, x: HOJA[0] - MARGEN - negrita.widthOfTextAtSize(precio, 12) });
    for (const linea of opciones) {
      asegurar(13);
      parrafo([linea], { tamano: 10, color: SUAVE }, 13);
    }
    y -= 9;
  }

  const hojas = pdf.getPages();
  if (hojas.length > 1) {
    hojas.forEach((cada, i) => cada.drawText(`Página ${i + 1} de ${hojas.length}`, { x: MARGEN, y: 28, size: 9, font: normal, color: SUAVE }));
  }
  return pdf.save();
}

export async function responderLista(db, negocioId, mayorista = null) {
  const lista = await leerLista(db, negocioId, mayorista);
  if (!lista.productos.length) return responder(404, { error: 'No hay productos a la venta para armar la lista.' });
  const hoy = hoyEnNegocio(new Date());
  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="lista-de-precios-${hoy}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
    body: Buffer.from(await dibujar(lista, hoy)).toString('base64'),
    isBase64Encoded: true,
  };
}
