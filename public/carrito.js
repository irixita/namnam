import { alVolverAtras } from './atras.js';
import { formatPrecio } from './catalogo.js';
import { crearContador, crearTacho } from './contador.js';
import { ajustable, conCantidad } from './items.js';
import {
  calcularTotal,
  diasDeEntrega,
  formatFecha,
  hoyEnNegocio,
  nombreDelDia,
  normalizarTelefono,
  telefonoValido,
} from './pedido-reglas.js';
import { porRenglones } from './opciones.js';
import { crearRecuerdo } from './recuerdo.js';

function describirItem(item) {
  return `${item.cantidad}x ${item.nombre}${item.opcionesTexto ? ` (${item.opcionesTexto})` : ''}`;
}

// Con el pedido abierto, "atrás" vuelve a la tienda. El carrito se redibuja
// seguido: toca el botón que esté a la vista en ese momento.
function marcarAbierto(rootEl, abierto) {
  if (!abierto) {
    rootEl.__soltarAtras?.();
    rootEl.__soltarAtras = null;
    return;
  }
  rootEl.__soltarAtras ??= alVolverAtras(rootEl.ownerDocument.defaultView, () =>
    rootEl.querySelector('[data-seguir], [data-abrir-checkout]').click()
  );
}

export function renderCarrito(rootEl, { items, config, onCheckout, onRemoveItem, onCantidad, onSesionCerrada, onPreciosViejos }) {
  const doc = rootEl.ownerDocument;
  const estado =
    rootEl.__carritoEstado ??
    (rootEl.__carritoEstado = {
      tipoEntrega: 'retiro',
      direccionId: null,
      formularioAbierto: false,
      nombre: '',
      telefono: '',
      fecha: '',
      diaElegido: false,
      franja: null,
      entregaLista: false,
      direccionTexto: '',
      direcciones: [],
      cuenta: null,
      aviso: '',
    });
  const { mayorista = null } = config;
  const recuerdo = crearRecuerdo(doc.defaultView, config.negocioId);

  // Al ingresar o salir cambia de quién es el pedido: lo elegido se conserva,
  // pero no las direcciones de la otra cuenta ni la recordada en el celular.
  if (estado.cuenta !== (mayorista?.nombre ?? null)) {
    if (estado.cuenta || estado.direccionTexto === estado.recordado?.direccion) estado.direccionTexto = '';
    estado.recordado = undefined;
    estado.cuenta = mayorista?.nombre ?? null;
    estado.direccionId = null;
    estado.direcciones = [];
  }
  if (mayorista) estado.direcciones = mayorista.direcciones;
  else if (estado.recordado === undefined) {
    estado.recordado = recuerdo.leer();
    estado.nombre ||= estado.recordado?.nombre ?? '';
    estado.telefono ||= estado.recordado?.telefono ?? '';
    estado.direccionTexto ||= estado.recordado?.direccion ?? '';
  }

  rootEl.innerHTML = '';

  if (!items || items.length === 0) {
    delete rootEl.__carritoEstado;
    marcarAbierto(rootEl, false);
    return;
  }

  // Lo pone el formulario mientras está abierto.
  let alCambiarItems = null;

  function calcular() {
    return calcularTotal({
      items,
      costoEnvio: config.envio_costo ?? 0,
      envioGratisDesde: config.envio_gratis_desde ?? null,
      descuentoPagoPct: config.descuento_pago_pct ?? 0,
      tipoEntrega: estado.tipoEntrega,
    });
  }

  const faltaParaMinimo = () => (mayorista ? Math.max(0, (mayorista.minimo ?? 0) - calcular().subtotal) : 0);

  const resumenItems = () => items.map(describirItem).join(', ');

  function describirEntrega(franja) {
    return {
      entrega: estado.tipoEntrega === 'envio' ? `Envío a ${estado.direccionTexto}` : 'Retiro en el local',
      cuando: formatFecha(estado.fecha) + (franja ? `, de ${franja.desde} a ${franja.hasta} hs` : ''),
    };
  }

  function linkWhatsapp(texto) {
    return `https://wa.me/${normalizarTelefono(config.telefono)}?text=${encodeURIComponent(texto)}`;
  }

  function crearLinkWhatsapp(texto) {
    const link = doc.createElement('a');
    link.setAttribute('data-whatsapp-link', '');
    link.textContent = texto;
    return link;
  }

  // Un solo bloque fijo abajo (lista y formulario, con la barra al pie), para
  // que las partes se apilen en lugar de taparse entre sí.
  const vistaActiva = doc.createElement('div');
  vistaActiva.className = 'carrito-panel';
  const cuerpo = doc.createElement('div');
  cuerpo.className = 'carrito-cuerpo';
  vistaActiva.appendChild(cuerpo);
  rootEl.appendChild(vistaActiva);

  const barra = doc.createElement('div');
  barra.className = 'carrito-barra';

  const total = doc.createElement('span');
  total.setAttribute('data-total', '');

  const count = doc.createElement('span');
  count.setAttribute('data-count', '');

  function refrescarBarra() {
    const cantidadTotal = items.reduce((acc, i) => acc + i.cantidad, 0);
    count.textContent = `${cantidadTotal} producto${cantidadTotal === 1 ? '' : 's'}`;
    total.textContent = formatPrecio(calcular().total);
  }

  function refrescarMinimo() {
    vistaActiva.querySelector('[data-minimo]')?.remove();
    if (faltaParaMinimo() === 0) return;
    const minimo = doc.createElement('p');
    minimo.className = 'carrito-minimo';
    minimo.setAttribute('data-minimo', '');
    minimo.textContent = `Te faltan ${formatPrecio(faltaParaMinimo())} para la compra mínima de ${formatPrecio(mayorista.minimo)}.`;
    barra.before(minimo);
  }

  // Sin redibujar: se perdería el foco del número que se está escribiendo.
  function cambiarCantidad(indice, cantidad) {
    if (cantidad === 0) {
      onRemoveItem?.(indice);
      return;
    }
    items = items.map((item, i) => (i === indice ? conCantidad(item, cantidad) : item));
    onCantidad(indice, cantidad);
    refrescarBarra();
    refrescarMinimo();
    alCambiarItems?.();
  }

  const abrir = doc.createElement('button');
  abrir.setAttribute('data-abrir-checkout', '');
  abrir.addEventListener('click', () => {
    estado.formularioAbierto = !estado.formularioAbierto;
    mostrarFormulario();
    formulario?.scrollIntoView?.({ block: 'start' });
  });

  const lista = doc.createElement('div');
  lista.setAttribute('data-items', '');
  items.forEach((item, indice) => {
    const linea = doc.createElement('div');
    linea.setAttribute('data-item', '');
    const texto = doc.createElement('span');
    texto.className = 'carrito-nombre';
    texto.textContent = describirItem(item);
    linea.append(texto);
    if (onCantidad && ajustable(item)) {
      const sabor = item.unidades ? item.opcionesTexto : item.opcionesTexto?.replace(/^\d+ /, '');
      const nombre = item.nombre + (sabor ? ` (${sabor})` : '');
      texto.textContent = item.unidades ? item.nombre : nombre;
      if (item.unidades) {
        const mezcla = doc.createElement('small');
        mezcla.textContent = porRenglones(sabor);
        texto.append(mezcla);
      }
      linea.append(crearContador(doc, { cantidad: item.cantidad, nombre, alCambiar: (n) => cambiarCantidad(indice, n) }).nodo);
    }
    const quitar = crearTacho(doc, `Quitar ${item.nombre}`, () => onRemoveItem?.(indice));
    quitar.setAttribute('data-remove', '');
    linea.append(quitar);
    lista.appendChild(linea);
  });

  barra.append(count, total, abrir);
  cuerpo.appendChild(lista);
  vistaActiva.appendChild(barra);
  refrescarBarra();
  refrescarMinimo();

  let formulario = null;
  mostrarFormulario();

  function mostrarFormulario() {
    marcarAbierto(rootEl, estado.formularioAbierto);
    formulario?.remove();
    alCambiarItems = null;
    formulario = estado.formularioAbierto ? construirFormulario() : null;
    if (formulario) cuerpo.appendChild(formulario);
    vistaActiva.classList.toggle('carrito-panel--abierto', estado.formularioAbierto);
    abrir.textContent = estado.formularioAbierto ? 'Seguir eligiendo' : 'Confirmar pedido';
    abrir.setAttribute('aria-expanded', String(estado.formularioAbierto));
  }

  function construirFormulario() {
    const form = doc.createElement('div');
    form.className = 'carrito-form';

    const desglose = doc.createElement('p');
    desglose.setAttribute('data-desglose', '');

    function refrescarDesglose() {
      const r = calcular();
      const partes = [`Subtotal: ${formatPrecio(r.subtotal)}`];
      if (r.descuentoPago > 0) partes.push(`Descuento: -${formatPrecio(r.descuentoPago)}`);
      if (estado.tipoEntrega === 'envio') partes.push(`Envío: ${formatPrecio(r.costoEnvio)}`);
      partes.push(`Total: ${formatPrecio(r.total)}`);
      desglose.textContent = partes.join(' · ');
    }

    const nombre = doc.createElement('input');
    nombre.name = 'nombre';
    nombre.autocomplete = 'name';
    nombre.value = estado.nombre;

    const telefono = doc.createElement('input');
    telefono.name = 'telefono';
    telefono.type = 'tel';
    telefono.autocomplete = 'tel';
    telefono.value = estado.telefono;

    const telefonoAviso = doc.createElement('p');
    telefonoAviso.setAttribute('data-telefono-aviso', '');
    telefonoAviso.setAttribute('role', 'status');

    const direccionesGuardadas = doc.createElement('div');
    direccionesGuardadas.setAttribute('data-direcciones-guardadas', '');

    const fecha = doc.createElement('select');
    fecha.name = 'fecha';

    const hora = doc.createElement('select');
    hora.name = 'hora';

    const fechaError = doc.createElement('p');
    fechaError.setAttribute('data-fecha-error', '');

    const tipoEntrega = doc.createElement('select');
    tipoEntrega.name = 'tipo_entrega';
    for (const [value, label] of [['retiro', 'Retiro'], ['envio', 'Envío']]) {
      const opt = doc.createElement('option');
      opt.value = value;
      opt.textContent = label;
      tipoEntrega.appendChild(opt);
    }
    tipoEntrega.value = estado.tipoEntrega;

    const direccionTexto = doc.createElement('input');
    direccionTexto.name = 'direccion';
    direccionTexto.autocomplete = 'street-address';
    direccionTexto.value = estado.direccionTexto;

    const checkoutError = doc.createElement('p');
    checkoutError.setAttribute('data-checkout-error', '');
    // Lo que había que decir antes de redibujar con los precios nuevos.
    checkoutError.textContent = estado.aviso;
    estado.aviso = '';

    // Solo aparece si se llegó al límite de pedidos: el cliente igual puede pedir.
    const porWhatsapp = doc.createElement('div');

    function refrescarPorWhatsapp() {
      const link = porWhatsapp.firstChild;
      if (!link) return;
      const { entrega, cuando } = describirEntrega(estado.franja);
      link.href = linkWhatsapp(
        `Hola! Quiero hacer este pedido: ${resumenItems()}. Para el ${cuando}. ${entrega}. A nombre de ${mayorista?.nombre ?? estado.nombre.trim()}. Total: ${formatPrecio(calcular().total)}`
      );
    }

    function ofrecerWhatsapp() {
      if (!config.telefono) return;
      porWhatsapp.replaceChildren(crearLinkWhatsapp('Mandar el pedido por WhatsApp'));
      refrescarPorWhatsapp();
    }

    const submit = doc.createElement('button');
    submit.setAttribute('data-submit', '');
    submit.className = 'boton-principal';
    submit.textContent = 'Enviar pedido';
    submit.disabled = true;

    function campo(texto, control) {
      const etiqueta = doc.createElement('label');
      etiqueta.className = 'campo';
      const nombreCampo = doc.createElement('span');
      nombreCampo.textContent = texto;
      etiqueta.append(nombreCampo, control);
      return etiqueta;
    }

    const bloqueEnvio = doc.createElement('div');
    bloqueEnvio.append(direccionesGuardadas, campo('Dirección', direccionTexto));

    const textoFranja = (f) => `${f.desde} a ${f.hasta} hs`;

    const campoHora = campo('¿En qué horario?', hora);

    function llenar(select, opciones, valor) {
      select.replaceChildren(
        ...opciones.map(([value, texto]) => {
          const opt = doc.createElement('option');
          opt.value = value;
          opt.textContent = texto;
          return opt;
        })
      );
      select.value = valor;
    }

    let franjas = [];
    // Los días dependen de si es retiro o envío, y las franjas, del día.
    function refrescarEntrega() {
      const modo = estado.tipoEntrega === 'envio' ? config.tiempo_envio : config.tiempo_retiro;
      const ahora = new Date();
      const hoy = hoyEnNegocio(ahora);
      const dias = diasDeEntrega(config, modo, ahora);
      // Mientras no se elija otro ni se envíe, va el primero disponible.
      if (!estado.diaElegido) estado.fecha = dias[0]?.fecha ?? '';
      const elegido = dias.find((d) => d.fecha === estado.fecha);
      franjas = elegido?.franjas ?? [];

      fechaError.textContent = '';
      if (!dias.length) fechaError.textContent = 'No hay días disponibles por ahora.';
      else if (estado.fecha && !elegido) fechaError.textContent = 'El día que habías elegido ya no está disponible. Elegí otro.';
      estado.fecha = elegido?.fecha ?? '';
      estado.franja = franjas.find((f) => f.desde === estado.franja?.desde) ?? null;
      estado.entregaLista = Boolean(elegido) && (modo === 'dia' || estado.franja != null);

      llenar(fecha, [['', 'Elegí un día'], ...dias.map((d) => [d.fecha, nombreDelDia(d.fecha, hoy)])], estado.fecha);
      fecha.disabled = !dias.length;
      const inicial = elegido ? 'Elegí un horario' : 'Primero elegí el día';
      llenar(hora, [['', inicial], ...franjas.map((f) => [f.desde, textoFranja(f)])], estado.franja?.desde ?? '');
      hora.disabled = !franjas.length;
      campoHora.style.display = modo === 'dia' ? 'none' : '';
    }

    function refrescarEnvio() {
      bloqueEnvio.style.display = tipoEntrega.value === 'envio' ? '' : 'none';
    }

    function refrescarDirecciones() {
      direccionesGuardadas.innerHTML = '';
      for (const dir of estado.direcciones) {
        const op = doc.createElement('button');
        op.setAttribute('data-direccion-guardada', '');
        op.setAttribute('data-direccion-id', String(dir.id));
        op.textContent = `${dir.etiqueta}: ${dir.direccion}`;
        op.addEventListener('click', () => {
          estado.direccionId = dir.id;
          direccionTexto.value = dir.direccion;
          estado.direccionTexto = dir.direccion;
          actualizarSubmit();
        });
        direccionesGuardadas.appendChild(op);
      }
    }

    function actualizarSubmit() {
      const requiereDireccion = tipoEntrega.value === 'envio';
      const listo =
        (mayorista ? faltaParaMinimo() === 0 : nombre.value.trim() !== '' && telefono.value.trim() !== '') &&
        estado.entregaLista &&
        (!requiereDireccion || direccionTexto.value.trim() !== '');
      submit.disabled = !listo;
    }

    nombre.addEventListener('input', () => {
      estado.nombre = nombre.value;
      actualizarSubmit();
    });

    telefono.addEventListener('input', () => {
      estado.telefono = telefono.value;
      actualizarSubmit();
    });

    direccionTexto.addEventListener('input', () => {
      estado.direccionTexto = direccionTexto.value;
      estado.direccionId = null;
      actualizarSubmit();
    });

    // Solo avisa: puede ser un número de otro país.
    telefono.addEventListener('change', () => {
      telefonoAviso.textContent =
        !telefono.value.trim() || telefonoValido(telefono.value)
          ? ''
          : 'Revisá el teléfono: con el código de área tiene que tener 10 números.';
    });

    tipoEntrega.addEventListener('change', () => {
      estado.tipoEntrega = tipoEntrega.value;
      refrescarEnvio();
      refrescarEntrega();
      refrescarBarra();
      refrescarDesglose();
      actualizarSubmit();
    });

    fecha.addEventListener('change', () => {
      estado.fecha = fecha.value;
      estado.diaElegido = true;
      refrescarEntrega();
      actualizarSubmit();
    });

    hora.addEventListener('change', () => {
      estado.franja = franjas.find((f) => f.desde === hora.value) ?? null;
      estado.diaElegido = true;
      estado.entregaLista = estado.franja != null;
      actualizarSubmit();
    });

    // El dueño pudo cambiar los ajustes con esta página abierta: se vuelven a
    // pedir y se redibujan los horarios, sin perder lo que ya se cargó.
    async function actualizarConfig() {
      try {
        const res = await fetch(`/api/catalogo?negocio_id=${config.negocioId}`);
        if (!res.ok) return;
        Object.assign(config, (await res.json()).negocio);
      } catch {
        return;
      }
      refrescarEntrega();
      actualizarSubmit();
      refrescarBarra();
      refrescarDesglose();
    }

    submit.addEventListener('click', async () => {
      if (submit.disabled) return;
      submit.disabled = true;
      estado.diaElegido = true;
      checkoutError.textContent = '';
      porWhatsapp.replaceChildren();
      try {
        const res = await fetch('/api/pedidos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            negocio_id: config.negocioId,
            ...(mayorista
              ? { como_mayorista: true }
              : { cliente_nombre: nombre.value.trim(), cliente_telefono: telefono.value.trim() }),
            tipo_entrega: estado.tipoEntrega,
            direccion:
              estado.tipoEntrega === 'envio'
                ? { id: estado.direccionId ?? undefined, etiqueta: 'Dirección', direccion: direccionTexto.value.trim() }
                : null,
            fecha_entrega: estado.fecha,
            total_visto: calcular().total,
            hora_entrega: estado.franja?.desde ?? null,
            items: items.map((item) => ({
              producto_id: item.productoId,
              cantidad: item.cantidad,
              opciones: item.opciones ?? {},
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          checkoutError.textContent = data.error ?? 'No pudimos registrar el pedido. Probá de nuevo.';
          if (data.codigo === 'entrega') await actualizarConfig();
          if (data.codigo === 'precio' && onPreciosViejos) {
            estado.aviso = checkoutError.textContent;
            await onPreciosViejos();
            return;
          }
          if (data.codigo === 'sesion') onSesionCerrada?.(data.error);
          if (res.status === 429) ofrecerWhatsapp();
          actualizarSubmit();
          return;
        }
        const recordados =
          !mayorista &&
          recuerdo.guardar({ nombre: nombre.value.trim(), telefono: telefono.value.trim(), direccion: direccionTexto.value.trim() });
        mostrarConfirmacion(data, recordados);
      } catch {
        checkoutError.textContent = 'No pudimos registrar el pedido. Probá de nuevo.';
        actualizarSubmit();
      }
    });

    // El nombre y el teléfono de un mayorista los sabe el servidor.
    const cuenta = doc.createElement('p');
    cuenta.className = 'carrito-cuenta';
    cuenta.textContent = `Pedido de ${mayorista?.nombre}`;

    // Por si el celular es compartido.
    function crearRecordado() {
      const cartel = doc.createElement('div');
      cartel.className = 'carrito-recordado';
      cartel.setAttribute('data-recordado', '');
      const texto = doc.createElement('span');
      texto.textContent = 'Cargamos los datos de tu último pedido.';
      const olvidar = doc.createElement('button');
      olvidar.type = 'button';
      olvidar.setAttribute('data-no-soy-yo', '');
      olvidar.textContent = 'No soy yo';
      olvidar.addEventListener('click', () => {
        recuerdo.borrar();
        estado.recordado = null;
        estado.nombre = nombre.value = '';
        estado.telefono = telefono.value = '';
        estado.direccionTexto = direccionTexto.value = '';
        telefonoAviso.textContent = '';
        cartel.remove();
        refrescarPorWhatsapp();
        actualizarSubmit();
        telefono.focus();
      });
      cartel.append(texto, olvidar);
      return cartel;
    }

    form.append(
      desglose,
      ...(estado.recordado && !mayorista ? [crearRecordado()] : []),
      ...(mayorista ? [cuenta] : [campo('Teléfono', telefono), telefonoAviso, campo('Nombre', nombre)]),
      campo('¿Para qué día?', fecha),
      fechaError,
      campoHora,
      campo('Entrega', tipoEntrega),
      bloqueEnvio,
      checkoutError,
      porWhatsapp,
      submit
    );
    // Al final de la cadena de eventos: los campos ya actualizaron `estado`.
    form.addEventListener('input', refrescarPorWhatsapp);
    form.addEventListener('change', refrescarPorWhatsapp);
    refrescarDesglose();
    refrescarDirecciones();
    refrescarEnvio();
    refrescarEntrega();
    actualizarSubmit();
    alCambiarItems = () => {
      refrescarDesglose();
      refrescarPorWhatsapp();
      actualizarSubmit();
    };
    return form;
  }

  function mostrarConfirmacion(data, recordados) {
    vistaActiva.remove();

    const confirmacion = doc.createElement('div');
    confirmacion.setAttribute('data-confirmacion', '');
    confirmacion.setAttribute('role', 'status');
    confirmacion.tabIndex = -1;

    const mensaje = doc.createElement('p');
    mensaje.textContent = `¡Pedido confirmado! Total: ${formatPrecio(data.total)}`;
    confirmacion.appendChild(mensaje);

    // Lo que guardó el servidor, que es lo que ve el dueño.
    const { entrega, cuando } = describirEntrega(
      data.entrega_desde ? { desde: data.entrega_desde, hasta: data.entrega_hasta } : null
    );
    const detalle = doc.createElement('p');
    detalle.className = 'confirmacion-detalle';
    detalle.textContent = `${entrega} · ${cuando}`;
    confirmacion.appendChild(detalle);

    if (config.telefono) {
      const link = crearLinkWhatsapp('Avisar por WhatsApp (opcional)');
      link.href = linkWhatsapp(
        `Hola! Te paso mi pedido: ${resumenItems()}. Para el ${cuando}. ${entrega}. Total: ${formatPrecio(data.total)}`
      );
      confirmacion.appendChild(link);
    }

    if (recordados) {
      const nota = doc.createElement('p');
      nota.className = 'confirmacion-nota';
      nota.textContent = 'La próxima vez, tus datos ya van a estar cargados en este dispositivo.';
      confirmacion.appendChild(nota);
    }

    const seguir = doc.createElement('button');
    seguir.setAttribute('data-seguir', '');
    seguir.textContent = 'Hacer otro pedido';
    seguir.addEventListener('click', () => {
      confirmacion.remove();
      onCheckout();
    });
    confirmacion.appendChild(seguir);

    rootEl.appendChild(confirmacion);
    confirmacion.focus();
  }
}
