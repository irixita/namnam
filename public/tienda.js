import { prepararAtras } from './atras.js';
import { renderCarrito } from './carrito.js';
import { abrirHoja, formatPrecio, renderCatalogo, renderError } from './catalogo.js';
import { enviar, renderIngreso } from './ingreso.js';
import { agregarItem, alDia, conCantidad, ponerCantidad, quitarProducto, sacarUno } from './items.js';
import { renderInstalar } from './instalar.js';

const REVISAR_CADA = 15000;
const LEER_AVISO = 5000;

// Arma la tienda. Es la misma para todos: con la sesión de un mayorista, el
// servidor contesta con sus precios.
export async function iniciarTienda(doc, { negocioId, instalador, revisarCada = REVISAR_CADA }) {
  const $ = (id) => doc.getElementById(id);
  prepararAtras(doc.defaultView);
  let datos = null;
  let config = null;
  let carritoItems = [];
  let turno = 0;
  let cargando = false;
  let revisado = 0;
  let refrescarTarjetas = () => {};

  function actualizarCarrito() {
    renderCarrito($('carrito'), {
      items: carritoItems,
      config,
      onCheckout: () => ponerItems([]),
      onRemoveItem: (indice) => ponerItems(carritoItems.filter((_, i) => i !== indice)),
      // El carrito ya se actualizó solo: redibujarlo cerraría el teclado.
      onCantidad: (indice, cantidad) => {
        carritoItems = carritoItems.map((item, i) => (i === indice ? conCantidad(item, cantidad) : item));
        refrescarTarjetas();
      },
      onSesionCerrada: abrirIngreso,
      onPreciosViejos: recargar,
    });
    refrescarTarjetas();
  }

  function ponerItems(items) {
    carritoItems = items;
    actualizarCarrito();
  }

  // El cartel queda fijo arriba. Los de novedades se van solos al seguir usando
  // la tienda; un error queda hasta que se resuelve.
  let leido = Infinity;
  const avisar = (texto, desde = Infinity) => {
    $('aviso-tienda').textContent = texto;
    leido = desde;
  };
  const contar = (texto) => avisar(texto, Date.now() + LEER_AVISO);

  // Lo que ya estaba en el carrito pasa a los precios que se ven ahora.
  function actualizarPrecios() {
    const productos = new Map(datos.categorias.flatMap((c) => c.productos).map((p) => [p.id, p]));
    const actuales = carritoItems.map((item) => alDia(item, productos.get(item.productoId)));
    const quitados = carritoItems.filter((_, i) => !actuales[i]);
    carritoItems = actuales.filter(Boolean);
    if (quitados.length) contar(`Quitamos del carrito lo que ya no está disponible: ${quitados.map((i) => i.nombre + (i.opcionesTexto ? ` (${i.opcionesTexto})` : '')).join(', ')}.`);
  }

  function crearBoton(texto, clase, alTocar) {
    const boton = doc.createElement('button');
    boton.type = 'button';
    boton.className = clase;
    boton.textContent = texto;
    boton.addEventListener('click', alTocar);
    return boton;
  }

  const botonInstalar = doc.createElement('div');
  if (instalador) {
    renderInstalar(botonInstalar, instalador, {
      texto: 'Instalar la app en este dispositivo',
      pasos: 'Abrí esta página en Safari, tocá Compartir y después "Agregar a inicio". La primera vez que la abras, ingresá con tu teléfono y tu contraseña.',
    });
  }

  // Solo los mayoristas la instalan. La app tiene su propia dirección, con la
  // misma página, para no chocar con la del panel, que está en /admin/.
  function permitirInstalar(si) {
    doc.querySelector('link[rel="manifest"]')?.remove();
    $('instalar').replaceChildren(...(si ? [botonInstalar] : []));
    if (!si) return;
    if (doc.location.pathname !== '/tienda/') doc.defaultView.history.replaceState(doc.defaultView.history.state, '', '/tienda/');
    const link = doc.createElement('link');
    link.rel = 'manifest';
    link.href = '/tienda/manifest.webmanifest';
    doc.head.append(link);
  }

  function dibujarCuenta() {
    const { mayorista } = datos;
    const cartel = $('cartel-mayorista');
    cartel.hidden = !mayorista;
    permitirInstalar(Boolean(mayorista));
    cartel.replaceChildren();
    $('pie').replaceChildren();
    if (!mayorista) {
      // En la tienda común no se ofrece: a esta dirección llega quien ya entró.
      if (doc.location.pathname === '/tienda/') $('pie').append(crearBoton('Ingresar como mayorista', 'boton-pie', () => abrirIngreso()));
      return;
    }
    const texto = doc.createElement('span');
    texto.textContent =
      `Precios mayoristas · ${mayorista.nombre}` + (mayorista.minimo ? ` · Compra mínima ${formatPrecio(mayorista.minimo)}` : '');
    const lista = doc.createElement('a');
    lista.className = 'boton-salir';
    lista.href = `/api/mayorista-lista?negocio_id=${negocioId}`;
    lista.download = '';
    lista.textContent = 'Lista de precios';
    const acciones = doc.createElement('span');
    acciones.className = 'cartel-acciones';
    acciones.append(lista, crearBoton('Salir', 'boton-salir', salir));
    cartel.append(texto, acciones);
  }

  // Devuelve null si mientras tanto se pidió otra vez: vale la última.
  async function pedirCatalogo() {
    const mio = ++turno;
    const res = await fetch(`/api/catalogo?negocio_id=${negocioId}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const nuevos = await res.json();
    if (mio !== turno) return null;
    revisado = Date.now();
    return nuevos;
  }

  async function cargar() {
    cargando = true;
    try {
      const nuevos = await pedirCatalogo();
      if (nuevos) mostrar(nuevos);
    } finally {
      cargando = false;
    }
  }

  // El dueño pudo marcar algo sin stock o cambiar un precio con la tienda ya
  // abierta. Se fija cuando alguien la usa, y solo redibuja si cambió algo.
  async function revisar() {
    const ocupada = () => cargando || doc.querySelector('[data-hoja]');
    if (!datos || ocupada() || Date.now() - revisado < revisarCada) return;
    revisado = Date.now();
    let nuevos;
    try {
      nuevos = await pedirCatalogo();
    } catch {
      return; // El pedido se valida igual al enviarlo.
    }
    if (!nuevos || JSON.stringify(nuevos) === JSON.stringify(datos)) return;
    if (ocupada()) {
      revisado = 0; // Redibujar cerraría lo que está eligiendo: queda para después.
      return;
    }
    const salio = datos.mayorista && !nuevos.mayorista;
    const antes = new Map(carritoItems.map((item) => [item.productoId, item.precioUnitario]));
    mostrar(nuevos);
    if ($('aviso-tienda').textContent) return;
    if (salio) contar('Se cerró tu sesión de mayorista. Ingresá de nuevo para ver tus precios.');
    else if (carritoItems.some((item) => antes.get(item.productoId) !== item.precioUnitario)) contar('Cambiaron los precios de tu carrito. Revisá el total.');
  }

  function mostrar(nuevos) {
    datos = nuevos;
    config = { ...datos.negocio, negocioId, mayorista: datos.mayorista };
    $('negocio-nombre').textContent = datos.negocio.nombre;
    $('negocio-horario').textContent = datos.negocio.horario_atencion || '';
    avisar('');
    dibujarCuenta();
    refrescarTarjetas = renderCatalogo(datos, $('catalogo'), {
      renglonesDe: (productoId) => carritoItems.filter((item) => item.productoId === productoId),
      onAgregar: (item) => ponerItems(agregarItem(carritoItems, item)),
      onSacar: (item) => ponerItems(sacarUno(carritoItems, item)),
      onQuitar: (productoId) => ponerItems(quitarProducto(carritoItems, productoId)),
      onCantidad: (productoId, cantidad) => ponerItems(ponerCantidad(carritoItems, productoId, cantidad)),
    });
    actualizarPrecios();
    actualizarCarrito();
  }

  // Después de ingresar o salir. Si falla, los precios a la vista son viejos.
  async function recargar() {
    try {
      await cargar();
    } catch {
      avisar('No pudimos actualizar los precios. Recargá la página.');
      actualizarCarrito();
    }
  }

  function abrirIngreso(motivo = '') {
    if (doc.querySelector('[data-ingreso]')) return;
    const foco = doc.activeElement;
    const { fondo, hoja, contenido, cerrar } = abrirHoja(doc, 'Ingreso de mayoristas', () => foco?.focus?.());
    if (motivo) {
      const p = doc.createElement('p');
      p.className = 'formulario-ayuda';
      p.textContent = motivo;
      contenido.append(p);
    }
    renderIngreso(contenido, {
      negocioId,
      onListo: async () => {
        await recargar();
        cerrar();
        // Se ingresa desde el pie: sin esto no se ve que ya cambió todo arriba.
        $('cartel-mayorista').scrollIntoView?.({ block: 'center' });
      },
    });
    doc.body.appendChild(fondo);
    hoja.focus();
  }

  async function salir() {
    try {
      await enviar('/api/mayorista-ingreso', { method: 'DELETE' });
    } catch (err) {
      avisar(err.message);
      return;
    }
    await recargar();
  }

  doc.addEventListener('click', () => {
    if (Date.now() > leido) avisar('');
    revisar();
  });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') revisar();
  });

  try {
    await cargar();
  } catch {
    renderError($('catalogo'), 'No pudimos cargar el catálogo. Probá de nuevo en un momento.');
    return;
  }
  if (instalador?.comoApp() && !datos.mayorista) abrirIngreso();
}
