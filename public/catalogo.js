import { renderOpciones } from './opciones.js';

export function formatPrecio(n) {
  return `$${Math.round(n).toLocaleString('es-AR')}`;
}

function renderStepper(doc, producto, onElegirOpciones) {
  const stepper = doc.createElement('div');
  stepper.setAttribute('data-stepper', '');

  const cantidadEl = doc.createElement('span');
  cantidadEl.setAttribute('data-stepper-cantidad', '');
  let cantidad = 1;
  cantidadEl.textContent = String(cantidad);

  const menos = doc.createElement('button');
  menos.setAttribute('data-stepper-menos', '');
  menos.textContent = '-';
  menos.addEventListener('click', () => {
    if (cantidad > 1) cantidad--;
    cantidadEl.textContent = String(cantidad);
  });

  const mas = doc.createElement('button');
  mas.setAttribute('data-stepper-mas', '');
  mas.textContent = '+';
  mas.addEventListener('click', () => {
    cantidad++;
    cantidadEl.textContent = String(cantidad);
  });

  const elegir = doc.createElement('button');
  elegir.setAttribute('data-elegir-opciones', '');
  elegir.textContent = 'Elegir opciones';
  elegir.addEventListener('click', () => onElegirOpciones(cantidad));

  stepper.append(menos, cantidadEl, mas, elegir);
  return stepper;
}

function renderProducto(doc, producto, onAgregar) {
  const card = doc.createElement('div');
  card.className = 'card';
  card.setAttribute('data-product', '');
  if (!producto.disponible) card.classList.add('card--unavailable');

  const foto = doc.createElement('div');
  foto.className = 'card__foto';
  if (producto.foto_url) {
    const img = doc.createElement('img');
    img.src = producto.foto_url;
    img.alt = producto.nombre;
    foto.appendChild(img);
  } else {
    foto.setAttribute('data-picture-slot', '');
    foto.appendChild(doc.createTextNode(`Foto: ${producto.nombre}`));
  }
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
    const add = doc.createElement('button');
    add.className = 'card__add';
    add.setAttribute('data-add', '');
    add.textContent = 'Agregar';
    add.addEventListener('click', () => {
      if (!producto.max_opciones) {
        onAgregar?.({
          productoId: producto.id,
          nombre: producto.nombre,
          precioUnitario: producto.precio_con_descuento,
          cantidad: 1,
          opciones: {},
        });
        return;
      }
      const stepper = renderStepper(doc, producto, (cantidad) => {
        stepper.remove();
        const contenedor = doc.createElement('div');
        card.appendChild(contenedor);
        renderOpciones(contenedor, {
          producto: { maxOpciones: producto.max_opciones, repartoOpciones: producto.reparto_opciones, opciones: producto.opciones },
          cantidad,
          onConfirm: (seleccion) => {
            contenedor.remove();
            onAgregar?.({
              productoId: producto.id,
              nombre: producto.nombre,
              precioUnitario: producto.precio_con_descuento,
              cantidad,
              opciones: seleccion,
            });
          },
        });
      });
      card.appendChild(stepper);
    });
    body.appendChild(add);
  } else {
    const noDisponible = doc.createElement('div');
    noDisponible.className = 'card__no-disponible';
    noDisponible.textContent = 'No disponible';
    body.appendChild(noDisponible);
  }

  card.appendChild(body);
  return card;
}

function renderGrid(doc, productos, onAgregar) {
  const grid = doc.createElement('div');
  grid.className = 'grid';
  for (const producto of productos) {
    grid.appendChild(renderProducto(doc, producto, onAgregar));
  }
  return grid;
}

function renderTodos(doc, categorias, onAgregar) {
  const container = doc.createElement('div');
  for (const categoria of categorias) {
    const section = doc.createElement('div');
    section.className = 'categoria-section';
    const titulo = doc.createElement('h2');
    titulo.className = 'categoria-section__titulo';
    titulo.textContent = categoria.nombre;
    section.append(titulo, renderGrid(doc, categoria.productos, onAgregar));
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

export function renderCatalogo(data, rootEl, { onAgregar } = {}) {
  const doc = rootEl.ownerDocument;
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

  let view = renderTodos(doc, data.categorias, onAgregar);
  rootEl.appendChild(view);

  const showView = (activeTab, nextView) => {
    tabButtons.forEach((t) => t.classList.remove('tabs__tab--active'));
    activeTab.classList.add('tabs__tab--active');
    view.replaceWith(nextView);
    view = nextView;
  };

  todosTab.addEventListener('click', () => {
    showView(todosTab, renderTodos(doc, data.categorias, onAgregar));
  });

  categoryTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      showView(tab, renderGrid(doc, data.categorias[i].productos, onAgregar));
    });
  });
}
