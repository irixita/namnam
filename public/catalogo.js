import { crearContador } from './contador.js';
import { describirOpciones, renderOpciones } from './opciones.js';

export function formatPrecio(n) {
  return `$${Math.round(n).toLocaleString('es-AR')}`;
}

// Panel que sube desde abajo, por encima del catálogo: dentro de la tarjeta
// (media pantalla de ancho) los contadores no entran.
export function abrirHoja(doc, titulo, alCerrar) {
  const fondo = doc.createElement('div');
  fondo.className = 'hoja-fondo';
  fondo.setAttribute('data-hoja', '');

  const hoja = doc.createElement('div');
  hoja.className = 'hoja';
  hoja.setAttribute('role', 'dialog');
  hoja.setAttribute('aria-modal', 'true');
  hoja.setAttribute('aria-label', titulo);
  hoja.tabIndex = -1;

  const encabezado = doc.createElement('div');
  encabezado.className = 'hoja__encabezado';
  const nombre = doc.createElement('strong');
  nombre.textContent = titulo;
  const cerrarBtn = doc.createElement('button');
  cerrarBtn.className = 'hoja__cerrar';
  cerrarBtn.setAttribute('data-hoja-cerrar', '');
  cerrarBtn.setAttribute('aria-label', 'Cerrar');
  cerrarBtn.textContent = '×';
  encabezado.append(nombre, cerrarBtn);

  const contenido = doc.createElement('div');
  hoja.append(encabezado, contenido);
  fondo.appendChild(hoja);

  const cerrar = () => {
    fondo.remove();
    alCerrar();
  };
  cerrarBtn.addEventListener('click', cerrar);
  fondo.addEventListener('click', (e) => {
    if (e.target === fondo) cerrar();
  });
  fondo.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrar();
  });

  return { fondo, hoja, contenido, cerrar };
}

// Lo que se agrega al carrito. Si cada unidad es de una sola opción, cada una
// va en su renglón y ahí se le puede cambiar la cantidad.
function itemsElegidos(producto, seleccion) {
  const crear = (cantidad, opciones) => ({
    productoId: producto.id,
    nombre: producto.nombre,
    precioUnitario: producto.precio_con_descuento,
    cantidad,
    opciones,
    sabores: producto.opciones,
    opcionesTexto: describirOpciones(producto.opciones, opciones),
  });
  const pares = Object.entries(seleccion);
  if (producto.reparto_opciones === 'independiente') return pares.map(([id, n]) => crear(n, Array(n).fill(Number(id))));
  return [crear(pares.reduce((total, [, n]) => total + n, 0), seleccion)];
}

// "Agregar", que pasa a ser un contador cuando el producto ya está en el
// carrito. Con opciones siempre es un botón: abre la hoja para elegirlas.
function controlAgregar(doc, producto, { onAgregar, onCantidad, cantidadDe, refrescos }) {
  const zona = doc.createElement('div');
  zona.className = 'card__control';
  const add = doc.createElement('button');
  add.className = 'card__add';
  add.setAttribute('data-add', '');
  const contador =
    !producto.max_opciones &&
    crearContador(doc, { cantidad: 0, nombre: producto.nombre, alCambiar: (n) => onCantidad?.(producto.id, n) });

  function refrescar() {
    const cantidad = cantidadDe(producto.id);
    if (contador) contador.poner(cantidad);
    const conFoco = zona.contains(doc.activeElement);
    const control = contador && cantidad > 0 ? contador.nodo : add;
    add.textContent = !contador && cantidad > 0 ? `Agregar más (${cantidad})` : 'Agregar';
    if (zona.firstChild === control) return;
    zona.replaceChildren(control);
    if (conFoco) (control === add ? add : control.querySelector('[data-mas]')).focus();
  }

  add.addEventListener('click', () => {
    if (contador) {
      onAgregar?.({
        productoId: producto.id,
        nombre: producto.nombre,
        precioUnitario: producto.precio_con_descuento,
        cantidad: 1,
        opciones: {},
      });
      return;
    }
    if (zona.querySelector('[data-hoja]')) return;
    const { fondo, hoja, contenido, cerrar } = abrirHoja(doc, producto.nombre, () => add.focus());
    renderOpciones(contenido, {
      producto: { maxOpciones: producto.max_opciones, repartoOpciones: producto.reparto_opciones, opciones: producto.opciones },
      onConfirm: (seleccion) => {
        cerrar();
        itemsElegidos(producto, seleccion).forEach((item) => onAgregar?.(item));
      },
    });
    zona.appendChild(fondo);
    hoja.focus();
  });

  refrescos.push(refrescar);
  refrescar();
  return zona;
}

function renderProducto(doc, producto, acciones) {
  const card = doc.createElement('div');
  card.className = 'card';
  card.setAttribute('data-product', '');
  if (!producto.disponible) card.classList.add('card--unavailable');

  const foto = doc.createElement('div');
  foto.className = 'card__foto';
  const sinFoto = () => {
    foto.setAttribute('data-picture-slot', '');
    foto.prepend(`Foto: ${producto.nombre}`);
  };
  if (producto.foto_url) {
    const img = doc.createElement('img');
    img.loading = 'lazy';
    img.alt = producto.nombre;
    img.addEventListener('error', () => {
      img.remove();
      sinFoto();
    });
    img.src = producto.foto_url;
    foto.appendChild(img);
  } else sinFoto();
  if (!producto.disponible) {
    const badge = doc.createElement('div');
    badge.className = 'card__badge card__badge--sin-stock';
    badge.textContent = 'Sin stock';
    foto.appendChild(badge);
  } else if (producto.precio_con_descuento < producto.precio) {
    const pct = Math.round((1 - producto.precio_con_descuento / producto.precio) * 100);
    const badge = doc.createElement('div');
    badge.className = 'card__badge card__badge--promo';
    badge.textContent = `-${pct}%`;
    foto.appendChild(badge);
  }
  card.appendChild(foto);

  const body = doc.createElement('div');
  body.className = 'card__body';

  const nombre = doc.createElement('div');
  nombre.className = 'card__nombre';
  nombre.textContent = producto.nombre;
  body.appendChild(nombre);

  const precio = doc.createElement('div');
  precio.className = 'card__precio';
  if (producto.precio_con_descuento < producto.precio) {
    const antes = doc.createElement('span');
    antes.className = 'card__precio-antes';
    antes.textContent = formatPrecio(producto.precio);
    const ahora = doc.createElement('span');
    ahora.className = 'card__precio-ahora';
    ahora.textContent = formatPrecio(producto.precio_con_descuento);
    precio.append(antes, ahora);
  } else {
    precio.textContent = formatPrecio(producto.precio);
  }
  body.appendChild(precio);

  if (producto.disponible) {
    body.appendChild(controlAgregar(doc, producto, acciones));
  } else {
    const noDisponible = doc.createElement('div');
    noDisponible.className = 'card__no-disponible';
    noDisponible.textContent = 'No disponible';
    body.appendChild(noDisponible);
  }

  card.appendChild(body);
  return card;
}

function renderGrid(doc, productos, acciones) {
  const grid = doc.createElement('div');
  grid.className = 'grid';
  for (const producto of productos) {
    grid.appendChild(renderProducto(doc, producto, acciones));
  }
  return grid;
}

function renderTodos(doc, categorias, acciones) {
  const container = doc.createElement('div');
  for (const categoria of categorias) {
    const section = doc.createElement('div');
    section.className = 'categoria-section';
    const titulo = doc.createElement('h2');
    titulo.className = 'categoria-section__titulo';
    titulo.textContent = categoria.nombre;
    section.append(titulo, renderGrid(doc, categoria.productos, acciones));
    container.appendChild(section);
  }
  return container;
}

export function renderError(rootEl, message) {
  const doc = rootEl.ownerDocument;
  rootEl.innerHTML = '';
  const p = doc.createElement('p');
  p.className = 'catalogo-error';
  p.textContent = message;
  rootEl.appendChild(p);
}

// Devuelve cómo actualizar las tarjetas cuando cambia el carrito.
export function renderCatalogo(data, rootEl, { onAgregar, onCantidad, cantidadDe = () => 0 } = {}) {
  const doc = rootEl.ownerDocument;
  const refrescos = [];
  const acciones = { onAgregar, onCantidad, cantidadDe, refrescos };
  rootEl.innerHTML = '';

  const tabs = doc.createElement('div');
  tabs.className = 'tabs';

  const todosTab = doc.createElement('button');
  todosTab.className = 'tabs__tab tabs__tab--active';
  todosTab.textContent = 'Todos';
  tabs.appendChild(todosTab);

  const categoryTabs = data.categorias.map((categoria) => {
    const tab = doc.createElement('button');
    tab.className = 'tabs__tab';
    tab.textContent = categoria.nombre;
    tabs.appendChild(tab);
    return tab;
  });
  const tabButtons = [todosTab, ...categoryTabs];
  rootEl.appendChild(tabs);

  let view = renderTodos(doc, data.categorias, acciones);
  rootEl.appendChild(view);

  const showView = (activeTab, crearVista) => {
    refrescos.length = 0;
    const nextView = crearVista();
    tabButtons.forEach((t) => t.classList.remove('tabs__tab--active'));
    activeTab.classList.add('tabs__tab--active');
    view.replaceWith(nextView);
    view = nextView;
  };

  todosTab.addEventListener('click', () => {
    showView(todosTab, () => renderTodos(doc, data.categorias, acciones));
  });

  categoryTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      showView(tab, () => renderGrid(doc, data.categorias[i].productos, acciones));
    });
  });

  return () => refrescos.forEach((refrescar) => refrescar());
}
