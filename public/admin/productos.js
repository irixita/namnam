import { formatPrecio } from '../catalogo.js';
import { el, interruptor } from './dom.js';

export async function renderProductos(contenedor, { api, cambiar }) {
  const doc = contenedor.ownerDocument;
  const { categorias } = await api('/api/admin-productos');
  if (!categorias.length) {
    contenedor.append(el(doc, 'p', { class: 'vacio' }, 'Todavía no hay productos.'));
    return;
  }

  function fila(producto) {
    const { marca, error, boton } = interruptor(doc, {
      activo: !producto.disponible,
      etiqueta: 'Sin stock',
      clase: 'sin-stock',
      textos: ['Marcar sin stock', 'Volver a vender'],
      guardar: (sinStock) => cambiar(`/api/admin-productos?id=${producto.id}`, { disponible: !sinStock }),
    });
    boton.className = 'boton-secundario';
    return el(
      doc,
      'li',
      { 'data-producto': producto.id },
      el(doc, 'div', {}, el(doc, 'strong', {}, producto.nombre), marca, el(doc, 'p', { class: 'ayuda' }, formatPrecio(producto.precio)), error),
      boton
    );
  }

  contenedor.append(
    el(doc, 'p', { class: 'ayuda' }, 'Un producto sin stock se sigue viendo en la tienda, pero nadie lo puede pedir hasta que lo vuelvas a vender.'),
    ...categorias.map((c) =>
      el(doc, 'section', { class: 'grupo' }, el(doc, 'h2', {}, c.nombre), el(doc, 'ul', { class: 'filas' }, c.productos.map(fila)))
    )
  );
}
