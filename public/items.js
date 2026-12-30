import { describirOpciones } from './opciones.js';

// Los renglones del carrito: uno por producto y sabores elegidos.
const idsDeOpciones = (opciones) => [...new Set(Array.isArray(opciones) ? opciones.map(String) : Object.keys(opciones ?? {}))].sort();
const clave = (item) => [item.productoId, ...idsDeOpciones(item.opciones)].join('-');

// Con sabores mezclados no se sabe de cuál sumar o restar.
export const ajustable = (item) => idsDeOpciones(item.opciones).length < 2;

const conTexto = (item) => (item.sabores?.length ? { ...item, opcionesTexto: describirOpciones(item.sabores, item.opciones) } : item);

export function conCantidad(item, cantidad) {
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
