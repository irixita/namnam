import { hoyEnNegocio } from '../pedido-reglas.js';
import { el } from './dom.js';
import { renderPedidos } from './pedidos.js';
import { grupoDelDia } from './reglas.js';

const MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];
const SEMANA = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

const dosCifras = (n) => String(n).padStart(2, '0');

// Las celdas del mes, en semanas de lunes a domingo; null en los huecos.
export function diasDelMes(anio, mes) {
  const cantidad = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const huecos = (new Date(Date.UTC(anio, mes - 1, 1)).getUTCDay() + 6) % 7;
  const dias = Array(huecos).fill(null);
  for (let dia = 1; dia <= cantidad; dia++) dias.push(`${anio}-${dosCifras(mes)}-${dosCifras(dia)}`);
  while (dias.length % 7) dias.push(null);
  return dias;
}

export async function renderCalendario(contenedor, contexto) {
  const doc = contenedor.ownerDocument;
  const hoy = hoyEnNegocio(contexto.ahora());
  const [anioHoy, mesHoy] = hoy.split('-').map(Number);
  // Sobrevive a las recargas: la pantalla vuelve al mes y día que se miraban.
  const memoria = (contexto.memoria.calendario ??= { anio: anioHoy, mes: mesHoy, dia: hoy });
  const { anio, mes } = memoria;

  const dias = diasDelMes(anio, mes);
  const [desde, hasta] = [dias.find(Boolean), dias.findLast(Boolean)];
  const datos = await contexto.api(`/api/admin-pedidos?desde=${desde}&hasta=${hasta}`);
  let pedidos = datos.pedidos;

  const grilla = el(doc, 'div', { class: 'calendario__grilla' });
  const detalle = el(doc, 'div', {});

  const irAMes = (diferencia) => {
    const primero = new Date(Date.UTC(anio, mes - 1 + diferencia, 1));
    contexto.memoria.calendario = { anio: primero.getUTCFullYear(), mes: primero.getUTCMonth() + 1, dia: null };
    return contexto.mostrar();
  };

  async function cambiar(id, cambios) {
    const guardar = (pedido) => {
      pedidos = pedidos.map((p) => (p.id === pedido.id ? pedido : p));
      dibujarGrilla();
      return pedido;
    };
    try {
      return guardar(await contexto.cambiarPedido(id, cambios));
    } catch (err) {
      if (err.pedido) guardar(err.pedido);
      throw err;
    }
  }

  function dibujarGrilla() {
    grilla.replaceChildren(
      ...SEMANA.map((d) => el(doc, 'span', { class: 'calendario__semana', 'aria-hidden': 'true' }, d)),
      ...dias.map((dia) => {
        if (!dia) return el(doc, 'span', {});
        const cantidad = pedidos.filter((p) => p.fecha_entrega === dia && p.estado !== 'cancelado').length;
        const numero = String(Number(dia.slice(8)));
        return el(
          doc,
          'button',
          {
            type: 'button',
            'data-dia': dia,
            class: dia === hoy ? 'calendario__hoy' : null,
            'aria-pressed': String(dia === memoria.dia),
            'aria-label': `${numero} de ${MESES[mes - 1]}, ${cantidad || 'sin'} ${cantidad === 1 ? 'pedido' : 'pedidos'}`,
            onclick: () => {
              memoria.dia = dia;
              dibujarGrilla();
              dibujarDetalle();
            },
          },
          el(doc, 'span', {}, numero),
          cantidad > 0 && el(doc, 'span', { class: 'calendario__cantidad', 'data-cantidad': true }, String(cantidad))
        );
      })
    );
  }

  function dibujarDetalle() {
    detalle.replaceChildren();
    const { dia } = memoria;
    if (!dia) {
      detalle.append(el(doc, 'p', { class: 'vacio' }, 'Tocá un día para ver sus pedidos.'));
      return;
    }
    renderPedidos(detalle.appendChild(el(doc, 'div', {})), {
      pedidos: pedidos.filter((p) => p.fecha_entrega === dia),
      hoy,
      negocioNombre: datos.negocio.nombre,
      onCambiar: cambiar,
      errores: contexto.errores,
      agrupar: (delDia) => (delDia.length ? [grupoDelDia(delDia, dia, hoy)] : []),
      vacio: 'Sin pedidos para este día.',
    });
  }

  contenedor.append(
    el(
      doc,
      'section',
      { class: 'calendario' },
      el(
        doc,
        'div',
        { class: 'calendario__mes' },
        el(doc, 'button', { type: 'button', 'data-mes': 'anterior', 'aria-label': 'Mes anterior', onclick: () => irAMes(-1) }, '‹'),
        el(doc, 'h2', {}, `${MESES[mes - 1]} ${anio}`),
        el(doc, 'button', { type: 'button', 'data-mes': 'siguiente', 'aria-label': 'Mes siguiente', onclick: () => irAMes(1) }, '›')
      ),
      grilla
    ),
    detalle
  );
  dibujarGrilla();
  dibujarDetalle();
}
