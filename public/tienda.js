import { renderCarrito } from './carrito.js';
import { abrirHoja, formatPrecio, renderCatalogo, renderError } from './catalogo.js';
import { enviar, renderIngreso } from './ingreso.js';
import { agregarItem, conCantidad } from './items.js';
import { renderInstalar } from './instalar.js';

// Arma la tienda. Es la misma para todos: con la sesión de un mayorista, el
// servidor contesta con sus precios.
export async function iniciarTienda(doc, { negocioId, instalador }) {
  const $ = (id) => doc.getElementById(id);
  let datos = null;
  let config = null;
  let carritoItems = [];
  let turno = 0;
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

  const avisar = (texto) => {
    $('aviso-tienda').textContent = texto;
  };

  // Lo que ya estaba en el carrito pasa a los precios que se ven ahora.
  function actualizarPrecios() {
    const productos = new Map(datos.categorias.flatMap((c) => c.productos).map((p) => [p.id, p]));
    const vendible = (item) => productos.get(item.productoId)?.disponible;
    const quitados = carritoItems.filter((item) => !vendible(item));
    carritoItems = carritoItems
      .filter(vendible)
      .map((item) => ({ ...item, precioUnitario: productos.get(item.productoId).precio_con_descuento }));
    if (quitados.length) avisar(`Quitamos del carrito lo que ya no está disponible: ${quitados.map((i) => i.nombre).join(', ')}.`);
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
    if (doc.location.pathname !== '/tienda/') doc.defaultView.history.replaceState(null, '', '/tienda/');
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
      $('pie').append(crearBoton('Soy mayorista', 'boton-pie', () => abrirIngreso()));
      return;
    }
    const texto = doc.createElement('span');
    texto.textContent =
      `Precios mayoristas · ${mayorista.nombre}` + (mayorista.minimo ? ` · Compra mínima ${formatPrecio(mayorista.minimo)}` : '');
    cartel.append(texto, crearBoton('Salir', 'boton-salir', salir));
  }

  async function cargar() {
    const mio = ++turno;
    const res = await fetch(`/api/catalogo?negocio_id=${negocioId}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const nuevos = await res.json();
    if (mio !== turno) return;
    datos = nuevos;
    config = { ...datos.negocio, negocioId, mayorista: datos.mayorista };
    $('negocio-nombre').textContent = datos.negocio.nombre;
    $('negocio-horario').textContent = datos.negocio.horario_atencion || '';
    avisar('');
    dibujarCuenta();
    const esDe = (productoId) => (item) => item.productoId === productoId;
    refrescarTarjetas = renderCatalogo(datos, $('catalogo'), {
      cantidadDe: (productoId) => carritoItems.filter(esDe(productoId)).reduce((total, item) => total + item.cantidad, 0),
      onAgregar: (item) => ponerItems(agregarItem(carritoItems, item)),
      // Solo productos sin opciones: tienen un único renglón.
      onCantidad: (productoId, cantidad) =>
        ponerItems(
          carritoItems
            .map((item) => (esDe(productoId)(item) ? conCantidad(item, cantidad) : item))
            .filter((item) => item.cantidad > 0)
        ),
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

  try {
    await cargar();
  } catch {
    renderError($('catalogo'), 'No pudimos cargar el catálogo. Probá de nuevo en un momento.');
    return;
  }
  if (instalador?.comoApp() && !datos.mayorista) abrirIngreso();
}
