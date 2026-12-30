import { formatFecha } from '../pedido-reglas.js';
import { el } from './dom.js';
import { telefonoWhatsapp } from './reglas.js';

export async function renderClientes(contenedor, { api }) {
  const doc = contenedor.ownerDocument;
  const { clientes } = await api('/api/admin-clientes');
  if (!clientes.length) {
    contenedor.append(el(doc, 'p', { class: 'vacio' }, 'Todavía no hay clientes.'));
    return;
  }
  const detalle = ({ pedidos, ultimo_pedido: ultimo }) =>
    pedidos ? `${pedidos} ${pedidos === 1 ? 'pedido' : 'pedidos'} · último el ${formatFecha(ultimo)}` : 'Sin pedidos';

  contenedor.append(
    el(doc, 'p', { class: 'ayuda' }, '⭐ marca a quienes hicieron 3 pedidos o más.'),
    el(
      doc,
      'ul',
      { class: 'clientes' },
      clientes.map((c) =>
        el(
          doc,
          'li',
          { 'data-cliente': c.id },
          el(
            doc,
            'div',
            {},
            el(doc, 'strong', {}, c.nombre, c.frecuente && ' ⭐'),
            el(doc, 'p', { class: 'ayuda' }, detalle(c))
          ),
          el(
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
        )
      )
    )
  );
}
