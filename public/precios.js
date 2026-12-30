// El único lugar que calcula un precio: lo usan el catálogo, los pedidos, la
// lista en PDF y el panel. Con descuento mayorista vale el menor de los dos
// precios; no se suman.
export function precioDe(producto, descuentoMayorista = null) {
  const precio = Number(producto.precio);
  const con = (pct) => (pct == null ? precio : Math.round(precio * (1 - Number(pct) / 100)));
  return { precio, precio_con_descuento: Math.min(con(producto.descuento_pct), con(descuentoMayorista)) };
}
