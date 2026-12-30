export function esFechaCalendarioValida(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha ?? ''))) return false;
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

export function normalizarTelefono(telefono) {
  return String(telefono).replace(/\D/g, '');
}

// El mismo número argentino escrito de cualquier forma (con 0, 15, 54 o 9)
// da las mismas 10 cifras: área + número. El 15 puede estar después del área
// (2 cifras para el 11, 3 o 4 para el resto) o en su lugar, si es el 11.
export function telefonoCanonico(telefono) {
  const digitos = normalizarTelefono(telefono).replace(/^549?/, '').replace(/^0/, '').replace(/^9(?=\d{10}$)/, '');
  if (digitos.length === 12) return digitos.replace(/^(11|\d{3,4}?)15(?=\d{6,8}$)/, '$1');
  return digitos.length === 10 ? digitos.replace(/^15/, '11') : digitos;
}

// Código de área (11, o uno que empieza con 2 o 3) y número.
export const telefonoValido = (telefono) => /^(11|[23]\d)\d{8}$/.test(telefonoCanonico(telefono));

// Qué tiene de malo un teléfono que no es válido.
export function errorTelefono(telefono) {
  const cuantos = telefonoCanonico(telefono).length;
  const regla = 'El teléfono va con el código de área y sin el 15: son 10 números en total';
  return cuantos === 10 ? `${regla}. Revisá el código de área.` : `${regla}, y pusiste ${cuantos}.`;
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

// Si lo elegido se puede pedir tal cual. En una promo que trae varias unidades,
// la selección suma las de `cantidad` promos con la misma mezcla. En un combo,
// además, cada parte tiene que cerrar.
export function seleccionValida({ cantidad, unidades, partes, opciones, maxOpciones, repartoOpciones, seleccion }) {
  if (Array.isArray(seleccion) !== (repartoOpciones === 'independiente')) return false;
  const cuantas = Object.values(seleccion);
  if (!Array.isArray(seleccion) && !cuantas.every((n) => Number.isInteger(n) && n > 0)) return false;
  if (unidades && !cuantas.every((n) => n % cantidad === 0)) return false;
  const deLaParte = ({ nombre }) => opciones.filter((o) => o.parte === nombre).reduce((total, o) => total + (seleccion[o.id] ?? 0), 0);
  if (partes && !partes.every((parte) => deLaParte(parte) === parte.unidades * cantidad)) return false;
  return estadoReparto({ cantidad: cantidad * (unidades ?? 1), maxOpciones, repartoOpciones, seleccion }).completo;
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

function aMinutos(hora) {
  const [h, m] = String(hora).split(':').map(Number);
  return h * 60 + m;
}

function aHora(minutos) {
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

// Minutos de reloj local desde una época fija. Alcanza para restar momentos
// porque la zona del negocio no cambia de hora en el año.
function minutosAbsolutos(fecha, minutosDelDia) {
  return Date.parse(`${fecha}T00:00:00Z`) / 60000 + minutosDelDia;
}

export function hoyEnNegocio(ahora) {
  return fechaYHoraEnZona(ahora, ZONA_NEGOCIO).fecha;
}

export const MOTIVO_SIN_TIEMPO = 'Ya no llegamos a preparar un pedido para ese día. Elegí otro.';

// Qué puede elegir el cliente para esa fecha. En modo 'franja', el horario de
// atención partido en franjas (la última se corta en el cierre); en modo
// 'dia', solo si el día está disponible. Siempre respeta la anticipación.
export function opcionesEntrega({ fecha, modo, horariosAtencion, franjaMinutos, anticipacionMinutos, ahora }) {
  const local = fechaYHoraEnZona(ahora, ZONA_NEGOCIO);
  const ahoraMinutos = minutosAbsolutos(local.fecha, aMinutos(local.hora));
  const llega = (minutosDelDia) => {
    const falta = minutosAbsolutos(fecha, minutosDelDia) - ahoraMinutos;
    return falta > 0 && falta >= anticipacionMinutos;
  };

  const diaSemana = new Date(`${fecha}T00:00:00Z`).getUTCDay();
  const horarios = horariosAtencion.filter((h) => h.dia_semana === diaSemana);

  if (modo === 'dia') {
    return { disponible: horarios.some((h) => llega(aMinutos(h.hora_hasta))), franjas: [] };
  }

  const franjas = [];
  for (const horario of horarios) {
    const cierre = aMinutos(horario.hora_hasta);
    for (let desde = aMinutos(horario.hora_desde); desde < cierre; desde += franjaMinutos) {
      if (llega(desde)) franjas.push({ desde: aHora(desde), hasta: aHora(Math.min(desde + franjaMinutos, cierre)) });
    }
  }
  franjas.sort((a, b) => a.desde.localeCompare(b.desde));
  return { disponible: franjas.length > 0, franjas };
}

export function sumarDias(fecha, dias) {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86400000).toISOString().slice(0, 10);
}

export const DIAS_PARA_PEDIR = 60;

// Los horarios que quedan ese día, sin mirar anticipación ni días cerrados.
export const franjasDelDia = ({ horarios_atencion: horariosAtencion, franja_minutos: franjaMinutos }, fecha, ahora) =>
  opcionesEntrega({ fecha, modo: 'franja', horariosAtencion, franjaMinutos, anticipacionMinutos: 0, ahora }).franjas;

// Los días de los próximos dos meses en que se puede entregar, con sus franjas.
// Recibe los ajustes del negocio como los manda el servidor.
export function diasDeEntrega(ajustes, modo, ahora) {
  const hoy = hoyEnNegocio(ahora);
  return Array.from({ length: DIAS_PARA_PEDIR + 1 }, (_, i) => sumarDias(hoy, i))
    .filter(
      (fecha) =>
        validarFecha({
          fecha,
          horariosAtencion: ajustes.horarios_atencion ?? [],
          diasBloqueados: ajustes.dias_bloqueados ?? [],
          horarioCorte: ajustes.horario_corte ?? null,
          ahora,
        }).valida
    )
    .map((fecha) => ({
      fecha,
      ...opcionesEntrega({
        fecha,
        modo,
        horariosAtencion: ajustes.horarios_atencion ?? [],
        franjaMinutos: ajustes.franja_minutos,
        anticipacionMinutos: ajustes.anticipacion_minutos,
        ahora,
      }),
    }))
    .filter((dia) => dia.disponible);
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// "Hoy, martes 5 de enero", "Mañana, miércoles 6 de enero", "Jueves 7 de enero".
export function nombreDelDia(fecha, hoy) {
  const [, mes, dia] = fecha.split('-').map(Number);
  const texto = `${DIAS[new Date(`${fecha}T00:00:00Z`).getUTCDay()]} ${dia} de ${MESES[mes - 1]}`;
  if (fecha === hoy) return `Hoy, ${texto}`;
  if (fecha === sumarDias(hoy, 1)) return `Mañana, ${texto}`;
  return texto[0].toUpperCase() + texto.slice(1);
}

export function formatFecha(fecha) {
  return fecha.split('-').reverse().join('/');
}
