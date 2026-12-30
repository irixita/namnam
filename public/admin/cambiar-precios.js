import { formatPrecio } from '../catalogo.js';
import { campo, el, lista, pantalla } from './dom.js';
import { leerMonto, precioNuevo } from './reglas.js';

const PRECIO_MAXIMO = 99999999;

export function renderCambiarPrecios(doc, { categorias, api, cambiar, volver }) {
  const conProductos = categorias.filter((c) => c.productos.length);
  const que = lista(doc, 'que', [['', 'A todos'], ...conProductos.map((c) => [String(c.id), `Solo ${c.nombre}`])], '');
  const como = lista(
    doc,
    'como',
    [
      ['+%', 'Subir un porcentaje'],
      ['+$', 'Sumar un monto fijo'],
      ['-%', 'Bajar un porcentaje'],
      ['-$', 'Restar un monto fijo'],
    ],
    '+%'
  );
  const valor = el(doc, 'input', { name: 'valor', inputmode: 'decimal', autocomplete: 'off', placeholder: 'Ej.: 10' });
  const redondeo = lista(
    doc,
    'redondeo',
    [
      ['100', 'A $100'],
      ['50', 'A $50'],
      ['10', 'A $10'],
      ['1', 'Sin redondear'],
    ],
    '100'
  );
  const filaValor = campo(doc, '', valor);
  const cambios = el(doc, 'ul', { class: 'cambios' });
  const iguales = el(doc, 'p', { class: 'ayuda', role: 'status' });
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const aplicar = el(doc, 'button', { type: 'submit', class: 'boton-principal' });
  let nuevos = [];

  function ver() {
    const [signo, unidad] = como.value;
    const porcentaje = unidad === '%';
    const monto = leerMonto(valor.value);
    const elegidos = categorias.filter((c) => !que.value || String(c.id) === que.value).flatMap((c) => c.productos);
    const calcular = (precio) =>
      monto > 0 ? precioNuevo(precio, { valor: monto, signo: signo === '-' ? -1 : 1, porcentaje, redondeo: Number(redondeo.value) }) : precio;

    filaValor.firstChild.textContent = porcentaje ? 'Porcentaje' : 'Monto';
    const todos = elegidos.map((p) => ({ id: p.id, nombre: p.nombre, antes: p.precio, despues: calcular(p.precio) }));
    nuevos = todos.filter((c) => c.despues !== c.antes);
    cambios.replaceChildren(
      ...todos.map((c) =>
        el(
          doc,
          'li',
          { 'data-cambio': c.id },
          el(doc, 'span', {}, c.nombre),
          c.despues === c.antes
            ? el(doc, 'span', {}, `${formatPrecio(c.antes)}${monto > 0 ? ' queda igual' : ''}`)
            : el(doc, 'span', {}, el(doc, 's', {}, formatPrecio(c.antes)), ' ', el(doc, 'b', {}, formatPrecio(c.despues)))
        )
      )
    );
    const quietos = monto > 0 ? todos.length - nuevos.length : 0;
    iguales.textContent = quietos ? `${quietos === 1 ? '1 queda igual' : `${quietos} quedan iguales`} por el redondeo.` : '';
    const mal =
      (valor.value.trim() && !(monto > 0) && 'Escribí un número mayor a 0.') ||
      (nuevos.some((c) => c.despues <= 0) && 'Algún precio quedaría en cero o menos.') ||
      (nuevos.some((c) => c.despues > PRECIO_MAXIMO) && 'Algún precio quedaría demasiado alto.');
    error.textContent = mal || '';
    aplicar.disabled = Boolean(mal) || !nuevos.length;
    aplicar.textContent = nuevos.length === 1 ? 'Cambiar 1 precio' : `Cambiar ${nuevos.length || ''} precios`.replace('  ', ' ');
  }
  for (const control of [que, como, valor, redondeo]) control.addEventListener('input', ver);

  async function alAplicar(evento) {
    evento.preventDefault();
    aplicar.disabled = true;
    error.textContent = '';
    try {
      await cambiar('/api/admin-precios', { cambios: nuevos.map(({ id, antes, despues }) => ({ id, antes, despues })) }, 'POST');
      await volver('Precios actualizados.');
    } catch (err) {
      if (err.status === 409) {
        const actuales = await api('/api/admin-productos').catch(() => null);
        if (actuales) categorias = actuales.categorias;
      }
      ver();
      error.textContent = err.message;
    }
  }

  ver();
  return pantalla(
    doc,
    'Cambiar precios',
    () => volver(),
    el(
      doc,
      'form',
      { class: 'ajustes', novalidate: true, onsubmit: alAplicar },
      campo(doc, '¿A qué productos?', que),
      campo(doc, '¿Qué hacemos?', como),
      el(doc, 'div', { class: 'dos' }, filaValor, campo(doc, 'Redondear', redondeo)),
      el(doc, 'section', {}, el(doc, 'h2', {}, 'Así quedan'), cambios),
      iguales,
      el(doc, 'p', { class: 'ayuda' }, 'Las promos conservan su descuento y los mayoristas, el suyo. Los pedidos ya hechos no cambian.'),
      error,
      aplicar
    )
  );
}
