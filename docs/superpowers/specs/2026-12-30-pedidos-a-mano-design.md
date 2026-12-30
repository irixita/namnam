# Pedidos a mano

**Para qué:** muchos pedidos llegan por WhatsApp, por teléfono o en el local. Tienen que quedar en el mismo panel que los de la tienda.

**Cómo es:** "Cargar pedido", arriba de Pedidos, abre una sola pantalla: para quién es, qué pidió, cuándo y cómo, si ya pagó, y el total. Aprobado con una maqueta.

**Reglas**

- Comparte con la tienda la validación, los precios y el guardado (`netlify/lib/pedidos.js`) y el control − número + (`controlCantidad` en `public/catalogo.js`). Un mayorista paga su precio, sin compra mínima.
- A mano se puede lo que la tienda no deja: algo sin stock, un día cerrado, sin anticipación, sin horario. No se puede: algo oculto, un día que ya pasó o a más de 60 días.
- El teléfono es opcional (`clientes.telefono` puede ser NULL). Sin teléfono no se muestra ningún botón de WhatsApp. Un teléfono ya guardado, escrito de cualquier forma, no crea a otra persona.
- "Repetir ese pedido" usa los productos y precios de hoy; lo que ya no se puede pedir igual, se avisa.
- El mensaje pegado se lee en el celular (`public/admin/mensaje.js`), sin mandarlo a ningún lado. No adivina: si hay varios productos parecidos, los sabores no cierran o la cantidad no da justa, lo dice y no lo carga. Los combos se eligen siempre a mano.
- La confirmación por WhatsApp es opcional y la manda la persona; el sistema no manda nada solo. Cargar a mano no hace sonar la campana.
