import { formatPrecio } from '../catalogo.js';
import { porRenglones, textoOpciones } from '../opciones.js';
import { el } from './dom.js';
import { agruparPorDia, linkListo, resumenProduccion, siguienteEstado, telefonoWhatsapp } from './reglas.js';

const ESTADOS = {
  pendiente: 'Pendiente',
  en_preparacion: 'En preparación',
  listo: 'Listo',
  entregado: 'Entregado',
};
const NOMBRES = { ...ESTADOS, cancelado: 'Cancelado' };

export function listaProduccion(doc, pedidos) {
  const productos = resumenProduccion(pedidos);
  if (!productos.length) return null;
  return el(
    doc,
    'ul',
    { class: 'produccion' },
    productos.map((p) => {
      const opciones = porRenglones(textoOpciones(p.opciones));
      return el(
        doc,
        'li',
        {},
        el(doc, 'strong', {}, `${p.cantidad} × ${p.nombre}`),
        opciones && el(doc, 'span', { class: 'produccion__opciones' }, p.opciones[0].parte ? `\n${opciones}` : `: ${opciones}`)
      );
    })
  );
}

function renderTarjeta(doc, pedido, { negocioNombre, conFecha, error, ocupado, cambiar }) {
  const { cliente } = pedido;
  const boton = (texto, cambios, clase = 'boton-secundario') =>
    el(doc, 'button', { type: 'button', class: clase, disabled: ocupado, onclick: () => cambiar(pedido.id, cambios) }, texto);
  const aEstado = (estado) => ({ estado, estado_anterior: pedido.estado });

  const horario = pedido.entrega_desde ? `${pedido.entrega_desde} a ${pedido.entrega_hasta}` : 'En el día';
  const fecha = conFecha ? `${pedido.fecha_entrega.split('-').reverse().slice(0, 2).join('/')} · ` : '';
  const siguiente = siguienteEstado(pedido.estado);
  const orden = Object.keys(ESTADOS);
  const otros = orden.filter((e) => e !== pedido.estado && e !== siguiente?.estado);

  return el(
    doc,
    'article',
    { class: `pedido pedido--${pedido.estado}`, 'data-pedido': pedido.id, 'aria-busy': ocupado ? 'true' : null },
    el(
      doc,
      'div',
      { class: 'pedido__encabezado' },
      el(doc, 'strong', { class: 'pedido__horario' }, fecha + horario),
      el(doc, 'span', { class: `estado estado--${pedido.estado}` }, NOMBRES[pedido.estado])
    ),
    el(
      doc,
      'div',
      { class: 'pedido__cliente' },
      el(doc, 'strong', {}, cliente.nombre),
      pedido.mayorista && el(doc, 'span', { class: 'marca' }, 'Mayorista'),
      cliente.frecuente && el(doc, 'span', { title: 'Cliente frecuente', role: 'img', 'aria-label': 'Cliente frecuente' }, ' ⭐')
    ),
    el(
      doc,
      'ul',
      { class: 'pedido__items' },
      pedido.items.map((item) =>
        el(
          doc,
          'li',
          {},
          `${item.cantidad} × ${item.nombre}`,
          item.opciones.length > 0 &&
            el(doc, 'span', { class: 'pedido__opciones' }, porRenglones(textoOpciones(item.opciones)))
        )
      )
    ),
    el(
      doc,
      'p',
      { class: 'pedido__entrega' },
      pedido.tipo_entrega === 'envio' ? `Envío a ${pedido.direccion ?? 'dirección sin cargar'}` : 'Retira',
      pedido.canal_origen === 'administrador' && ' · Cargado a mano'
    ),
    el(
      doc,
      'p',
      { class: 'pedido__pago' },
      el(doc, 'strong', {}, formatPrecio(pedido.total)),
      (pedido.pagado || pedido.estado !== 'cancelado') &&
        el(
          doc,
          'span',
          { class: pedido.pagado ? 'pago pago--si' : 'pago' },
          pedido.pagado ? `Pagado con ${pedido.metodo_pago}` : 'Sin pagar'
        )
    ),
    error && el(doc, 'p', { class: 'aviso-error', role: 'alert' }, error),
    siguiente && boton(siguiente.accion, aEstado(siguiente.estado), 'boton-principal'),
    pedido.estado === 'listo' &&
      cliente.telefono &&
      el(
        doc,
        'a',
        { class: 'boton-secundario', href: linkListo(pedido, negocioNombre), target: '_blank', rel: 'noopener' },
        'Avisar por WhatsApp'
      ),
    el(
      doc,
      'div',
      { class: 'pedido__menus' },
      !pedido.pagado &&
        pedido.estado !== 'cancelado' &&
        el(
          doc,
          'details',
          { 'data-pago': true },
          el(doc, 'summary', {}, 'Marcar pagado'),
          el(
            doc,
            'div',
            { class: 'pedido__acciones' },
            boton('Efectivo', { pagado: true, metodo_pago: 'efectivo' }),
            boton('Transferencia', { pagado: true, metodo_pago: 'transferencia' })
          )
        ),
      el(
        doc,
        'details',
        { 'data-menu': true },
        el(doc, 'summary', {}, 'Más opciones'),
        el(
          doc,
          'div',
          { class: 'pedido__acciones' },
          cliente.telefono &&
            el(
              doc,
              'a',
              { class: 'boton-secundario', href: `https://wa.me/${telefonoWhatsapp(cliente.telefono)}`, target: '_blank', rel: 'noopener' },
              'Escribir por WhatsApp'
            ),
          pedido.pagado && boton('Marcar como no pagado', { pagado: false }),
          otros.map((e) =>
            boton(`${orden.indexOf(e) < orden.indexOf(pedido.estado) ? 'Volver' : 'Pasar'} a ${ESTADOS[e]}`, aEstado(e))
          ),
          pedido.estado !== 'cancelado' &&
            el(
              doc,
              'button',
              {
                type: 'button',
                class: 'boton-peligro',
                disabled: ocupado,
                onclick: () => {
                  if (doc.defaultView.confirm(`¿Cancelar el pedido de ${cliente.nombre}?`)) cambiar(pedido.id, aEstado('cancelado'));
                },
              },
              'Cancelar pedido'
            )
        )
      )
    )
  );
}

// Dibuja los pedidos agrupados por día. onCambiar(id, cambios) guarda y
// devuelve el pedido actualizado; si falla, lanza un error con `message`
// para mostrar y, si se conoce, `pedido` con el estado real. `errores` puede
// venir de afuera para que sobrevivan a una recarga. Un grupo `suelto` mezcla
// días: cada tarjeta muestra su fecha y no se suma qué falta preparar.
export function renderPedidos(
  contenedor,
  { pedidos, hoy, negocioNombre, onCambiar, errores = new Map(), resumenHoy = false, vacio, agrupar = (lista) => agruparPorDia(lista, hoy) }
) {
  const doc = contenedor.ownerDocument;
  const ocupados = new Set();
  let actuales = pedidos;

  const reemplazar = (pedido) => {
    actuales = actuales.map((p) => (p.id === pedido.id ? pedido : p));
  };

  async function cambiar(id, cambios) {
    if (ocupados.has(id)) return;
    ocupados.add(id);
    errores.delete(id);
    dibujar();
    try {
      reemplazar(await onCambiar(id, cambios));
    } catch (err) {
      errores.set(id, err.message);
      if (err.pedido) reemplazar(err.pedido);
    }
    ocupados.delete(id);
    dibujar();
  }

  function dibujar() {
    const abiertos = desplegados(contenedor);
    const grupos = agrupar(actuales);
    contenedor.replaceChildren();

    if (resumenHoy) {
      const lista = listaProduccion(doc, actuales.filter((p) => p.fecha_entrega === hoy));
      contenedor.append(
        el(
          doc,
          'section',
          { class: 'resumen', 'data-resumen-hoy': true },
          el(doc, 'h2', {}, 'Falta preparar hoy'),
          lista ?? el(doc, 'p', {}, 'Nada pendiente para hoy.')
        )
      );
    }
    if (!grupos.length && vacio) contenedor.append(el(doc, 'p', { class: 'vacio' }, vacio));

    for (const grupo of grupos) {
      const produccion = grupo.suelto || (resumenHoy && grupo.clave === hoy) ? null : listaProduccion(doc, grupo.pedidos);
      contenedor.append(
        el(
          doc,
          'section',
          { class: 'grupo', 'data-grupo': grupo.clave },
          el(doc, 'h2', { class: grupo.clave === 'atrasados' ? 'grupo__atrasados' : null }, grupo.titulo),
          produccion && el(doc, 'div', { class: 'grupo__produccion' }, 'Falta preparar:', produccion),
          el(
            doc,
            'div',
            { class: 'grupo__pedidos' },
            grupo.pedidos.map((pedido) =>
              renderTarjeta(doc, pedido, {
                negocioNombre,
                cambiar,
                conFecha: grupo.suelto || grupo.clave === 'atrasados',
                error: errores.get(pedido.id),
                ocupado: ocupados.has(pedido.id),
              })
            )
          )
        )
      );
    }
    desplegar(contenedor, abiertos);
  }

  dibujar();
}

const DESPLEGABLES = ['data-pago', 'data-menu'];

// Qué menús están abiertos, para que redibujar no se los cierre a nadie.
export function desplegados(contenedor) {
  return [...contenedor.querySelectorAll('[data-pedido] details[open]')].map((d) => [
    d.closest('[data-pedido]').dataset.pedido,
    DESPLEGABLES.find((a) => d.hasAttribute(a)),
  ]);
}

export function desplegar(contenedor, abiertos) {
  for (const [id, atributo] of abiertos) {
    const detalle = contenedor.querySelector(`[data-pedido="${id}"] [${atributo}]`);
    if (detalle) detalle.open = true;
  }
}
