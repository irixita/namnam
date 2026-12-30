export function esFechaCalendarioValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha ?? ''))) return false;
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function normalizarTelefono(telefono) {
  return String(telefono).replace(/\D/g, '');
}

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

// El negocio opera en Argentina; "hoy" y "ahora" para el corte de pedidos
// se calculan en esta zona sin importar dónde corre el servidor o el navegador.
const ZONA_NEGOCIO = 'America/Argentina/Buenos_Aires';

function fechaYHoraEnZona(date, zona) {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const valor = (tipo) => partes.find((p) => p.type === tipo).value;
  const hora = valor('hour') === '24' ? '00' : valor('hour');
  return { fecha: `${valor('year')}-${valor('month')}-${valor('day')}`, hora: `${hora}:${valor('minute')}` };
}

export function validarFecha({ fecha, horariosAtencion, diasBloqueados, horarioCorte, ahora }) {
  const { fecha: hoy, hora: horaActual } = fechaYHoraEnZona(ahora, ZONA_NEGOCIO);

  if (fecha < hoy) {
    return { valida: false, motivo: 'Esa fecha ya pasó.' };
  }

  if (diasBloqueados.includes(fecha)) {
    return { valida: false, motivo: 'Esa fecha no está disponible.' };
  }

  const diaSemana = new Date(`${fecha}T00:00:00Z`).getUTCDay();
  const tieneHorario = horariosAtencion.some((h) => h.dia_semana === diaSemana);
  if (!tieneHorario) {
    return { valida: false, motivo: 'El negocio no atiende ese día.' };
  }

  if (horarioCorte != null && fecha === hoy && horaActual >= horarioCorte) {
    return { valida: false, motivo: 'Ya pasó el horario límite para pedidos de hoy.' };
  }

  return { valida: true, motivo: null };
}
