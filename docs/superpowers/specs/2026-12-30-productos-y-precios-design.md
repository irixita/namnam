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

# Fotos de los productos

Pedido el 30/12/2026, sobre la misma pantalla de editar.

- En "Editar producto" se elige una foto del celular o la compu, se ve cómo
  queda y se guarda junto con el resto. También se puede cambiar o quitar.
- El navegador la achica antes de mandarla (1200 px como mucho, JPEG). Así pesa
  poco y no lleva datos de la cámara, como el lugar donde se sacó.
- Se guarda en la misma base que los productos. La alternativa, un depósito de
  archivos aparte, suma una pieza más para unas decenas de fotos livianas.
- Cada foto tiene su propia dirección, que nunca cambia de contenido: los
  navegadores y la red de Netlify la guardan y no la piden de nuevo.
- Si una foto no carga, la tarjeta muestra el recuadro de siempre.
- La lista en PDF no lleva fotos.

## Varias fotos por producto

Pedido el 30/12/2026: "más de una foto por producto y mostrarlo tipo carrusel".

- Hasta 5 por producto. La primera es la principal: es la que se ve al entrar y
  en la lista del panel. Cualquiera se puede poner primera o quitar.
- En la tienda se pasan con el dedo, con puntos que dicen cuántas hay. En la
  compu aparecen flechas. Con una sola foto se ve igual que antes.
- El panel manda la lista completa en orden: las que ya estaban van con su
  dirección y las nuevas en base64. Lo que no viene en la lista se borra.

## Promos y bandejas con sabores mezclados

Pedido el 30/12/2026: en "4 burritos por $22.000" o una bandeja de 24 se pueden
mezclar los sabores.

- Un producto con opciones puede decir cuántas unidades trae. El cliente reparte
  justo esa cantidad entre los sabores; "Completar" pone las que faltan en uno.
- El precio es por promo, no por unidad. El tope de sabores distintos, si hay,
  vale para cada promo.
- Dos promos con la misma mezcla son un renglón con cantidad 2; con otra mezcla
  van aparte, para que en la cocina se sepa qué lleva cada una.
- El pedido guarda el total de unidades de cada sabor, así "Falta preparar" suma
  bien sin cambios.

## Combos: varias cosas para elegir

Aprobado el 31/12/2026 para el combo semanal (2 docenas de sorrentinos, 3 tartas
y 12 bombas de papa) y otros tres.

- Un combo tiene de 2 a 10 partes. Cada una dice qué es, cuántas trae y qué
  opciones hay. Una parte con una sola opción va fija: no hay nada que elegir.
- El cliente ve todas las partes juntas y agrega el combo cuando cada una está
  completa. El precio es por combo.
- Por dentro es una promo que trae la suma de todas las partes, así el carrito
  y "Falta preparar" funcionan igual; además se controla cada parte.
- La parte se guarda como texto en cada opción: un pedido viejo sigue diciendo
  qué era aunque después se cambie el combo. Se consideró una tabla aparte, pero
  sumaba una pieza sin dar nada más.
- "Jamón y queso" puede estar en sorrentinos y en tartas: siempre se muestra
  con el nombre de su parte.
