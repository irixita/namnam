import { formatPrecio } from '../catalogo.js';
import { formatFecha, hoyEnNegocio, telefonoCanonico } from '../pedido-reglas.js';
import { el } from './dom.js';
import { renderPedidos } from './pedidos.js';
import { direccionSolicitud, linkInvitacion, telefonoWhatsapp } from './reglas.js';

const RUTA = '/api/admin-mayoristas';
const porcentaje = (n) => `${n.toLocaleString('es-AR')}%`;

const ACCESO = {
  sin_invitar: 'Falta mandarle la invitación.',
  invitado: 'Todavía no creó su contraseña.',
  listo: null,
};

const textoDeuda = ({ debe, debe_pedidos: n }) =>
  n ? `Debe ${formatPrecio(debe)} · ${n === 1 ? '1 pedido entregado' : `${n} pedidos entregados`} sin pagar` : 'No debe nada';

export async function renderMayoristas(contenedor, contexto) {
  const { api, ahora, cambiar, cambiarPedido } = contexto;
  const doc = contenedor.ownerDocument;
  const campo = (texto, control) => el(doc, 'label', { class: 'campo' }, el(doc, 'span', {}, texto), control);
  const campoDescuento = (valor) =>
    el(doc, 'input', { type: 'number', name: 'descuento_pct', min: '0.1', max: '99', step: 'any', inputmode: 'decimal', required: true, value: valor });

  // Corre una acción con el botón bloqueado y muestra el error si falla.
  const alTocar = (error, accion) => async (evento) => {
    evento.preventDefault();
    const boton = evento.submitter ?? evento.currentTarget;
    boton.disabled = true;
    error.textContent = '';
    try {
      await accion();
    } catch (err) {
      error.textContent = err.message;
    }
    boton.disabled = false;
  };

  let datos = await api(RUTA);
  const leer = async (id) => {
    datos = await api(RUTA);
    return datos.mayoristas.find((m) => m.id === id);
  };

  function fila(m, { invitarYa = false } = {}) {
    const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
    const deuda = el(doc, 'p', { class: 'mayorista__deuda' });
    const enCamino = el(doc, 'p', { class: 'ayuda' });
    const pedidos = el(doc, 'div', {});
    const invitacion = el(doc, 'div', {});
    const acceso = el(doc, 'p', { class: 'ayuda' });

    const mostrarSaldo = (actual) => {
      deuda.textContent = textoDeuda(actual);
      deuda.classList.toggle('mayorista__deuda--si', actual.debe_pedidos > 0);
      enCamino.textContent = actual.en_camino_pedidos ? `En camino ${formatPrecio(actual.en_camino)}, todavía sin entregar` : '';
      enCamino.hidden = !enCamino.textContent;
    };
    const mostrarAcceso = (estado) => {
      acceso.textContent = m.activo ? (ACCESO[estado] ?? '') : '';
      acceso.hidden = !acceso.textContent;
    };

    const guardar = async (cambios) => {
      await cambiar(`${RUTA}?id=${m.id}`, cambios);
      nodo.replaceWith(fila(await leer(m.id)));
    };

    async function invitar() {
      // Desde ahora: una recarga a mitad de camino borraría el botón.
      invitacion.setAttribute('data-en-uso', '');
      let token;
      try {
        ({ token } = await cambiar(`${RUTA}?id=${m.id}&accion=invitar`, undefined, 'POST'));
      } catch (err) {
        invitacion.toggleAttribute('data-en-uso', invitacion.hasChildNodes());
        throw err;
      }
      invitacion.replaceChildren(
        el(doc, 'p', { class: 'ayuda' }, 'La invitación está lista. Sirve una sola vez y vence en 7 días.'),
        el(
          doc,
          'a',
          {
            class: 'boton-principal',
            href: linkInvitacion(m, datos.negocio.nombre, doc.defaultView.location.origin, token),
            target: '_blank',
            rel: 'noopener',
          },
          'Mandar por WhatsApp'
        )
      );
      if (m.acceso !== 'listo') mostrarAcceso('invitado');
    }

    async function alternarPedidos() {
      if (pedidos.hasChildNodes()) {
        pedidos.removeAttribute('data-en-uso');
        pedidos.replaceChildren();
      } else {
        const { negocio, pedidos: lista } = await api(`/api/admin-pedidos?por_cobrar=${m.id}`);
        pedidos.setAttribute('data-en-uso', '');
        renderPedidos(pedidos, {
          pedidos: lista,
          hoy: hoyEnNegocio(ahora()),
          negocioNombre: negocio.nombre,
          onCambiar: async (id, cuerpo) => {
            const pedido = await cambiarPedido(id, cuerpo);
            await leer(m.id).then(mostrarSaldo, () => {
              error.textContent = 'El pedido se guardó, pero no pudimos actualizar lo que debe.';
            });
            return pedido;
          },
          agrupar: (actuales) =>
            actuales.length ? [{ clave: 'por-cobrar', titulo: 'Pedidos sin pagar', pedidos: actuales, suelto: true }] : [],
          vacio: 'No tiene pedidos sin pagar.',
        });
      }
      verPedidos.textContent = pedidos.hasChildNodes() ? 'Ocultar pedidos' : 'Ver pedidos';
    }

    const boton = (texto, accion, clase = 'boton-secundario') =>
      el(doc, 'button', { type: 'button', class: clase, onclick: alTocar(error, accion) }, texto);
    const verPedidos = boton('Ver pedidos', alternarPedidos);
    const descuento = campoDescuento(m.descuento_pct);
    const nombre = el(doc, 'input', { name: 'nombre', required: true, autocomplete: 'off', value: m.nombre });
    const telefono = el(doc, 'input', { name: 'telefono', type: 'tel', required: true, autocomplete: 'off', value: telefonoCanonico(m.telefono) });

    // Solo lo que cambió: otra persona pudo tocar el resto mientras tanto.
    async function corregir() {
      const cambios = {};
      if (nombre.value.trim() !== m.nombre) cambios.nombre = nombre.value;
      if (telefonoCanonico(telefono.value) !== telefonoCanonico(m.telefono)) cambios.telefono = telefono.value;
      if (Number(descuento.value) !== m.descuento_pct) cambios.descuento_pct = Number(descuento.value);
      if (Object.keys(cambios).length) await guardar(cambios);
    }

    const opciones = m.activo
      ? [
          el(
            doc,
            'form',
            { class: 'mayorista__datos', onsubmit: alTocar(error, corregir) },
            campo('Nombre', nombre),
            campo('Teléfono', telefono),
            el(doc, 'p', { class: 'ayuda' }, 'Si cambiás el teléfono, va a necesitar una invitación nueva.'),
            campo('Descuento (%)', descuento),
            el(doc, 'button', { type: 'submit', class: 'boton-secundario' }, 'Guardar cambios')
          ),
          m.acceso === 'listo' && el(doc, 'p', { class: 'ayuda' }, '¿Olvidó su contraseña? Con una invitación nueva crea otra.'),
          m.acceso === 'listo' && boton('Crear invitación', invitar),
          boton(
            'Quitar acceso',
            async () => {
              const pregunta = `¿Quitarle el acceso a ${m.nombre}? Deja de ver los precios mayoristas ahora mismo. Lo que debe no se borra.`;
              if (doc.defaultView.confirm(pregunta)) await guardar({ activo: false });
            },
            'boton-peligro'
          ),
        ]
      : [boton('Volver a darle acceso', () => guardar({ activo: true }))];

    const nodo = el(
      doc,
      'li',
      { class: 'mayorista', 'data-mayorista': m.id },
      el(
        doc,
        'div',
        {},
        el(doc, 'strong', {}, m.nombre),
        m.activo
          ? el(doc, 'span', { class: 'marca' }, `${porcentaje(m.descuento_pct)} menos`)
          : el(doc, 'span', { class: 'marca sin-stock' }, 'Sin acceso')
      ),
      deuda,
      enCamino,
      acceso,
      error,
      invitacion,
      m.activo && m.acceso !== 'listo' && boton('Crear invitación', invitar),
      m.debe_pedidos + m.en_camino_pedidos > 0 && verPedidos,
      pedidos,
      el(
        doc,
        'details',
        {},
        el(doc, 'summary', {}, 'Más opciones'),
        el(
          doc,
          'div',
          { class: 'pedido__acciones' },
          el(
            doc,
            'a',
            { class: 'boton-secundario', href: `https://wa.me/${telefonoWhatsapp(m.telefono)}`, target: '_blank', rel: 'noopener' },
            'Escribir por WhatsApp'
          ),
          opciones
        )
      )
    );
    mostrarSaldo(m);
    mostrarAcceso(m.acceso);
    if (invitarYa) {
      invitar().catch((err) => {
        error.textContent = err.message;
      });
    }
    return nodo;
  }

  // Quien pidió ser mayorista. Autorizar crea la cuenta y deja lista la invitación.
  function solicitud(s) {
    const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
    const descuento = campoDescuento();
    const autorizar = async () => {
      nodo.setAttribute('data-en-uso', '');
      const { id } = await cambiar(RUTA, { nombre: s.nombre, telefono: s.telefono, descuento_pct: Number(descuento.value) }, 'POST');
      nodo.removeAttribute('data-en-uso');
      await actualizar();
      dibujarLista(id);
    };
    const rechazar = async () => {
      if (!doc.defaultView.confirm(`¿Rechazar a ${s.nombre}? Sale de esta lista y no se le avisa nada.`)) return;
      await cambiar(`${RUTA}?solicitud=${s.id}`, undefined, 'DELETE');
      nodo.removeAttribute('data-en-uso');
      await actualizar();
      dibujarLista();
    };
    const nodo = el(
      doc,
      'li',
      { class: 'mayorista', 'data-solicitud': s.id, oninput: () => nodo.setAttribute('data-en-uso', '') },
      el(doc, 'div', {}, el(doc, 'strong', {}, s.nombre), el(doc, 'span', { class: 'marca' }, 'Quiere ser mayorista')),
      el(doc, 'p', { class: 'ayuda' }, `${s.telefono} · Lo pidió el ${formatFecha(hoyEnNegocio(new Date(s.creado_en)))}`),
      el(
        doc,
        'form',
        { class: 'mayorista__datos', onsubmit: alTocar(error, autorizar) },
        campo('Descuento que le vas a dar (%)', descuento),
        el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Autorizar')
      ),
      el(
        doc,
        'a',
        { class: 'boton-secundario', href: `https://wa.me/${telefonoWhatsapp(s.telefono)}`, target: '_blank', rel: 'noopener' },
        'Escribir por WhatsApp'
      ),
      el(doc, 'button', { type: 'button', class: 'boton-peligro', onclick: alTocar(error, rechazar) }, 'Rechazar'),
      error
    );
    return nodo;
  }

  // El link para pasarle a quien quiere comprar por mayor.
  function compartir() {
    const direccion = direccionSolicitud(doc.defaultView.location.origin);
    const copiar = el(doc, 'button', { type: 'button', class: 'boton-secundario', onclick: alCopiar }, 'Copiar link');
    async function alCopiar() {
      try {
        await doc.defaultView.navigator.clipboard.writeText(direccion);
        copiar.textContent = 'Copiado';
      } catch {
        doc.defaultView.prompt('Copiá este link:', direccion);
      }
    }
    const texto = `Hola! Para comprar por mayor en ${datos.negocio.nombre}, pedí tu acceso acá: ${direccion}`;
    return el(
      doc,
      'div',
      { class: 'compartir' },
      el(doc, 'p', {}, el(doc, 'strong', {}, 'Link para pedir acceso')),
      el(doc, 'p', { class: 'ayuda' }, 'Pasáselo a quien quiera comprar por mayor. Deja sus datos y aparece acá: hasta que lo autorices, no ve ningún precio mayorista.'),
      el(
        doc,
        'div',
        { class: 'compartir__botones' },
        copiar,
        el(doc, 'a', { class: 'boton-secundario', href: `https://wa.me/?text=${encodeURIComponent(texto)}`, target: '_blank', rel: 'noopener' }, 'Mandar por WhatsApp')
      )
    );
  }

  const vacio = el(doc, 'p', { class: 'ayuda' }, 'Todavía no registraste mayoristas.');
  const lista = el(doc, 'ul', { class: 'filas' });
  const solicitudes = el(doc, 'ul', { class: 'filas' });
  function dibujarLista(recien) {
    vacio.hidden = datos.mayoristas.length + datos.solicitudes.length > 0;
    solicitudes.replaceChildren(...datos.solicitudes.map(solicitud));
    solicitudes.hidden = !datos.solicitudes.length;
    lista.replaceChildren(...datos.mayoristas.map((m) => fila(m, { invitarYa: m.id === recien })));
    if (recien) lista.querySelector(`[data-mayorista="${recien}"]`)?.scrollIntoView?.({ block: 'center' });
  }
  async function actualizar() {
    try {
      datos = await api(RUTA);
    } catch {
      throw new Error('Se guardó, pero no pudimos actualizar la lista. Recargá la página para verlo.');
    }
  }

  const nombre = el(doc, 'input', { name: 'nombre', required: true, autocomplete: 'off' });
  const telefono = el(doc, 'input', { name: 'telefono', type: 'tel', required: true, autocomplete: 'off' });
  const descuento = campoDescuento();
  const errorAgregar = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const abrir = el(doc, 'button', { type: 'button', class: 'boton-secundario con-mas', onclick: () => mostrarFormulario(true) }, 'Agregar mayorista');

  async function agregar() {
    const nuevo = { nombre: nombre.value, telefono: telefono.value, descuento_pct: Number(descuento.value) };
    await cambiar(RUTA, nuevo, 'POST');
    await actualizar();
    formulario.reset();
    mostrarFormulario(false);
    dibujarLista();
  }

  const formulario = el(
    doc,
    'form',
    { class: 'mayorista-nuevo', 'data-agregar': true, onsubmit: alTocar(errorAgregar, agregar) },
    campo('Nombre', nombre),
    campo('Teléfono', telefono),
    campo('Descuento (%)', descuento),
    errorAgregar,
    el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Guardar mayorista'),
    el(doc, 'button', { type: 'button', class: 'boton-chico', onclick: () => mostrarFormulario(false) }, 'Cancelar')
  );
  function mostrarFormulario(visible) {
    formulario.hidden = !visible;
    formulario.toggleAttribute('data-en-uso', visible);
    abrir.hidden = visible;
    errorAgregar.textContent = '';
    if (visible) nombre.focus();
  }

  mostrarFormulario(false);
  dibujarLista();
  contenedor.append(
    el(
      doc,
      'section',
      { class: 'grupo' },
      el(doc, 'h2', {}, 'Mayoristas'),
      el(doc, 'p', { class: 'ayuda' }, 'Entran a la tienda con su contraseña y ven su propio precio. No se suma a tus promos: pagan el menor de los dos.'),
      solicitudes,
      vacio,
      lista,
      el(doc, 'div', { class: 'mayoristas__agregar' }, abrir, formulario),
      compartir()
    )
  );
}
