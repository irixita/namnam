import { hoyEnNegocio } from '../pedido-reglas.js';
import { el } from './dom.js';
import { primeraEntrega, tituloDia } from './reglas.js';

const MODOS = [
  ['franja', 'Por franja horaria'],
  ['dia', 'Solo el día'],
];
const FRANJAS = [
  [60, '1 hora'],
  [120, '2 horas'],
  [180, '3 horas'],
  [240, '4 horas'],
];
const ANTICIPACIONES = [
  [0, 'Sin mínimo'],
  [60, '1 hora'],
  [120, '2 horas'],
  [180, '3 horas'],
  [360, '6 horas'],
  [720, '12 horas'],
  [1440, '1 día'],
  [2880, '2 días'],
];

export async function renderAjustes(contenedor, { api, ahora, mostrarGuia }) {
  const doc = contenedor.ownerDocument;
  let guardados = await api('/api/admin-ajustes');

  const llenar = (select, opciones) => {
    const actual = guardados[select.name];
    const todas = opciones.some(([valor]) => valor === actual) ? opciones : [...opciones, [actual, `${actual} minutos`]];
    select.replaceChildren(...todas.map(([valor, texto]) => el(doc, 'option', { value: valor }, texto)));
    select.value = String(actual);
  };
  const selector = (nombre, opciones) => {
    const select = el(doc, 'select', { name: nombre });
    llenar(select, opciones);
    return select;
  };
  const campo = (texto, control) => el(doc, 'label', { class: 'campo' }, el(doc, 'span', {}, texto), control);

  const retiro = selector('tiempo_retiro', MODOS);
  const envio = selector('tiempo_envio', MODOS);
  const franja = selector('franja_minutos', FRANJAS);
  const anticipacion = selector('anticipacion_minutos', ANTICIPACIONES);
  const campoFranja = campo('Cuánto dura cada franja', franja);
  const previa = el(doc, 'ul', {});
  const estado = el(doc, 'p', { role: 'status' });
  const boton = el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Guardar');

  const elegidos = () => ({
    tiempo_retiro: retiro.value,
    tiempo_envio: envio.value,
    franja_minutos: Number(franja.value),
    anticipacion_minutos: Number(anticipacion.value),
  });

  function refrescar() {
    const ajustes = { ...guardados, ...elegidos() };
    const hoy = hoyEnNegocio(ahora());
    const describir = (modo) => {
      const primera = primeraEntrega(ajustes, modo, ahora());
      if (!primera) return 'ningún día en los próximos dos meses';
      const horario = primera.franja ? `, de ${primera.franja.desde} a ${primera.franja.hasta}` : '';
      return tituloDia(primera.fecha, hoy) + horario;
    };
    campoFranja.hidden = ajustes.tiempo_retiro === 'dia' && ajustes.tiempo_envio === 'dia';
    previa.replaceChildren(
      el(doc, 'li', {}, `Retiro: ${describir(ajustes.tiempo_retiro)}`),
      el(doc, 'li', {}, `Envío: ${describir(ajustes.tiempo_envio)}`)
    );
  }

  async function guardar(evento) {
    evento.preventDefault();
    boton.disabled = true;
    estado.textContent = 'Guardando…';
    try {
      // Solo lo que cambió: otra persona pudo tocar el resto mientras tanto.
      const cambios = Object.fromEntries(Object.entries(elegidos()).filter(([clave, valor]) => valor !== guardados[clave]));
      if (Object.keys(cambios).length) guardados = await api('/api/admin-ajustes', { method: 'PATCH', body: cambios });
      llenar(retiro, MODOS);
      llenar(envio, MODOS);
      llenar(franja, FRANJAS);
      llenar(anticipacion, ANTICIPACIONES);
      refrescar();
      estado.textContent = 'Guardado. Ya lo ven tus clientes.';
    } catch (err) {
      estado.textContent = err.message;
    }
    boton.disabled = false;
  }

  contenedor.append(
    el(
      doc,
      'form',
      {
        class: 'ajustes',
        onsubmit: guardar,
        onchange: () => {
          estado.textContent = '';
          refrescar();
        },
      },
      el(doc, 'h2', {}, 'Cuándo puede elegir el cliente'),
      campo('Para retirar', retiro),
      campo('Para envíos', envio),
      campoFranja,
      campo('Anticipación mínima', anticipacion),
      el(
        doc,
        'div',
        { class: 'previa', 'data-previa': true },
        el(doc, 'p', {}, 'Si alguien pide ahora, lo primero que puede elegir es:'),
        previa
      ),
      boton,
      estado,
      el(doc, 'button', { type: 'button', class: 'boton-enlace', onclick: mostrarGuia }, 'Ver la guía de nuevo')
    )
  );
  refrescar();
}
