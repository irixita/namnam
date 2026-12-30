import { crearIcono, TACHO } from '../contador.js';
import { formatPrecio } from '../catalogo.js';
import { precioDe } from '../precios.js';
import { campo, el, lista, pantalla } from './dom.js';
import { campoFotos } from './foto.js';
import { editorOpciones, editorPartes } from './opciones-form.js';
import { leerMonto } from './reglas.js';

const NUEVA = 'nueva';
const estadoDe = (p) => (p.oculto ? 'oculto' : p.disponible ? 'venta' : 'sin');

const falta = (texto) => {
  throw new Error(texto);
};

// Agrega un producto o, si viene uno, lo edita.
export function renderProductoForm(doc, { categorias, producto, cambiar, volver, achicarFoto, memoria }) {
  const suya = producto && categorias.find((c) => c.productos.includes(producto));

  const texto = (name, valor, extra = {}) => el(doc, 'input', { name, value: valor, autocomplete: 'off', ...extra });
  const nombre = texto('nombre', producto?.nombre, { maxlength: 80 });
  const precio = texto('precio', producto && String(producto.precio).replace('.', ','), { inputmode: 'numeric' });
  const descuento = texto('descuento', producto?.descuento_pct != null ? String(producto.descuento_pct).replace('.', ',') : null, {
    inputmode: 'decimal',
    placeholder: 'Ej.: 20',
  });
  const categoria = lista(
    doc,
    'categoria',
    [...categorias.map((c) => [String(c.id), c.nombre]), [NUEVA, 'Crear una categoría nueva…']],
    String((suya ?? categorias[0])?.id ?? NUEVA)
  );
  const categoriaNueva = texto('categoria_nueva', null, { maxlength: 40 });
  const filaNueva = campo(doc, 'Nombre de la categoría nueva', categoriaNueva);
  const disponibilidad = lista(
    doc,
    'disponibilidad',
    [
      ['venta', 'A la venta'],
      ['sin', 'Sin stock: se ve, pero no se puede pedir'],
      ['oculto', 'Oculto: no se ve en la tienda'],
    ],
    producto ? estadoDe(producto) : 'venta'
  );
  const error = el(doc, 'p', { class: 'aviso-error', role: 'alert' });
  const guardar = el(doc, 'button', { type: 'submit', class: 'boton-principal' }, 'Guardar');
  const fotos = campoFotos(doc, {
    fotos: producto?.fotos ?? [],
    achicar: achicarFoto,
    alOcupar: (ocupado) => {
      guardar.disabled = ocupado;
    },
    alFallar: (mensaje) => {
      error.textContent = mensaje;
    },
  });

  const verCategoria = () => {
    filaNueva.hidden = categoria.value !== NUEVA;
  };
  categoria.addEventListener('change', verCategoria);

  const previa = el(doc, 'span', {});
  function verPrecio() {
    const valor = leerMonto(precio.value);
    const pct = leerMonto(descuento.value);
    if (!(valor > 0)) {
      previa.replaceChildren('Poné el precio para ver cómo queda.');
      return;
    }
    const { precio_con_descuento: final } = precioDe({ precio: valor, descuento_pct: pct > 0 && pct < 100 ? pct : null });
    previa.replaceChildren(...(final < valor ? [el(doc, 's', {}, formatPrecio(valor)), ' '] : []), el(doc, 'b', {}, formatPrecio(final)));
  }
  for (const control of [precio, descuento]) control.addEventListener('input', verPrecio);

  // Las opciones: sabores, talles o colores.
  const alFallar = (mensaje) => {
    error.textContent = mensaje;
  };
  const unidades = texto('unidades', producto?.unidades, { inputmode: 'numeric', placeholder: 'Ej.: 4', maxlength: 4 });
  const filaUnidades = el(
    doc,
    'div',
    { 'data-unidades': true },
    campo(doc, 'Unidades que trae (opcional)', unidades),
    el(doc, 'p', { class: 'ayuda' }, 'Para promos y bandejas: si trae 4, el cliente reparte esas 4 entre las opciones. Si se vende de a una, dejalo vacío.')
  );
  const maximo = el(doc, 'select', { name: 'maximo' });
  const filaMaximo = campo(doc, '¿Cuántas distintas se pueden combinar?', maximo, { 'data-maximo': true });
  let sueltas;
  function verMaximo(tope = maximo.value) {
    const n = sueltas?.valor().length ?? producto?.opciones.length ?? 0;
    filaMaximo.hidden = filaUnidades.hidden = n < 2;
    maximo.replaceChildren(
      el(doc, 'option', { value: '' }, 'Todas las que quiera'),
      ...Array.from({ length: Math.max(0, n - 1) }, (_, i) => el(doc, 'option', { value: i + 1 }, `Hasta ${i + 1}`))
    );
    maximo.value = Number(tope) < n ? tope : '';
  }
  sueltas = editorOpciones(doc, { opciones: producto?.opciones ?? [], alCambiar: () => verMaximo(), alFallar });

  // Un combo tiene varias cosas para elegir, cada una con sus opciones.
  let combo = producto?.partes ? editorPartes(doc, { partes: producto.partes, alFallar }) : null;
  const seccion = el(doc, 'section', { class: 'opciones-editar' });
  const enlace = (textoBoton, alTocar) => el(doc, 'button', { type: 'button', class: 'boton-chico', onclick: alTocar }, textoBoton);
  function verSeccion() {
    seccion.replaceChildren(
      el(doc, 'h2', {}, combo ? 'Qué trae el combo' : 'Opciones para elegir'),
      el(
        doc,
        'p',
        { class: 'ayuda' },
        combo
          ? 'El cliente completa cada parte por separado. Si una parte tiene una sola opción, va fija.'
          : 'Sabores, colores o talles. No cambian el precio. Si no tiene, dejalo vacío.'
      ),
      ...(combo ? combo.nodos : [...sueltas.nodos, filaUnidades, filaMaximo]),
      combo
        ? enlace('No es un combo', () => {
            combo = null;
            alFallar('');
            verSeccion();
          })
        : enlace('Armar un combo', () => {
            const opciones = sueltas.valor();
            const partes = opciones.length ? [{ nombre: '', unidades: unidades.value, opciones }] : [];
            combo = editorPartes(doc, { partes, alFallar });
            alFallar('');
            verSeccion();
            seccion.querySelector('[name="parte_nombre"]').focus();
          })
    );
  }

  function leer() {
    const datos = { nombre: nombre.value.trim(), precio: leerMonto(precio.value), descuento_pct: null };
    if (!datos.nombre) falta('Falta el nombre.');
    if (!(datos.precio > 0)) falta('Revisá el precio: tiene que ser un número mayor a 0.');
    if (!Number.isInteger(datos.precio)) falta('Poné el precio sin centavos.');
    if (descuento.value.trim()) {
      datos.descuento_pct = leerMonto(descuento.value);
      if (!(datos.descuento_pct > 0 && datos.descuento_pct < 100)) falta('El descuento va entre 1 y 99. Si no tiene, dejalo vacío.');
    }
    datos.disponible = disponibilidad.value === 'oculto' ? (producto?.disponible ?? true) : disponibilidad.value === 'venta';
    datos.oculto = disponibilidad.value === 'oculto';
    if (categoria.value === NUEVA) {
      datos.categoria_nueva = categoriaNueva.value.trim();
      if (!datos.categoria_nueva) falta('Falta el nombre de la categoría nueva.');
    } else datos.categoria_id = Number(categoria.value);
    datos.fotos = fotos.valor();
    if (combo) return { ...datos, partes: combo.valor() };
    const opciones = sueltas.valor();
    datos.unidades = opciones.length > 1 && unidades.value.trim() ? Number(unidades.value) : null;
    if (datos.unidades !== null && !(Number.isInteger(datos.unidades) && datos.unidades > 1 && datos.unidades <= 1000)) {
      falta('Las unidades que trae van de 2 a 1000. Si se vende de a una, dejalo vacío.');
    }
    return { ...datos, opciones, maximo: maximo.value ? Number(maximo.value) : null, partes: null };
  }

  // Solo lo que cambió: otra persona pudo tocar el resto mientras tanto.
  const original = producto && { ...producto, categoria_id: suya.id };
  const soloCambios = (datos) =>
    Object.fromEntries(Object.entries(datos).filter(([clave, valor]) => JSON.stringify(valor) !== JSON.stringify(original[clave])));

  async function alGuardar(evento) {
    evento.preventDefault();
    if (!(combo ?? sueltas).sumar()) return;
    guardar.disabled = true;
    try {
      const datos = producto ? soloCambios(leer()) : leer();
      if (!producto) await cambiar('/api/admin-productos', datos, 'POST');
      else if (Object.keys(datos).length) await cambiar(`/api/admin-productos?id=${producto.id}`, datos);
      await volver(producto ? 'Cambios guardados.' : 'Producto agregado.');
    } catch (err) {
      error.textContent = err.message;
      guardar.disabled = false;
    }
  }

  const borrar = el(doc, 'button', { type: 'button', class: 'boton-chico boton-chico--quitar', onclick: alBorrar }, crearIcono(doc, TACHO), 'Borrar producto');
  async function alBorrar() {
    const pregunta = `¿Borrar "${producto.nombre}"? Deja de verse en la tienda y en el panel. Los pedidos que ya lo tienen no cambian.`;
    if (!doc.defaultView.confirm(pregunta)) return;
    borrar.disabled = true;
    try {
      await cambiar(`/api/admin-productos?id=${producto.id}`, undefined, 'DELETE');
      memoria.borrado = producto;
      await volver(`Borraste "${producto.nombre}".`);
    } catch (err) {
      error.textContent = err.message;
      borrar.disabled = false;
    }
  }

  verCategoria();
  verPrecio();
  verMaximo(String(producto?.maximo ?? ''));
  verSeccion();
  const nodo = pantalla(
    doc,
    producto ? 'Editar producto' : 'Producto nuevo',
    () => volver(),
    el(
      doc,
      'form',
      { class: 'ajustes', novalidate: true, onsubmit: alGuardar },
      fotos.nodo,
      campo(doc, 'Nombre', nombre),
      campo(doc, 'Categoría', categoria),
      filaNueva,
      el(doc, 'div', { class: 'dos' }, campo(doc, 'Precio', precio), campo(doc, 'Descuento % (opcional)', descuento)),
      el(doc, 'div', { class: 'previa', 'data-previa': true }, el(doc, 'p', {}, 'En la tienda'), previa),
      campo(doc, 'Disponibilidad', disponibilidad),
      seccion,
      error,
      guardar
    ),
    producto && el(doc, 'div', { class: 'borrar-producto' }, borrar)
  );

  // Las opciones que ya se sumaron están como texto en la sección.
  const comoEsta = () =>
    JSON.stringify([fotos.valor(), [...nodo.querySelectorAll('input:not([type="file"]), select')].map((c) => c.value), seccion.textContent]);
  const alAbrir = comoEsta();
  nodo.puedeSalir = () =>
    comoEsta() === alAbrir || doc.defaultView.confirm(producto ? '¿Salir sin guardar los cambios?' : '¿Salir sin guardar este producto?');
  return nodo;
}
