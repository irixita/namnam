import { formatPrecio } from './catalogo.js';
import {
  calcularTotal,
  formatFecha,
  MOTIVO_SIN_TIEMPO,
  normalizarTelefono,
  opcionesEntrega,
  validarFecha,
} from './pedido-reglas.js';

function describirItem(item) {
  return `${item.cantidad}x ${item.nombre}${item.opcionesTexto ? ` (${item.opcionesTexto})` : ''}`;
}

export function renderCarrito(rootEl, { items, config, onCheckout, onRemoveItem, onSesionCerrada, onPreciosViejos }) {
  const doc = rootEl.ownerDocument;
  const estado =
    rootEl.__carritoEstado ??
    (rootEl.__carritoEstado = {
      tipoEntrega: 'retiro',
      fechaValida: false,
      direccionId: null,
      formularioAbierto: false,
      nombre: '',
      telefono: '',
      fecha: '',
      franja: null,
      entregaLista: false,
      direccionTexto: '',
      direcciones: [],
      cuenta: null,
      aviso: '',
    });
  const { mayorista = null } = config;

  // Al ingresar o salir cambia de quién es el pedido: lo elegido se conserva,
  // pero no las direcciones guardadas de la otra cuenta.
  if (estado.cuenta !== (mayorista?.nombre ?? null)) {
    estado.cuenta = mayorista?.nombre ?? null;
    estado.direccionId = null;
    estado.direcciones = [];
  }
  if (mayorista) estado.direcciones = mayorista.direcciones;

  rootEl.innerHTML = '';

  if (!items || items.length === 0) {
    delete rootEl.__carritoEstado;
    return;
  }

  const pricedItems = items.map((item) => ({ precioUnitario: item.precioUnitario, cantidad: item.cantidad }));

  function calcular() {
    return calcularTotal({
      items: pricedItems,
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
    texto.textContent = describirItem(item);
    const quitar = doc.createElement('button');
    quitar.setAttribute('data-remove', '');
    quitar.setAttribute('aria-label', `Quitar ${item.nombre}`);
    quitar.textContent = '×';
    quitar.addEventListener('click', () => onRemoveItem?.(indice));
    linea.append(texto, quitar);
    lista.appendChild(linea);
  });

  barra.append(count, total, abrir);
  cuerpo.appendChild(lista);
  if (faltaParaMinimo() > 0) {
    const minimo = doc.createElement('p');
    minimo.className = 'carrito-minimo';
    minimo.setAttribute('data-minimo', '');
    minimo.textContent = `Te faltan ${formatPrecio(faltaParaMinimo())} para la compra mínima de ${formatPrecio(mayorista.minimo)}.`;
    vistaActiva.appendChild(minimo);
  }
  vistaActiva.appendChild(barra);
  refrescarBarra();

  let formulario = null;
  mostrarFormulario();

  function mostrarFormulario() {
    formulario?.remove();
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
    nombre.value = estado.nombre;

    const telefono = doc.createElement('input');
    telefono.name = 'telefono';
    telefono.type = 'tel';
    telefono.value = estado.telefono;

    const direccionesGuardadas = doc.createElement('div');
    direccionesGuardadas.setAttribute('data-direcciones-guardadas', '');

    const fecha = doc.createElement('input');
    fecha.type = 'date';
    fecha.name = 'fecha';
    fecha.value = estado.fecha;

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

    function refrescarHoras() {
      const modo = estado.tipoEntrega === 'envio' ? config.tiempo_envio : config.tiempo_retiro;
      const { disponible, franjas } = estado.fechaValida
        ? opcionesEntrega({
            fecha: estado.fecha,
            modo,
            horariosAtencion: config.horarios_atencion ?? [],
            franjaMinutos: config.franja_minutos,
            anticipacionMinutos: config.anticipacion_minutos,
            ahora: new Date(),
          })
        : { disponible: false, franjas: [] };

      estado.franja = franjas.find((f) => f.desde === estado.franja?.desde) ?? null;
      const entregaLista = () => disponible && (modo === 'dia' || estado.franja != null);
      estado.entregaLista = entregaLista();

      hora.innerHTML = '';
      const inicial = estado.fechaValida ? 'Elegí un horario' : 'Primero elegí el día';
      for (const [value, texto] of [['', inicial], ...franjas.map((f) => [f.desde, textoFranja(f)])]) {
        const opt = doc.createElement('option');
        opt.value = value;
        opt.textContent = texto;
        hora.appendChild(opt);
      }
      hora.value = estado.franja?.desde ?? '';
      hora.disabled = franjas.length === 0;
      campoHora.style.display = modo === 'dia' ? 'none' : '';
      if (estado.fechaValida) fechaError.textContent = disponible ? '' : MOTIVO_SIN_TIEMPO;
      hora.onchange = () => {
        estado.franja = franjas.find((f) => f.desde === hora.value) ?? null;
        estado.entregaLista = entregaLista();
        actualizarSubmit();
      };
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
      estado.direccionId = null;
      estado.direcciones = [];
      refrescarDirecciones();
      actualizarSubmit();
    });

    direccionTexto.addEventListener('input', () => {
      estado.direccionTexto = direccionTexto.value;
      estado.direccionId = null;
      actualizarSubmit();
    });

    telefono.addEventListener('change', async () => {
      const tel = telefono.value.trim();
      if (!tel) return;
      try {
        const res = await fetch(`/api/cliente?negocio_id=${config.negocioId}&telefono=${encodeURIComponent(tel)}`);
        if (!res.ok) return;
        const data = await res.json();
        nombre.value = data.nombre ?? nombre.value;
        estado.nombre = nombre.value;
        estado.direcciones = data.direcciones ?? [];
        refrescarDirecciones();
        actualizarSubmit();
      } catch {
        // No bloquea el pedido si falla la búsqueda de cliente; el
        // formulario sigue siendo usable a mano.
      }
    });

    tipoEntrega.addEventListener('change', () => {
      estado.tipoEntrega = tipoEntrega.value;
      refrescarEnvio();
      refrescarHoras();
      refrescarBarra();
      refrescarDesglose();
      actualizarSubmit();
    });

    function revisarFecha() {
      const resultado = validarFecha({
        fecha: estado.fecha,
        horariosAtencion: config.horarios_atencion ?? [],
        diasBloqueados: config.dias_bloqueados ?? [],
        horarioCorte: config.horario_corte ?? null,
        ahora: new Date(),
      });
      estado.fechaValida = resultado.valida;
      fechaError.textContent = resultado.valida ? '' : resultado.motivo;
      refrescarHoras();
      actualizarSubmit();
    }

    fecha.addEventListener('change', () => {
      estado.fecha = fecha.value;
      revisarFecha();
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
      revisarFecha();
      refrescarBarra();
      refrescarDesglose();
    }

    submit.addEventListener('click', async () => {
      if (submit.disabled) return;
      submit.disabled = true;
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
            fecha_entrega: fecha.value,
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
        mostrarConfirmacion(data);
      } catch {
        checkoutError.textContent = 'No pudimos registrar el pedido. Probá de nuevo.';
        actualizarSubmit();
      }
    });

    // El nombre y el teléfono de un mayorista los sabe el servidor.
    const cuenta = doc.createElement('p');
    cuenta.className = 'carrito-cuenta';
    cuenta.textContent = `Pedido de ${mayorista?.nombre}`;

    form.append(
      desglose,
      ...(mayorista ? [cuenta] : [campo('Teléfono', telefono), campo('Nombre', nombre)]),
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
    refrescarHoras();
    actualizarSubmit();
    return form;
  }

  function mostrarConfirmacion(data) {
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
