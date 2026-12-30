export function calcularTotal({ items, costoEnvio, envioGratisDesde, descuentoPagoPct, tipoEntrega }) {
  const subtotal = items.reduce((acc, item) => acc + item.precioUnitario * item.cantidad, 0);

  const envioAplicado =
    tipoEntrega !== 'envio' || (envioGratisDesde != null && subtotal >= envioGratisDesde)
      ? 0
      : costoEnvio;

  const descuentoPago = Math.round((subtotal * descuentoPagoPct) / 100);
  const total = subtotal - descuentoPago + envioAplicado;

  return { subtotal, costoEnvio: envioAplicado, descuentoPago, total };
}

export function estadoReparto({ cantidad, maxOpciones, repartoOpciones, seleccion }) {
  if (repartoOpciones === 'independiente') {
    const asignado = seleccion.filter((opcionId) => opcionId != null).length;
    return {
      completo: asignado === cantidad,
      asignado,
      faltan: cantidad - asignado,
      distintosUsados: new Set(seleccion.filter((opcionId) => opcionId != null)).size,
    };
  }

  const entradas = Object.entries(seleccion);
  const asignado = entradas.reduce((acc, [, cant]) => acc + cant, 0);
  const distintosUsados = entradas.length;
  return {
    completo: asignado === cantidad && distintosUsados <= maxOpciones,
    asignado,
    faltan: Math.max(0, cantidad - asignado),
    distintosUsados,
  };
}

function soloFecha(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function soloHora(date) {
  const h = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

export function validarFecha({ fecha, horariosAtencion, diasBloqueados, horarioCorte, ahora }) {
  if (diasBloqueados.includes(fecha)) {
    return { valida: false, motivo: 'Esa fecha no está disponible.' };
  }

  const diaSemana = new Date(`${fecha}T00:00:00Z`).getUTCDay();
  const tieneHorario = horariosAtencion.some((h) => h.dia_semana === diaSemana);
  if (!tieneHorario) {
    return { valida: false, motivo: 'El negocio no atiende ese día.' };
  }

  if (horarioCorte != null && fecha === soloFecha(ahora) && soloHora(ahora) >= horarioCorte) {
    return { valida: false, motivo: 'Ya pasó el horario límite para pedidos de hoy.' };
  }

  return { valida: true, motivo: null };
}
