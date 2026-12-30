import { formatPrecio } from '../catalogo.js';
import { precioDe } from '../precios.js';
import { campo, el, lista, pantalla } from './dom.js';

export function renderDescargarLista(doc, { api, categorias, volver }) {
  const enVenta = categorias
    .map((c) => ({ ...c, productos: c.productos.filter((p) => p.disponible && !p.oculto) }))
    .filter((c) => c.productos.length);
  const quien = lista(doc, 'quien', [['', 'Precios de la tienda']], '');
  const hoja = el(doc, 'div', { class: 'hoja-lista', 'data-hoja-lista': true });
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const enlace = el(doc, 'a', { class: 'boton-principal', download: true }, 'Descargar PDF');
  let mayoristas = [];

  function ver() {
    const elegido = mayoristas.find((m) => String(m.id) === quien.value);
    enlace.setAttribute('href', `/api/admin-lista${elegido ? `?mayorista=${elegido.id}` : ''}`);
    hoja.replaceChildren(
      ...(elegido ? [el(doc, 'p', { class: 'ayuda' }, `Precios para ${elegido.nombre}`)] : []),
      ...enVenta.flatMap((c) => [
        el(doc, 'h3', {}, c.nombre),
        el(
          doc,
          'ul',
          {},
          c.productos.map((p) =>
            el(
              doc,
              'li',
              {},
              el(doc, 'span', {}, p.nombre, p.opciones.length > 0 && el(doc, 'small', {}, p.opciones.join(', '))),
              el(doc, 'b', {}, formatPrecio(precioDe(p, elegido?.descuento_pct).precio_con_descuento))
            )
          )
        ),
      ])
    );
  }
  quien.addEventListener('change', ver);

  // La lista de la tienda sirve igual si esto falla.
  api('/api/admin-mayoristas').then(
    (datos) => {
      mayoristas = datos.mayoristas.filter((m) => m.activo);
      quien.append(...mayoristas.map((m) => el(doc, 'option', { value: m.id }, `${m.nombre} (${m.descuento_pct.toLocaleString('es-AR')}% menos)`)));
    },
    () => {
      error.textContent = 'No pudimos cargar los mayoristas. Volvé a entrar para elegir uno.';
    }
  );

  ver();
  return pantalla(
    doc,
    'Descargar lista',
    () => volver(),
    enVenta.length
      ? el(
          doc,
          'div',
          { class: 'ajustes' },
          campo(doc, '¿Con qué precios?', quien),
          error,
          hoja,
          el(doc, 'p', { class: 'ayuda' }, 'Sale en PDF, para mandar por WhatsApp o imprimir. No incluye los ocultos ni los que están sin stock.'),
          enlace
        )
      : el(doc, 'p', { class: 'vacio' }, 'No hay productos a la venta para armar la lista.')
  );
}
