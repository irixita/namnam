import { controlCantidad, formatPrecio, itemsElegidos } from '../catalogo.js';
import { agregarItem, alDia, ponerCantidad, quitarProducto, sacarUno } from '../items.js';
import { porRenglones, textoOpciones } from '../opciones.js';
import {
  calcularTotal,
  DIAS_PARA_PEDIR,
  franjasDelDia,
  hoyEnNegocio,
  nombreDelDia,
  sumarDias,
  telefonoCanonico,
  telefonoValido,
} from '../pedido-reglas.js';
import { precioDe } from '../precios.js';
import { campo, el, lista, pantalla } from './dom.js';
import { leerMensaje, llano } from './mensaje.js';
import { linkWhatsapp, mensajeConfirmacion } from './reglas.js';

const MAX_SUGERENCIAS = 6;
const ENTREGAS = [['retiro', 'Retira'], ['envio', 'Envío']];
const PAGOS = [['', 'Sin pagar'], ['efectivo', 'Efectivo'], ['transferencia', 'Transferencia']];

// El cartel que queda arriba de la lista después de guardar.
export function renderRecien(doc, pedido, hoy, cerrar) {
  const { nombre, telefono } = pedido.cliente;
  const mensaje = mensajeConfirmacion(pedido, hoy);
  return el(
    doc,
    'section',
    { class: 'recien', 'data-recien': true },
    el(doc, 'p', { class: 'aviso', role: 'status' }, 'Pedido guardado.'),
    telefono && el(doc, 'p', { class: 'ayuda' }, `Si querés, mandale la confirmación por WhatsApp a ${nombre}:`),
    telefono && el(doc, 'p', { class: 'mensaje' }, mensaje),
    telefono && el(doc, 'a', { class: 'boton-secundario', href: linkWhatsapp(telefono, mensaje), target: '_blank', rel: 'noopener' }, 'Mandar por WhatsApp'),
    el(doc, 'button', { type: 'button', class: 'boton-chico', onclick: cerrar }, 'Cerrar este aviso')
  );
}

// Carga un pedido que llegó por WhatsApp, por teléfono o en el local.
// `datos` es { negocio, categorias, clientes }; `volver` recibe el pedido
// guardado, o nada si se salió sin guardar.
export function renderCargarPedido(doc, { datos, api, cambiar, ahora, volver, pedirDatos }) {
  const hoy = hoyEnNegocio(ahora());
  const dias = Array.from({ length: DIAS_PARA_PEDIR + 1 }, (_, i) => sumarDias(hoy, i));
  const boton = (texto, clase, onclick, atributos = {}) => el(doc, 'button', { type: 'button', class: clase, onclick, ...atributos }, texto);

  let cliente = null;
  let nuevo = false;
  let detalle = null; // Sus direcciones y su último pedido, cuando llegan.
  let items = [];
  let productos = new Map();
  let entrega = 'retiro';
  let pago = '';

  const cerrado = (fecha) =>
    datos.negocio.dias_bloqueados.includes(fecha) ||
    !datos.negocio.horarios_atencion.some((h) => h.dia_semana === new Date(`${fecha}T00:00:00Z`).getUTCDay());

  // --- Para quién es
  const busca = el(doc, 'input', { name: 'busca', autocomplete: 'off', oninput: () => sugerir() });
  const nombre = el(doc, 'input', { name: 'nombre', autocomplete: 'off', maxlength: '100' });
  const telefono = el(doc, 'input', { name: 'telefono', type: 'tel', autocomplete: 'off', oninput: () => mirarTelefono() });
  const sugerencias = el(doc, 'div', { class: 'sugerencias' });
  const yaEsta = el(doc, 'div', { class: 'sugerencias' });
  const quien = el(doc, 'div', { class: 'paso__quien' });

  const botonCliente = (c) =>
    el(
      doc,
      'button',
      { type: 'button', 'data-elegir-cliente': c.id, onclick: () => elegirCliente(c) },
      el(doc, 'span', {}, c.nombre, c.frecuente && ' ⭐'),
      el(doc, 'small', {}, c.telefono ?? 'Sin teléfono')
    );

  function sugerir() {
    const texto = llano(busca.value.trim());
    const numeros = texto.replace(/\D/g, '');
    const coincide = (c) => llano(c.nombre).includes(texto) || (numeros.length > 2 && (c.telefono ?? '').includes(telefonoCanonico(numeros)));
    // Sin escribir nada, los que más piden.
    const hay = datos.clientes.filter(coincide).sort((a, b) => b.frecuente - a.frecuente);
    const demas = hay.length - MAX_SUGERENCIAS;
    sugerencias.replaceChildren(
      ...hay.slice(0, MAX_SUGERENCIAS).map(botonCliente),
      ...(demas > 0 ? [el(doc, 'p', { class: 'ayuda' }, `Hay ${demas} más: escribí el nombre o el teléfono.`)] : []),
      boton('Es alguien nuevo', '', () => {
        if (numeros.length > 5) telefono.value = busca.value.trim();
        else nombre.value = busca.value.trim();
        nuevo = true;
        verQuien();
        nombre.focus();
      }, { 'data-nuevo': true })
    );
  }

  function mirarTelefono() {
    const escrito = telefono.value.trim();
    const igual = telefonoValido(escrito) && datos.clientes.find((c) => c.telefono && telefonoCanonico(c.telefono) === telefonoCanonico(escrito));
    yaEsta.replaceChildren(...(igual ? [el(doc, 'p', { class: 'ayuda' }, 'Ese teléfono ya está guardado. ¿Es esta persona?'), botonCliente(igual)] : []));
  }

  async function elegirCliente(elegido) {
    cliente = elegido;
    nuevo = false;
    detalle = null;
    ponerPrecios();
    verTodo();
    try {
      const suyo = await api(`/api/admin-clientes?id=${elegido.id}`);
      if (cliente !== elegido) return;
      detalle = suyo;
    } catch {
      return; // Sin su último pedido se puede cargar igual.
    }
    if (!direccion.value.trim()) direccion.value = detalle.direcciones[0] ?? '';
    verQuien();
    verEntrega();
  }

  function repetir() {
    const noVan = [];
    items = [];
    for (const { producto_id: id, nombre: suyo, cantidad, opciones } of detalle.ultimo_pedido.items) {
      const producto = productos.get(id);
      const seleccion =
        producto?.reparto_opciones === 'independiente'
          ? opciones.flatMap((o) => Array(o.cantidad).fill(o.id))
          : Object.fromEntries(opciones.map((o) => [o.id, o.cantidad]));
      const item = producto && alDia({ productoId: id, cantidad, opciones: producto.max_opciones ? seleccion : {} }, producto);
      if (item) items = agregarItem(items, item);
      else noVan.push(suyo);
    }
    avisoPedido.textContent = noVan.length ? `Esto cambió desde esa vez, elegilo de nuevo: ${noVan.join(', ')}.` : 'Listo, quedó cargado lo mismo que la última vez.';
    verItems();
    pasoItems.scrollIntoView?.({ block: 'start' });
  }

  function verQuien() {
    if (cliente) {
      const ultimo = detalle?.ultimo_pedido;
      const texto = ultimo?.items.map((i) => `${i.cantidad} × ${i.nombre}${i.opciones.length ? ` (${textoOpciones(i.opciones)})` : ''}`).join(', ');
      quien.replaceChildren(
        el(
          doc,
          'div',
          { class: 'elegido', 'data-cliente-elegido': cliente.id },
          el(
            doc,
            'span',
            {},
            el(doc, 'strong', {}, cliente.nombre),
            cliente.frecuente && ' ⭐ ',
            cliente.descuento_mayorista != null && el(doc, 'span', { class: 'marca' }, `Mayorista, ${cliente.descuento_mayorista}% menos`),
            el(doc, 'small', { class: 'ayuda' }, ' ', cliente.telefono ?? 'Sin teléfono')
          ),
          boton('Cambiar', 'boton-chico', () => {
            cliente = null;
            detalle = null;
            busca.value = direccion.value = '';
            ponerPrecios();
            verTodo();
            busca.focus();
          })
        ),
        ...(ultimo ? [el(doc, 'div', { class: 'repetir' }, el(doc, 'span', {}, `Su último pedido: ${texto}.`), boton('Repetir ese pedido', 'boton-secundario', repetir))] : [])
      );
      return;
    }
    if (nuevo) {
      quien.replaceChildren(
        campo(doc, 'Nombre', nombre),
        campo(doc, 'Teléfono (opcional)', telefono),
        yaEsta,
        el(doc, 'p', { class: 'ayuda' }, 'Sin teléfono no le podés avisar por WhatsApp.'),
        boton('Buscar entre mis clientes', 'boton-chico', () => {
          nuevo = false;
          verQuien();
          busca.focus();
        })
      );
      mirarTelefono();
      return;
    }
    quien.replaceChildren(campo(doc, 'Nombre o teléfono', busca), sugerencias);
    sugerir();
  }

  // --- Qué pidió
  const productosNodo = el(doc, 'div', {});
  const avisoPedido = el(doc, 'p', { class: 'ayuda', role: 'status' });
  let refrescos = [];

  // Con el precio de quien pide. Lo que está sin stock se puede cargar igual.
  function ponerPrecios() {
    productos = new Map(
      datos.categorias.flatMap((c) =>
        c.productos.map((p) => [p.id, { ...p, ...precioDe(p, cliente?.descuento_mayorista), disponible: true, sinStock: !p.disponible }])
      )
    );
    items = items.map((item) => alDia(item, productos.get(item.productoId))).filter(Boolean);
  }

  const acciones = {
    renglonesDe: (id) => items.filter((i) => i.productoId === id),
    onAgregar: (item) => ponerItems(agregarItem(items, item)),
    onSacar: (item) => ponerItems(sacarUno(items, item)),
    onQuitar: (id) => ponerItems(quitarProducto(items, id)),
    onCantidad: (id, cantidad) => ponerItems(ponerCantidad(items, id, cantidad)),
  };
  function ponerItems(nuevos) {
    items = nuevos;
    avisoPedido.textContent = '';
    verItems();
  }
  function verItems() {
    for (const refrescar of refrescos) refrescar();
    verCuenta();
  }

  function filaProducto(producto) {
    const { zona, tacho, refrescar } = controlCantidad(doc, producto, acciones);
    const elegidas = el(doc, 'small', { class: 'para-cargar__elegidas' });
    refrescos.push(refrescar, () => {
      elegidas.textContent = acciones.renglonesDe(producto.id).filter((i) => i.opcionesTexto).map((i) => (i.unidades && i.cantidad > 1 ? `${i.cantidad} × ` : '') + porRenglones(i.opcionesTexto)).join('\n');
    });
    return el(
      doc,
      'li',
      { 'data-producto': producto.id },
      el(
        doc,
        'span',
        {},
        el(doc, 'strong', {}, producto.nombre),
        producto.sinStock && el(doc, 'span', { class: 'marca sin-stock' }, 'Sin stock'),
        el(doc, 'small', {}, formatPrecio(producto.precio_con_descuento)),
        elegidas
      ),
      el(doc, 'div', { class: 'para-cargar__control' }, tacho, zona)
    );
  }

  function verProductos() {
    refrescos = [];
    productosNodo.replaceChildren(
      ...datos.categorias.flatMap((c) => [el(doc, 'h3', {}, c.nombre), el(doc, 'ul', {}, c.productos.map((p) => filaProducto(productos.get(p.id))))])
    );
    verItems();
  }

  // --- Cuándo y cómo
  const primero = dias.find((d) => !cerrado(d)) ?? hoy;
  const dia = lista(doc, 'fecha', dias.map((d) => [d, nombreDelDia(d, hoy) + (cerrado(d) ? ' (cerrado)' : '')]), primero);
  dia.addEventListener('change', () => verEntrega());
  const horarioNodo = el(doc, 'div', {});
  const avisoDia = el(doc, 'p', { class: 'ojo', role: 'status' }, 'Ese día figura cerrado. Lo podés cargar igual si ya lo arreglaste.');
  const direccion = el(doc, 'input', { name: 'direccion', autocomplete: 'off', maxlength: '300' });
  const entregaNodo = el(doc, 'div', { class: 'elegir', role: 'group', 'aria-label': 'Entrega' });
  const dondeNodo = el(doc, 'div', { class: 'sugerencias' });
  const pagoNodo = el(doc, 'div', { class: 'elegir', role: 'group', 'aria-label': 'Pago' });

  function botonera(nodo, opciones, elegida, alElegir) {
    nodo.replaceChildren(
      ...opciones.map(([valor, texto]) =>
        boton(texto, '', () => {
          alElegir(valor);
          [...nodo.children].find((b) => b.textContent === texto)?.focus();
        }, { 'aria-pressed': String(valor === elegida) })
      )
    );
  }

  function verEntrega() {
    avisoDia.hidden = !cerrado(dia.value);
    const antes = horarioNodo.querySelector('select')?.value ?? '';
    const franjas = franjasDelDia(datos.negocio, dia.value, ahora());
    const horarios = [['', 'En el día, sin horario'], ...franjas.map((f) => [f.desde, `${f.desde} a ${f.hasta}`])];
    horarioNodo.replaceChildren(campo(doc, 'Horario (opcional)', lista(doc, 'hora', horarios, antes)));
    botonera(entregaNodo, ENTREGAS, entrega, (valor) => {
      entrega = valor;
      verEntrega();
      verCuenta();
    });
    const otras = (detalle?.direcciones ?? []).length > 1 ? detalle.direcciones.slice(0, 4) : [];
    dondeNodo.hidden = entrega !== 'envio';
    dondeNodo.replaceChildren(
      campo(doc, 'Dirección', direccion),
      ...otras.map((d) => boton(d, '', () => {
        direccion.value = d;
      }, { 'data-direccion': true }))
    );
  }

  const verPago = () =>
    botonera(pagoNodo, PAGOS, pago, (valor) => {
      pago = valor;
      verPago();
    });

  // --- La cuenta
  const cuentaNodo = el(doc, 'section', { class: 'paso', 'aria-label': 'Total', 'data-cuenta': true });
  const cotizar = () =>
    calcularTotal({
      items,
      costoEnvio: datos.negocio.envio_costo ?? 0,
      envioGratisDesde: datos.negocio.envio_gratis_desde,
      descuentoPagoPct: cliente?.descuento_mayorista != null ? 0 : (datos.negocio.descuento_pago_pct ?? 0),
      tipoEntrega: entrega,
    });

  function verCuenta() {
    const { subtotal, costoEnvio, descuentoPago, total } = cotizar();
    const linea = (texto, monto, clase = 'cuenta') => el(doc, 'div', { class: clase }, el(doc, 'span', {}, texto), el(doc, 'span', {}, monto));
    cuentaNodo.replaceChildren(
      ...items.map((i) =>
        linea(
          el(doc, 'span', {}, `${i.cantidad} × ${i.nombre}`, i.opcionesTexto && el(doc, 'small', {}, porRenglones(i.opcionesTexto))),
          formatPrecio(i.precioUnitario * i.cantidad)
        )
      ),
      ...(descuentoPago || costoEnvio ? [linea('Subtotal', formatPrecio(subtotal))] : []),
      ...(descuentoPago ? [linea('Descuento', `-${formatPrecio(descuentoPago)}`)] : []),
      ...(costoEnvio ? [linea('Envío', formatPrecio(costoEnvio))] : []),
      linea('Total', formatPrecio(total), 'cuenta cuenta--total')
    );
  }

  // --- El mensaje pegado
  const mensaje = el(doc, 'textarea', { name: 'mensaje', autocomplete: 'off' });
  const leido = el(doc, 'p', { class: 'ojo', role: 'status', hidden: true });

  function armar() {
    leido.hidden = false;
    if (!mensaje.value.trim()) {
      leido.textContent = 'Pegá el mensaje primero.';
      return;
    }
    const r = leerMensaje(mensaje.value, { productos: [...productos.values()], clientes: datos.clientes, hoy });
    if (r.pedido.length) {
      items = [];
      for (const { producto, cantidad, sabores } of r.pedido) {
        const suyos = !producto.max_opciones || producto.unidades
          ? [alDia({ productoId: producto.id, cantidad, opciones: sabores }, producto)]
          : itemsElegidos(producto, sabores);
        for (const item of suyos) items = agregarItem(items, item);
      }
    }
    // Lo que ya eligió la persona vale más que lo que dice el mensaje.
    const falta = cliente || nombre.value.trim() ? r.revisar.filter((f) => f !== 'para quién es') : r.revisar;
    if (!cliente && r.nombre) {
      nuevo = true;
      nombre.value = r.nombre;
    }
    if (r.fecha && dias.includes(r.fecha)) dia.value = r.fecha;
    if (r.entrega) entrega = r.entrega;
    const encontre = r.pedido.map((x) => `${x.cantidad} × ${x.producto.nombre}`).join(', ');
    leido.textContent = `${encontre ? `Encontré ${encontre}.` : 'No encontré ningún producto claro.'} ${falta.length ? `Falta ver: ${falta.join(', ')}.` : 'Revisá todo antes de guardar.'}`;
    avisoPedido.textContent = '';
    if (!cliente && r.cliente) elegirCliente(r.cliente);
    else verTodo();
  }

  // --- Guardar
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const guardarBoton = el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Guardar pedido');

  function queFalta() {
    if (!cliente && !(nuevo && nombre.value.trim())) return 'Falta para quién es.';
    if (!items.length) return 'Falta elegir qué pidió.';
    if (entrega === 'envio' && !direccion.value.trim()) return 'Falta la dirección.';
    return '';
  }

  async function guardar(evento) {
    evento.preventDefault();
    error.textContent = queFalta();
    if (error.textContent) return;
    guardarBoton.disabled = true;
    try {
      const { pedido } = await cambiar(
        '/api/admin-pedidos',
        {
          cliente: cliente ? { id: cliente.id } : { nombre: nombre.value, telefono: telefono.value.trim() || null },
          items: items.map((i) => ({ producto_id: i.productoId, cantidad: i.cantidad, opciones: i.opciones })),
          tipo_entrega: entrega,
          direccion: entrega === 'envio' ? { direccion: direccion.value } : null,
          fecha_entrega: dia.value,
          hora_entrega: horarioNodo.querySelector('select').value || null,
          metodo_pago: pago || null,
          total_visto: cotizar().total,
        },
        'POST'
      );
      await volver(pedido);
    } catch (err) {
      guardarBoton.disabled = false;
      error.textContent = err.message;
      if (err.codigo === 'precio') await ponerseAlDia();
    }
  }

  // Alguien cambió un producto o un precio mientras se cargaba.
  async function ponerseAlDia() {
    try {
      datos = await pedirDatos();
    } catch {
      return;
    }
    if (cliente) cliente = datos.clientes.find((c) => c.id === cliente.id) ?? cliente;
    ponerPrecios();
    verTodo();
  }

  function verTodo() {
    verQuien();
    verProductos();
    verEntrega();
    verPago();
  }

  const paso = (titulo, ...hijos) => el(doc, 'section', { class: 'paso' }, el(doc, 'h2', {}, titulo), ...hijos);
  const pasoItems = paso('¿Qué pidió?', avisoPedido, productosNodo);
  pasoItems.classList.add('para-cargar');
  ponerPrecios();
  verTodo();
  const nodo = pantalla(
    doc,
    'Cargar pedido',
    () => volver(),
    el(
      doc,
      'form',
      { class: 'ajustes', novalidate: true, onsubmit: guardar },
      el(
        doc,
        'details',
        { class: 'paso', 'data-pegar': true },
        el(doc, 'summary', {}, 'Pegar el mensaje de WhatsApp'),
        el(doc, 'div', { class: 'paso__pegar' }, campo(doc, 'Mensaje', mensaje), boton('Armar el pedido', 'boton-secundario', armar), leido)
      ),
      paso('¿Para quién es?', quien),
      pasoItems,
      paso('¿Cuándo y cómo?', campo(doc, 'Día', dia), avisoDia, horarioNodo, entregaNodo, dondeNodo),
      paso('¿Ya pagó?', pagoNodo),
      cuentaNodo,
      error,
      guardarBoton
    )
  );
  nodo.puedeSalir = () => !items.length || doc.defaultView.confirm('¿Salir sin guardar este pedido?');
  return nodo;
}
