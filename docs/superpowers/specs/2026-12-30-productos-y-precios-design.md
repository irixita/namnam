# Diseño: productos y precios desde el panel

Aprobado el 30/12/2026 sobre una maqueta que se podía tocar.

## Para qué

El dueño depende hoy de quien programa para cambiar un nombre, un precio o un
sabor. Con esto maneja su catálogo solo, y sube todos los precios de una vez.

## Qué hace

1. **Productos.** Agregar y editar: nombre, categoría (o una nueva), precio,
   descuento opcional, disponibilidad (a la venta, sin stock, oculto) y
   opciones para elegir, con un máximo opcional de distintas por pedido.
   "Marcar sin stock" sigue a un toque en la lista.
2. **Cambiar precios.** Subir o bajar un porcentaje o un monto, a todo o a una
   categoría, con redondeo a $100 (o $50, $10, nada). Se ve cada precio antes y
   después. El último cambio se puede deshacer durante 24 horas.
3. **Lista de precios en PDF.** Desde el panel, con los precios de la tienda o
   los de un mayorista. Un mayorista que ingresó baja la suya.

## Reglas

- Los precios son en pesos enteros, sin centavos.
- Si se cambian las opciones con la tienda abierta, un carrito que ya no vale
  se actualiza solo y lo avisa.
- Un producto no se borra: se oculta. Los pedidos viejos lo siguen mostrando.
- Quitar una opción no cambia los pedidos que ya la tenían.
- Una categoría sin productos visibles no aparece en la tienda.
- El servidor cambia los precios solo si siguen siendo los que se vieron; si
  no, pide revisar. Deshacer no toca un precio que se editó después.
- Los descuentos (promo y mayorista) son porcentajes y no se modifican. Los
  pedidos ya hechos guardan su precio.
- La lista no incluye ocultos ni sin stock.
- Publicar una versión nueva no vuelve a escribir productos.

## Enfoques

- **Precios nuevos calculados por la pantalla y verificados por el servidor**
  (elegido): se guarda exactamente lo que se vio. Calcularlos de nuevo en el
  servidor duplicaría la cuenta y podría dar otra cosa.
- **PDF armado en el servidor** (elegido): sale igual en cualquier teléfono.
  Imprimir la página desde el navegador es incómodo en el celular.

## Afuera

Fotos, renombrar u ordenar categorías, y ordenar productos a mano.
