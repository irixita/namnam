import { formatPrecio } from '../catalogo.js';
import { hoyEnNegocio } from '../pedido-reglas.js';
import { precioDe } from '../precios.js';
import { renderCambiarPrecios } from './cambiar-precios.js';
import { renderCopias } from './copias.js';
import { renderDescargarLista } from './descargar-lista.js';
import { el, interruptor } from './dom.js';
import { renderProductoForm } from './producto-form.js';

const RUTA = '/api/admin-productos';

function cuandoFue(fecha, ahora) {
  const hora = fecha.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' });
  return `${hoyEnNegocio(fecha) === hoyEnNegocio(ahora) ? 'hoy' : 'ayer'} a las ${hora}`;
}

export async function renderProductos(contenedor, contexto) {
  const { api, cambiar, ahora, memoria, mostrar } = contexto;
  const doc = contenedor.ownerDocument;
  const datos = await api(RUTA);
  const { categorias, ultimo_cambio: ultimo } = datos;
  const productos = categorias.flatMap((c) => c.productos);

  const boton = (texto, clase, onclick) => el(doc, 'button', { type: 'button', class: clase, onclick }, texto);
  const arriba = () => doc.defaultView.scrollTo(0, 0);

  function volver(mensaje = '') {
    memoria.productos = mensaje;
    arriba();
    return mostrar();
  }
  function abrir(render, extra) {
    contenedor.replaceChildren(render(doc, { ...contexto, ...datos, volver, ...extra }));
    arriba();
    contenedor.querySelector('h2').focus({ preventScroll: true });
  }

  async function abrirCopias(evento) {
    const tocado = evento.currentTarget;
    tocado.disabled = true;
    try {
      const { copias } = await api('/api/admin-copias');
      abrir(renderCopias, { copias });
    } catch (err) {
      tocado.disabled = false;
      doc.defaultView.alert(err.message);
    }
  }

  function precio(producto) {
    const { precio: lista, precio_con_descuento: final } = precioDe(producto);
    return el(doc, 'span', { class: 'producto__precio' }, final < lista && el(doc, 's', {}, formatPrecio(lista)), ' ', el(doc, 'b', {}, formatPrecio(final)));
  }

  function fila(producto) {
    const stock =
      !producto.oculto &&
      interruptor(doc, {
        activo: !producto.disponible,
        etiqueta: 'Sin stock',
        clase: 'sin-stock',
        textos: ['Marcar sin stock', 'Volver a vender'],
        guardar: async (sinStock) => {
          await cambiar(`${RUTA}?id=${producto.id}`, { disponible: !sinStock });
          producto.disponible = !sinStock;
        },
      });
    const cuantas = producto.opciones.length;
    return el(
      doc,
      'li',
      { class: 'producto', 'data-producto': producto.id },
      el(
        doc,
        'button',
        { type: 'button', class: 'producto__editar', 'data-editar': true, onclick: () => abrir(renderProductoForm, { producto }) },
        producto.fotos.length > 0 && el(doc, 'img', { class: 'producto__foto', src: producto.fotos[0], alt: '', loading: 'lazy' }),
        el(
          doc,
          'span',
          { class: 'producto__nombre' },
          el(doc, 'strong', {}, producto.nombre),
          producto.oculto ? el(doc, 'span', { class: 'marca' }, 'Oculto') : stock.marca,
          producto.partes && el(doc, 'small', {}, `Combo de ${producto.partes.length} partes`),
          cuantas > 0 && el(doc, 'small', {}, cuantas === 1 ? '1 opción' : `${cuantas} opciones`)
        ),
        precio(producto)
      ),
      stock && el(doc, 'div', { class: 'producto__stock' }, stock.boton, stock.error)
    );
  }

  function cartelDeshacer() {
    const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
    const deshacer = boton('Deshacer', 'boton-chico', async () => {
      if (!doc.defaultView.confirm('¿Volver a los precios de antes de ese cambio?')) return;
      deshacer.disabled = true;
      error.textContent = '';
      try {
        const { editados } = await cambiar(`/api/admin-precios?id=${ultimo.id}`, undefined, 'DELETE');
        const salvo = editados ? ` ${editados === 1 ? 'Uno quedó como estaba porque lo editaste' : `${editados} quedaron como estaban porque los editaste`} después.` : '';
        await volver(`Listo: volvieron los precios de antes.${salvo}`);
      } catch (err) {
        error.textContent = err.message;
        deshacer.disabled = false;
      }
    });
    const cuantos = ultimo.cantidad === 1 ? '1 precio' : `${ultimo.cantidad} precios`;
    return el(
      doc,
      'div',
      { class: 'previa' },
      el(doc, 'div', { class: 'ultimo-cambio' }, el(doc, 'span', {}, `Último cambio: ${cuantos}, ${cuandoFue(new Date(ultimo.creado_en), ahora())}.`), deshacer),
      error
    );
  }

  // Recién borrado: se puede recuperar mientras se ve el aviso.
  function cartelBorrado(producto) {
    const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
    const deshacer = boton('Deshacer', 'boton-chico', async () => {
      deshacer.disabled = true;
      try {
        await cambiar(`${RUTA}?id=${producto.id}`, { borrado: false });
        await volver(`"${producto.nombre}" volvió a tus productos.`);
      } catch (err) {
        error.textContent = err.message;
        deshacer.disabled = false;
      }
    });
    return el(doc, 'div', { class: 'aviso' }, el(doc, 'div', { class: 'ultimo-cambio' }, el(doc, 'span', { role: 'status' }, mensaje), deshacer), error);
  }

  const { productos: mensaje, borrado } = memoria;
  memoria.productos = '';
  memoria.borrado = null;
  contenedor.append(
    ...[
      borrado ? cartelBorrado(borrado) : mensaje && el(doc, 'p', { class: 'aviso', role: 'status' }, mensaje),
      el(
        doc,
        'div',
        { class: 'productos__acciones' },
        boton('Agregar producto', 'boton-principal con-mas', () => abrir(renderProductoForm)),
        productos.length > 0 && boton('Cambiar precios', 'boton-secundario', () => abrir(renderCambiarPrecios)),
        productos.length > 0 && boton('Descargar lista', 'boton-secundario', () => abrir(renderDescargarLista)),
        boton('Copias', 'boton-secundario', abrirCopias)
      ),
      ultimo && cartelDeshacer(),
      productos.length === 0 && el(doc, 'p', { class: 'vacio' }, 'Todavía no hay productos.'),
      ...categorias.map((c) =>
        el(
          doc,
          'section',
          { class: 'grupo' },
          el(doc, 'h2', {}, c.nombre),
          c.productos.length
            ? el(doc, 'ul', { class: 'filas' }, c.productos.map(fila))
            : el(doc, 'p', { class: 'ayuda' }, 'Sin productos: no aparece en la tienda.')
        )
      ),
    ].filter(Boolean)
  );
}
