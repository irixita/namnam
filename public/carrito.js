import { formatPrecio } from './catalogo.js';
import { calcularTotal, validarFecha } from './pedido-reglas.js';

export function renderCarrito(rootEl, { items, config, onCheckout }) {
  const doc = rootEl.ownerDocument;
  rootEl.innerHTML = '';

  if (!items || items.length === 0) return;

  const estado = { tipoEntrega: 'retiro', fechaValida: false, direccionId: null };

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
  abrir.textContent = 'Confirmar pedido';

  barra.append(count, total, abrir);
  rootEl.appendChild(barra);
  refrescarBarra();

  let formulario = null;

  abrir.addEventListener('click', () => {
    if (formulario) return;
    formulario = construirFormulario();
    rootEl.appendChild(formulario);
  });

  function construirFormulario() {
    const form = doc.createElement('div');
    form.className = 'carrito-form';

    const nombre = doc.createElement('input');
    nombre.name = 'nombre';
    nombre.placeholder = 'Nombre';

    const telefono = doc.createElement('input');
    telefono.name = 'telefono';
    telefono.placeholder = 'Teléfono';

    const direccionesGuardadas = doc.createElement('div');
    direccionesGuardadas.setAttribute('data-direcciones-guardadas', '');

    const fecha = doc.createElement('input');
    fecha.type = 'date';
    fecha.name = 'fecha';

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

    const direccionTexto = doc.createElement('input');
    direccionTexto.name = 'direccion';
    direccionTexto.placeholder = 'Dirección';
    direccionTexto.style.display = 'none';

    const checkoutError = doc.createElement('p');
    checkoutError.setAttribute('data-checkout-error', '');

    const submit = doc.createElement('button');
    submit.setAttribute('data-submit', '');
    submit.textContent = 'Enviar pedido';
    submit.disabled = true;

    function actualizarSubmit() {
      const requiereDireccion = tipoEntrega.value === 'envio';
      const listo =
        nombre.value.trim() !== '' &&
        telefono.value.trim() !== '' &&
        estado.fechaValida &&
        (!requiereDireccion || direccionTexto.value.trim() !== '');
      submit.disabled = !listo;
    }

    nombre.addEventListener('input', actualizarSubmit);
    telefono.addEventListener('input', actualizarSubmit);
    direccionTexto.addEventListener('input', actualizarSubmit);

    telefono.addEventListener('change', async () => {
      const tel = telefono.value.trim();
      if (!tel) return;
      try {
        const res = await fetch(`/api/cliente?negocio_id=${config.negocioId}&telefono=${encodeURIComponent(tel)}`);
        if (!res.ok) return;
        const data = await res.json();
        nombre.value = data.nombre ?? nombre.value;
        direccionesGuardadas.innerHTML = '';
        for (const dir of data.direcciones ?? []) {
          const op = doc.createElement('button');
          op.setAttribute('data-direccion-guardada', '');
          op.setAttribute('data-direccion-id', String(dir.id));
          op.textContent = `${dir.etiqueta}: ${dir.direccion}`;
          op.addEventListener('click', () => {
            estado.direccionId = dir.id;
            direccionTexto.value = dir.direccion;
            actualizarSubmit();
          });
          direccionesGuardadas.appendChild(op);
        }
        actualizarSubmit();
      } catch {
        // No bloquea el pedido si falla la búsqueda de cliente; el
        // formulario sigue siendo usable a mano.
      }
    });

    tipoEntrega.addEventListener('change', () => {
      estado.tipoEntrega = tipoEntrega.value;
      direccionTexto.style.display = tipoEntrega.value === 'envio' ? '' : 'none';
      refrescarBarra();
      actualizarSubmit();
    });

    fecha.addEventListener('change', () => {
      const resultado = validarFecha({
        fecha: fecha.value,
        horariosAtencion: config.horarios_atencion ?? [],
        diasBloqueados: config.dias_bloqueados ?? [],
        horarioCorte: config.horario_corte ?? null,
        ahora: new Date(),
      });
      estado.fechaValida = resultado.valida;
      fechaError.textContent = resultado.valida ? '' : resultado.motivo;
      actualizarSubmit();
    });

    submit.addEventListener('click', async () => {
      if (submit.disabled) return;
      checkoutError.textContent = '';
      try {
        const res = await fetch('/api/pedidos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            negocio_id: config.negocioId,
            cliente_nombre: nombre.value.trim(),
            cliente_telefono: telefono.value.trim(),
            tipo_entrega: estado.tipoEntrega,
            direccion:
              estado.tipoEntrega === 'envio'
                ? { id: estado.direccionId ?? undefined, etiqueta: 'Casa', direccion: direccionTexto.value.trim() }
                : null,
            fecha_entrega: fecha.value,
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
          return;
        }
        mostrarConfirmacion(data);
        onCheckout();
      } catch {
        checkoutError.textContent = 'No pudimos registrar el pedido. Probá de nuevo.';
      }
    });

    form.append(nombre, telefono, direccionesGuardadas, fecha, fechaError, tipoEntrega, direccionTexto, checkoutError, submit);
    return form;
  }

  function mostrarConfirmacion(data) {
    if (formulario) formulario.remove();
    const confirmacion = doc.createElement('div');
    confirmacion.setAttribute('data-confirmacion', '');

    const mensaje = doc.createElement('p');
    mensaje.textContent = `¡Pedido confirmado! Total: ${formatPrecio(data.total)}`;
    confirmacion.appendChild(mensaje);

    if (config.telefono) {
      const resumen = items.map((i) => `${i.cantidad}x ${i.nombre}`).join(', ');
      const texto = encodeURIComponent(`Hola! Te paso mi pedido: ${resumen}. Total: ${formatPrecio(data.total)}`);
      const link = doc.createElement('a');
      link.setAttribute('data-whatsapp-link', '');
      link.href = `https://wa.me/${config.telefono}?text=${texto}`;
      link.textContent = 'Avisar por WhatsApp (opcional)';
      confirmacion.appendChild(link);
    }

    rootEl.appendChild(confirmacion);
  }
}
