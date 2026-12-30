import { renderInstalar } from '../instalar.js';
import { hoyEnNegocio, telefonoCanonico, telefonoValido } from '../pedido-reglas.js';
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

export async function renderAjustes(contenedor, { api, ahora, instalador, probarSonido, mostrarGuia }) {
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
  const minimo = el(doc, 'input', { name: 'minimo_mayorista', inputmode: 'numeric', autocomplete: 'off' });
  const telefono = el(doc, 'input', { type: 'tel', name: 'telefono' });
  const llenarTextos = () => {
    minimo.value = guardados.minimo_mayorista?.toLocaleString('es-AR') ?? '';
    telefono.value = telefonoCanonico(guardados.telefono);
  };
  llenarTextos();
  // En pesos enteros, como se escribe acá: "50.000" son cincuenta mil.
  const leerMinimo = () => Number(minimo.value.replace(/,\d{0,2}$/, '').replace(/[$.\s]/g, '')) || null;
  const estado = el(doc, 'p', { role: 'status' });
  const boton = el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Guardar');

  const elegidos = () => ({
    tiempo_retiro: retiro.value,
    tiempo_envio: envio.value,
    franja_minutos: Number(franja.value),
    anticipacion_minutos: Number(anticipacion.value),
    minimo_mayorista: leerMinimo(),
    telefono: telefono.value.trim() || null,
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

  const comparable = (clave, valor) => (clave === 'telefono' ? telefonoCanonico(valor) : (valor ?? null));

  async function guardar(evento) {
    evento.preventDefault();
    const telefonoNuevo = comparable('telefono', telefono.value) !== comparable('telefono', guardados.telefono);
    if (telefonoNuevo && telefono.value.trim() && !telefonoValido(telefono.value)) {
      estado.textContent = 'El WhatsApp tiene que tener código de área y número.';
      return;
    }
    if (minimo.value.trim() && !(leerMinimo() > 0)) {
      estado.textContent = 'La compra mínima tiene que ser un número, por ejemplo 50.000.';
      return;
    }
    boton.disabled = true;
    estado.textContent = 'Guardando…';
    try {
      // Solo lo que cambió: otra persona pudo tocar el resto mientras tanto.
      const cambios = Object.fromEntries(Object.entries(elegidos()).filter(([clave, valor]) => comparable(clave, valor) !== comparable(clave, guardados[clave])));
      if (Object.keys(cambios).length) guardados = await api('/api/admin-ajustes', { method: 'PATCH', body: cambios });
      llenar(retiro, MODOS);
      llenar(envio, MODOS);
      llenar(franja, FRANJAS);
      llenar(anticipacion, ANTICIPACIONES);
      llenarTextos();
      refrescar();
      estado.textContent = 'Guardado. Ya lo ven tus clientes.';
    } catch (err) {
      estado.textContent = err.message;
    }
    boton.disabled = false;
  }

  const instalar = el(doc, 'div', {});
  if (instalador) {
    renderInstalar(instalar, instalador, {
      clase: 'boton-secundario',
      texto: 'Instalar el panel en este dispositivo',
      pasos: 'Abrí esta página en Safari, tocá Compartir y después "Agregar a inicio".',
    });
  }

  const volumen = el(doc, 'p', { class: 'ayuda', role: 'status' });
  const probar = () => {
    probarSonido();
    volumen.textContent = '¿No se escuchó? Subí el volumen multimedia.';
  };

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
      el(doc, 'h2', {}, 'WhatsApp del negocio'),
      el(doc, 'p', { class: 'ayuda' }, 'Es el número al que te escriben desde la tienda. Si lo dejás vacío, la tienda no ofrece WhatsApp.'),
      campo('Número, con código de área', telefono),
      el(doc, 'h2', {}, 'Mayoristas'),
      el(doc, 'p', { class: 'ayuda' }, 'Se cuenta sin el envío. Si lo dejás vacío, no hay mínimo.'),
      campo('Compra mínima ($)', minimo),
      boton,
      estado,
      probarSonido && el(doc, 'h2', {}, 'Sonido de los pedidos'),
      probarSonido && el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: probar }, 'Probar sonido'),
      probarSonido && volumen,
      instalar,
      el(doc, 'button', { type: 'button', class: 'boton-enlace', onclick: mostrarGuia }, 'Ver la guía de nuevo')
    )
  );
  refrescar();
}
