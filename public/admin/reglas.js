import { formatPrecio } from '../catalogo.js';
import { textoOpciones } from '../opciones.js';
import { diasDeEntrega, nombreDelDia, sumarDias, telefonoCanonico } from '../pedido-reglas.js';

export { sumarDias };

const POR_PREPARAR = ['pendiente', 'en_preparacion'];
const CERRADOS = ['entregado', 'cancelado'];
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// Lo que falta hacer: suma por producto, con el detalle de sus opciones.
export function resumenProduccion(pedidos) {
  const productos = new Map();
  for (const pedido of pedidos) {
    if (!POR_PREPARAR.includes(pedido.estado)) continue;
    for (const item of pedido.items) {
      if (!productos.has(item.producto_id)) {
        productos.set(item.producto_id, { nombre: item.nombre, cantidad: 0, opciones: new Map() });
      }
      const producto = productos.get(item.producto_id);
      producto.cantidad += item.cantidad;
      for (const opcion of item.opciones) {
        // El mismo sabor puede estar en dos partes de un combo.
        const clave = JSON.stringify([opcion.parte, opcion.nombre]);
        const previa = producto.opciones.get(clave);
        producto.opciones.set(clave, { ...opcion, cantidad: (previa?.cantidad ?? 0) + opcion.cantidad });
      }
    }
  }
  const masPrimero = (a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es');
  const enPartes = (opciones) =>
    [...new Set(opciones.map((o) => o.parte))].flatMap((parte) => opciones.filter((o) => o.parte === parte).sort(masPrimero));
  return [...productos.values()]
    .map((p) => ({
      ...p,
      opciones: enPartes([...p.opciones.values()]),
    }))
    .sort(masPrimero);
}

export function tituloDia(fecha, hoy) {
  if (fecha === hoy) return 'Hoy';
  if (fecha === sumarDias(hoy, 1)) return 'Mañana';
  const [anio, mes, dia] = fecha.split('-');
  const lejos = fecha > sumarDias(hoy, 180) ? `/${anio}` : '';
  return `${DIAS[new Date(`${fecha}T00:00:00Z`).getUTCDay()]} ${dia}/${mes}${lejos}`;
}

const cerrado = (p) => CERRADOS.includes(p.estado);

export function grupoDelDia(pedidos, fecha, hoy) {
  return {
    clave: fecha,
    titulo: tituloDia(fecha, hoy),
    pedidos: [...pedidos.filter((p) => !cerrado(p)), ...pedidos.filter(cerrado)],
  };
}

// Recibe los pedidos ya ordenados por horario y respeta ese orden.
export function agruparPorDia(pedidos, hoy) {
  const grupos = [];

  const atrasados = pedidos.filter((p) => p.fecha_entrega < hoy && !cerrado(p));
  if (atrasados.length) grupos.push({ clave: 'atrasados', titulo: 'Atrasados', pedidos: atrasados });

  const fechas = [...new Set(pedidos.map((p) => p.fecha_entrega))].filter((f) => f >= hoy).sort();
  for (const fecha of fechas) {
    grupos.push(grupoDelDia(pedidos.filter((p) => p.fecha_entrega === fecha), fecha, hoy));
  }
  return grupos;
}

const SIGUIENTES = {
  pendiente: { estado: 'en_preparacion', accion: 'Empezar a preparar' },
  en_preparacion: { estado: 'listo', accion: 'Marcar listo' },
  listo: { estado: 'entregado', accion: 'Marcar entregado' },
};

export function siguienteEstado(estado) {
  return SIGUIENTES[estado] ?? null;
}

// WhatsApp necesita el número argentino completo: 54 9 + área + número.
export function telefonoWhatsapp(telefono) {
  return `549${telefonoCanonico(telefono)}`;
}

// El código va después de #: el navegador no lo manda al abrir la página, así
// que no queda en ningún registro.
export function linkInvitacion({ nombre, telefono }, negocioNombre, origen, token) {
  const mensaje = `Hola ${nombre}! Te invito a ver los precios mayoristas de ${negocioNombre}. Creá tu contraseña acá: ${origen}/mayorista/#${token}. El link sirve una sola vez y vence en 7 días.`;
  return linkWhatsapp(telefono, mensaje);
}

// Para mandarle a quien quiere comprar por mayor: ahí pide el acceso.
export const direccionSolicitud = (origen) => `${origen}/mayorista/?pedir`;

export function linkListo(pedido, negocioNombre) {
  const cierre = pedido.tipo_entrega === 'envio' ? 'ya está listo y sale para tu dirección.' : 'ya está listo para retirar.';
  const mensaje = `Hola ${pedido.cliente.nombre}! Tu pedido de ${negocioNombre} ${cierre}`;
  return linkWhatsapp(pedido.cliente.telefono, mensaje);
}

// Lo que se le manda a quien pidió, para que confirme que está todo bien.
export function mensajeConfirmacion(pedido, hoy) {
  const items = pedido.items.map((i) => `${i.cantidad} × ${i.nombre}${i.opciones.length ? ` (${textoOpciones(i.opciones)})` : ''}`);
  const horario = pedido.entrega_desde ? `, de ${pedido.entrega_desde} a ${pedido.entrega_hasta} hs` : '';
  return [
    `¡Hola, ${pedido.cliente.nombre}! Anotamos tu pedido:`,
    ...items,
    nombreDelDia(pedido.fecha_entrega, hoy) + horario,
    pedido.tipo_entrega === 'envio' ? `Envío a ${pedido.direccion}` : 'Lo retirás en el local',
    `Total: ${formatPrecio(pedido.total)}${pedido.pagado ? ' (ya está pagado)' : ''}`,
  ].join('\n');
}

export const linkWhatsapp = (telefono, mensaje) => `https://wa.me/${telefonoWhatsapp(telefono)}?text=${encodeURIComponent(mensaje)}`;

// Lo primero que podría elegir alguien que pide ahora, o null si no hay nada
// en los próximos dos meses. Usa las mismas reglas que ve el cliente.
export function primeraEntrega(ajustes, modo, ahora) {
  const [primera] = diasDeEntrega(ajustes, modo, ahora);
  return primera ? { fecha: primera.fecha, franja: primera.franjas[0] ?? null } : null;
}

// Un número como se escribe acá: 9500, 9.500, $ 9.500 o 12,5. Si no, NaN.
export function leerMonto(texto) {
  const limpio = String(texto).replace(/[$\s]/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(limpio)) return Number(limpio.replaceAll('.', '').replace(',', '.'));
  return /^\d+([.,]\d{1,2})?$/.test(limpio) ? Number(limpio.replace(',', '.')) : NaN;
}

export function precioNuevo(precio, { valor, signo, porcentaje, redondeo }) {
  const exacto = porcentaje ? precio * (1 + (signo * valor) / 100) : precio + signo * valor;
  // Sin toFixed, 8100 + 15% da 9314,999… y redondea para el otro lado.
  return Math.round(Number((exacto / redondeo).toFixed(6))) * redondeo;
}
