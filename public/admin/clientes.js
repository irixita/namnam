import { formatFecha } from '../pedido-reglas.js';
import { el, interruptor } from './dom.js';
import { renderMayoristas } from './mayoristas.js';
import { telefonoWhatsapp } from './reglas.js';

export async function renderClientes(contenedor, contexto) {
  const { api, cambiar } = contexto;
  const doc = contenedor.ownerDocument;
  const [{ clientes }] = await Promise.all([api('/api/admin-clientes'), renderMayoristas(contenedor, contexto)]);
  contenedor.append(el(doc, 'h2', { class: 'titulo-lista' }, 'Clientes'));
  if (!clientes.length) {
    contenedor.append(el(doc, 'p', { class: 'vacio' }, 'Todavía no hay clientes.'));
    return;
  }
  const detalle = ({ pedidos, ultimo_pedido: ultimo }) =>
    pedidos ? `${pedidos} ${pedidos === 1 ? 'pedido' : 'pedidos'} · último el ${formatFecha(ultimo)}` : 'Sin pedidos';

  contenedor.append(
    el(doc, 'p', { class: 'ayuda' }, '⭐ marca a quienes hicieron 3 pedidos o más.'),
    el(doc, 'p', { class: 'ayuda' }, 'Un cliente de confianza puede hacer más de 5 pedidos seguidos.'),
    el(
      doc,
      'ul',
      { class: 'filas' },
      clientes.map((c) => {
        const { marca, error, boton } = interruptor(doc, {
          activo: c.de_confianza,
          etiqueta: 'De confianza',
          clase: 'confianza',
          textos: ['Marcar de confianza', 'Quitar confianza'],
          guardar: (valor) => cambiar(`/api/admin-clientes?id=${c.id}`, { de_confianza: valor }),
        });
        return el(
          doc,
          'li',
          { 'data-cliente': c.id },
          el(
            doc,
            'div',
            {},
            el(doc, 'strong', {}, c.nombre, c.frecuente && ' ⭐'),
            marca,
            el(doc, 'p', { class: 'ayuda' }, detalle(c)),
            boton,
            error
          ),
          c.telefono
            ? el(
              doc,
              'a',
              {
                class: 'boton-secundario',
                href: `https://wa.me/${telefonoWhatsapp(c.telefono)}`,
                target: '_blank',
                rel: 'noopener',
                'aria-label': `Escribir por WhatsApp a ${c.nombre}`,
              },
              'WhatsApp'
            )
            : el(doc, 'span', { class: 'ayuda' }, 'Sin teléfono')
        );
      })
    )
  );
}
