import { formatFecha } from '../pedido-reglas.js';
import { el } from './dom.js';
import { telefonoWhatsapp } from './reglas.js';

// El distintivo y el botón de confianza de un cliente.
function confianza(doc, cliente, cambiar) {
  const distintivo = el(doc, 'span', { class: 'confianza' }, 'De confianza');
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const boton = el(doc, 'button', { type: 'button', class: 'boton-enlace', onclick: alternar });
  function dibujar() {
    distintivo.hidden = !cliente.de_confianza;
    boton.textContent = cliente.de_confianza ? 'Quitar confianza' : 'Marcar de confianza';
  }
  async function alternar() {
    boton.disabled = true;
    error.textContent = '';
    try {
      Object.assign(cliente, await cambiar(`/api/admin-clientes?id=${cliente.id}`, { de_confianza: !cliente.de_confianza }));
      dibujar();
    } catch (err) {
      error.textContent = err.message;
    }
    boton.disabled = false;
  }
  dibujar();
  return { distintivo, error, boton };
}

export async function renderClientes(contenedor, { api, cambiar }) {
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
    el(doc, 'p', { class: 'ayuda' }, 'Un cliente de confianza, como un mayorista, puede hacer más de 5 pedidos seguidos.'),
    el(
      doc,
      'ul',
      { class: 'clientes' },
      clientes.map((c) => {
        const { distintivo, error, boton } = confianza(doc, c, cambiar);
        return el(
          doc,
          'li',
          { 'data-cliente': c.id },
          el(
            doc,
            'div',
            {},
            el(doc, 'strong', {}, c.nombre, c.frecuente && ' ⭐'),
            distintivo,
            el(doc, 'p', { class: 'ayuda' }, detalle(c)),
            boton,
            error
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
        );
      })
    )
  );
}
