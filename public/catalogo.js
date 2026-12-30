import { alVolverAtras } from './atras.js';
import { armarContador, crearContador, crearTacho } from './contador.js';
import { renderFotos } from './fotos.js';
import { ajustable } from './items.js';
import { describirOpciones, porRenglones, renderOpciones } from './opciones.js';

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
    soltar();
    fondo.remove();
    alCerrar();
  };
  const soltar = alVolverAtras(doc.defaultView, cerrar);
  cerrarBtn.addEventListener('click', cerrar);
  fondo.addEventListener('click', (e) => {
    if (e.target === fondo) cerrar();
  });
  fondo.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cerrar();
  });

  return { fondo, hoja, contenido, cerrar };
}

// Lo que se agrega al carrito. Una promo va entera, con su mezcla. Si cada
// unidad es de una sola opción, cada una va en su renglón y ahí se le puede
// cambiar la cantidad.
export function itemsElegidos(producto, seleccion) {
  const crear = (cantidad, opciones) => ({
    productoId: producto.id,
    nombre: producto.nombre,
    precioUnitario: producto.precio_con_descuento,
    cantidad,
    opciones,
    sabores: producto.opciones,
    unidades: producto.unidades,
    opcionesTexto: describirOpciones(producto.opciones, opciones),
  });
  if (producto.unidades) return [crear(1, seleccion)];
  const pares = Object.entries(seleccion);
  if (producto.reparto_opciones === 'independiente') return pares.map(([id, n]) => crear(n, Array(n).fill(Number(id))));
  return [crear(pares.reduce((total, [, n]) => total + n, 0), seleccion)];
}

// Los renglones del carrito de un producto, para elegir de cuál sacar.
function renderSacar(contenido, renglones, alElegir) {
  const doc = contenido.ownerDocument;
  for (const item of renglones) {
    const fila = doc.createElement('div');
    fila.className = 'opciones-fila';
    const texto = doc.createElement('span');
    texto.className = 'opciones-elegidas';
    texto.textContent = item.unidades ? `${item.cantidad} × ${porRenglones(item.opcionesTexto)}` : item.opcionesTexto;
    const boton = doc.createElement('button');
    boton.type = 'button';
    boton.className = 'boton-chico';
    boton.setAttribute('data-sacar', '');
    boton.textContent = ajustable(item) && item.cantidad > 1 ? 'Sacar uno' : 'Quitar';
    boton.setAttribute('aria-label', `${boton.textContent}: ${item.opcionesTexto}`);
    boton.addEventListener('click', () => alElegir(item));
    fila.append(texto, boton);
    contenido.append(fila);
  }
}

// − número +, con lo que ya hay en el carrito. Con opciones, el + abre la hoja
// para elegirlas y el − pregunta cuál sacar si hay más de una. También lo usa
// el panel para cargar pedidos. `renglonesDe` da los renglones del producto.
export function controlCantidad(doc, producto, { onAgregar, onCantidad, onSacar, onQuitar, renglonesDe = () => [] }) {
  const zona = doc.createElement('div');
  zona.className = 'card__control';
  const cuantos = () => renglonesDe(producto.id).reduce((total, item) => total + item.cantidad, 0);

  // Con una sola unidad alcanza con el −.
  const tacho = crearTacho(doc, `Quitar todo: ${producto.nombre}`, () => {
    onQuitar?.(producto.id);
    zona.querySelector('[data-mas]').focus();
  });
  tacho.setAttribute('data-tacho', '');
  const verTacho = () => {
    tacho.disabled = cuantos() < 2;
  };
  verTacho();

  if (!producto.max_opciones) {
    const { nodo, poner } = crearContador(doc, {
      cantidad: cuantos(),
      nombre: producto.nombre,
      alCambiar: (cantidad) => {
        if (cuantos()) onCantidad?.(producto.id, cantidad);
        else onAgregar?.({ productoId: producto.id, nombre: producto.nombre, precioUnitario: producto.precio_con_descuento, cantidad, opciones: {} });
      },
    });
    zona.append(nodo);
    const refrescar = () => {
      poner(cuantos());
      verTacho();
    };
    return { zona, tacho, refrescar };
  }

  function abrir(titulo, dibujar, boton) {
    if (zona.querySelector('[data-hoja]')) return;
    const { fondo, hoja, contenido, cerrar } = abrirHoja(doc, titulo, () => boton.focus());
    dibujar(contenido, cerrar);
    zona.append(fondo);
    hoja.focus();
  }
  const elegir = (evento) =>
    abrir(
      producto.nombre,
      (contenido, cerrar) =>
        renderOpciones(contenido, {
          producto: {
            maxOpciones: producto.max_opciones,
            repartoOpciones: producto.reparto_opciones,
            opciones: producto.opciones,
            unidades: producto.unidades,
            partes: producto.partes,
          },
          onConfirm: (seleccion) => {
            cerrar();
            itemsElegidos(producto, seleccion).forEach((item) => onAgregar?.(item));
          },
        }),
      evento.currentTarget
    );
  const sacar = (evento) => {
    const renglones = renglonesDe(producto.id);
    if (!renglones.length) return;
    if (renglones.length === 1 && ajustable(renglones[0])) {
      onSacar?.(renglones[0]);
      return;
    }
    abrir(
      '¿Cuál querés sacar?',
      (contenido, cerrar) =>
        renderSacar(contenido, renglones, (item) => {
          cerrar();
          onSacar?.(item);
        }),
      evento.currentTarget
    );
  };

  const valor = doc.createElement('output');
  const { nodo, marcar } = armarContador(doc, { nombre: producto.nombre, valor, alRestar: sacar, alSumar: elegir });
  zona.append(nodo);
  const refrescar = () => {
    valor.textContent = String(cuantos());
    marcar(cuantos());
    verTacho();
  };
  refrescar();
  return { zona, tacho, refrescar };
}

function renderProducto(doc, producto, acciones) {
  const card = doc.createElement('div');
  card.className = 'card';
  card.setAttribute('data-product', '');
  if (!producto.disponible) card.classList.add('card--unavailable');

  const foto = renderFotos(doc, producto);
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
  const fila = doc.createElement('div');
  fila.className = 'card__fila';
  fila.append(precio);
  body.append(fila);

  if (producto.disponible) {
    const { zona, tacho, refrescar } = controlCantidad(doc, producto, acciones);
    fila.append(tacho);
    acciones.refrescos.push(refrescar);
    body.appendChild(zona);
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
export function renderCatalogo(data, rootEl, acciones = {}) {
  const doc = rootEl.ownerDocument;
  const refrescos = [];
  acciones = { ...acciones, refrescos };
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
