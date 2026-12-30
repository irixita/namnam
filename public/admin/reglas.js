import { hoyEnNegocio, opcionesEntrega, telefonoCanonico, validarFecha } from '../pedido-reglas.js';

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
      for (const { nombre, cantidad } of item.opciones) {
        producto.opciones.set(nombre, (producto.opciones.get(nombre) ?? 0) + cantidad);
      }
    }
  }
  const masPrimero = (a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es');
  return [...productos.values()]
    .map((p) => ({
      ...p,
      opciones: [...p.opciones].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort(masPrimero),
    }))
    .sort(masPrimero);
}

export function sumarDias(fecha, dias) {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86400000).toISOString().slice(0, 10);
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
  return `https://wa.me/${telefonoWhatsapp(telefono)}?text=${encodeURIComponent(mensaje)}`;
}

export function linkListo(pedido, negocioNombre) {
  const cierre = pedido.tipo_entrega === 'envio' ? 'ya está listo y sale para tu dirección.' : 'ya está listo para retirar.';
  const mensaje = `Hola ${pedido.cliente.nombre}! Tu pedido de ${negocioNombre} ${cierre}`;
  return `https://wa.me/${telefonoWhatsapp(pedido.cliente.telefono)}?text=${encodeURIComponent(mensaje)}`;
}

// Lo primero que podría elegir alguien que pide ahora, o null si no hay nada
// en los próximos dos meses. Usa las mismas reglas que ve el cliente.
export function primeraEntrega(ajustes, modo, ahora) {
  const hoy = hoyEnNegocio(ahora);
  for (let i = 0; i <= 60; i++) {
    const fecha = sumarDias(hoy, i);
    const { valida } = validarFecha({
      fecha,
      horariosAtencion: ajustes.horarios_atencion,
      diasBloqueados: ajustes.dias_bloqueados,
      horarioCorte: ajustes.horario_corte,
      ahora,
    });
    if (!valida) continue;
    const { disponible, franjas } = opcionesEntrega({
      fecha,
      modo,
      horariosAtencion: ajustes.horarios_atencion,
      franjaMinutos: ajustes.franja_minutos,
      anticipacionMinutos: ajustes.anticipacion_minutos,
      ahora,
    });
    if (disponible) return { fecha, franja: franjas[0] ?? null };
  }
  return null;
}
