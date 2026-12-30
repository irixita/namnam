function formatPrecio(n) {
  return `$${Math.round(n).toLocaleString('es-AR')}`;
}

function renderProducto(doc, producto) {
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

function renderGrid(doc, productos) {
  const grid = doc.createElement('div');
  grid.className = 'grid';
  for (const producto of productos) {
    grid.appendChild(renderProducto(doc, producto));
  }
  return grid;
}

export function renderError(rootEl, message) {
  const doc = rootEl.ownerDocument;
  rootEl.innerHTML = '';
  const p = doc.createElement('p');
  p.className = 'catalogo-error';
  p.textContent = message;
  rootEl.appendChild(p);
}

export function renderCatalogo(data, rootEl) {
  const doc = rootEl.ownerDocument;
  rootEl.innerHTML = '';

  const tabs = doc.createElement('div');
  tabs.className = 'tabs';
  const tabButtons = data.categorias.map((categoria, i) => {
    const tab = doc.createElement('button');
    tab.className = 'tabs__tab' + (i === 0 ? ' tabs__tab--active' : '');
    tab.textContent = categoria.nombre;
    tabs.appendChild(tab);
    return tab;
  });
  rootEl.appendChild(tabs);

  let grid = renderGrid(doc, data.categorias[0]?.productos ?? []);
  rootEl.appendChild(grid);

  tabButtons.forEach((tab, i) => {
    tab.addEventListener('click', () => {
      tabButtons.forEach((t) => t.classList.remove('tabs__tab--active'));
      tab.classList.add('tabs__tab--active');
      const nextGrid = renderGrid(doc, data.categorias[i].productos);
      grid.replaceWith(nextGrid);
      grid = nextGrid;
    });
  });
}
