import { describirOpciones } from './opciones.js';
import { seleccionValida } from './pedido-reglas.js';

// Los renglones del carrito: uno por producto y sabores elegidos.
const idsDeOpciones = (opciones) => [...new Set(Array.isArray(opciones) ? opciones.map(String) : Object.keys(opciones ?? {}))].sort();
// En una promo, qué lleva cada una; `item.opciones` tiene el total.
const porPromo = ({ opciones, cantidad }) => Object.fromEntries(Object.entries(opciones).map(([id, n]) => [id, n / cantidad]));
const mezcla = (item) => (item.unidades ? JSON.stringify(porPromo(item)) : idsDeOpciones(item.opciones).join('-'));
const clave = (item) => `${item.productoId}-${mezcla(item)}`;

// Con sabores mezclados sueltos no se sabe de cuál sumar o restar.
export const ajustable = (item) => Boolean(item.unidades) || idsDeOpciones(item.opciones).length < 2;

const conTexto = (item) =>
  item.sabores?.length ? { ...item, opcionesTexto: describirOpciones(item.sabores, item.unidades ? porPromo(item) : item.opciones) } : item;

export function conCantidad(item, cantidad) {
  if (item.unidades) {
    const opciones = Object.fromEntries(Object.entries(porPromo(item)).map(([id, n]) => [id, n * cantidad]));
    return conTexto({ ...item, cantidad, opciones });
  }
  const [id] = idsDeOpciones(item.opciones);
  if (id === undefined) return { ...item, cantidad };
  const opciones = Array.isArray(item.opciones) ? Array(cantidad).fill(Number(id)) : { [id]: cantidad };
  return conTexto({ ...item, cantidad, opciones });
}

function unir(item, nuevo) {
  const opciones = Array.isArray(item.opciones)
    ? [...item.opciones, ...nuevo.opciones]
    : Object.fromEntries(Object.entries(item.opciones).map(([id, n]) => [id, n + nuevo.opciones[id]]));
  return conTexto({ ...item, cantidad: item.cantidad + nuevo.cantidad, opciones });
}

export function agregarItem(items, nuevo) {
  const igual = items.findIndex((item) => clave(item) === clave(nuevo));
  return igual < 0 ? [...items, nuevo] : items.map((item, i) => (i === igual ? unir(item, nuevo) : item));
}

export const sacarUno = (items, uno) =>
  items.flatMap((item) => {
    if (item !== uno) return [item];
    return ajustable(item) && item.cantidad > 1 ? [conCantidad(item, item.cantidad - 1)] : [];
  });

export const quitarProducto = (items, productoId) => items.filter((item) => item.productoId !== productoId);

// Solo para productos sin opciones: tienen un único renglón.
export const ponerCantidad = (items, productoId, cantidad) =>
  items.map((item) => (item.productoId === productoId ? conCantidad(item, cantidad) : item)).filter((item) => item.cantidad > 0);

function eleccionValida({ opciones, cantidad }, producto) {
  const ids = idsDeOpciones(opciones);
  if (!producto.max_opciones) return ids.length === 0;
  if (!ids.length || !ids.every((id) => producto.opciones.some((o) => String(o.id) === id))) return false;
  return seleccionValida({
    cantidad,
    unidades: producto.unidades,
    partes: producto.partes,
    opciones: producto.opciones,
    maxOpciones: producto.max_opciones,
    repartoOpciones: producto.reparto_opciones,
    seleccion: opciones,
  });
}

// El renglón con los datos de ahora, o null si así ya no se puede pedir.
export function alDia(item, producto) {
  if (!producto?.disponible || !eleccionValida(item, producto)) return null;
  return conTexto({ ...item, nombre: producto.nombre, precioUnitario: producto.precio_con_descuento, sabores: producto.opciones, unidades: producto.unidades });
}
