# Mayoristas: ingreso, precios y lo que deben

Estado: **aprobado por el dueño el 30/12/2026**. Construido el mismo día.

## Para qué

El negocio vende también a mayoristas, a un precio menor. El dueño quiere:

- que **solo ellos** vean ese precio;
- tenerlos **registrados**, para saber quién pidió;
- **no olvidarse de cobrarles**, porque muchas veces piden y pagan después.

La lista de mayoristas y sus descuentos todavía no existen: se cargan en el
panel cuando estén. Nada de este diseño los necesita para construirse.

## Cómo se usa

### El dueño

En **Clientes** aparece arriba una sección **Mayoristas**:

```
Mayoristas                         [ Agregar mayorista ]

Almacén Zoe                                Mayorista 15%
Debe $84.000 · 3 pedidos entregados sin pagar
En camino $20.000 · 1 pedido
[ Ver pedidos ]  [ Mandar invitación ]  [ Más opciones ]
```

1. **Agregar mayorista** pide nombre, teléfono y porcentaje de descuento. Si
   ese teléfono ya es de un cliente, se usa el mismo: conserva su historial.
2. **Mandar invitación** abre WhatsApp con el mensaje y el link ya escritos.
3. **Ver pedidos** muestra los que faltan cobrar, cada uno con "Marcar pagado".
4. **Más opciones** permite cambiar el descuento y quitar el acceso.

En la lista de pedidos, los suyos llevan la etiqueta **Mayorista**.

### El mayorista

1. Abre la invitación y crea su contraseña (8 caracteres o más). Queda ingresado.
2. Ve la misma tienda, con sus precios y el cartel "Precios mayoristas ·
   Almacén Zoe · Salir".
3. Pide como cualquiera, sin escribir nombre ni teléfono: ya se sabe quién es.
4. La próxima vez entra directo. Si se cerró la sesión, usa **Ingresar
   como mayorista**, al pie de `/tienda/`, o entra por `/mayorista/`, con su teléfono y contraseña.

## Reglas

**Precios**
- Un porcentaje por mayorista, sobre todos los productos.
- En un producto con promo, paga **el menor** de los dos precios. No se suman.
- No se le aplica el descuento por efectivo o transferencia.
- **Compra mínima**: un monto en Ajustes, el mismo para todos los mayoristas
  (vacío: sin mínimo). Cuenta los productos a precio mayorista, sin el envío.
  Mientras no llega, la tienda le dice cuánto le falta y no lo deja confirmar.
  El servidor controla lo mismo.
- El envío, los horarios y la anticipación son los mismos que para el resto.
- Si cambia su descuento, vale para los pedidos nuevos. Los hechos no cambian.
- El precio lo calcula siempre el servidor según quién ingresó. Ningún link ni
  dato que mande la página lo decide.

**Invitación**
- Sirve una sola vez y vence a los 7 días. Se gasta al crear la contraseña, no
  al abrirla: WhatsApp abre los links para mostrar la vista previa.
- Mandar otra anula la anterior.
- Es también la forma de recuperar una contraseña olvidada. Al crear la nueva
  se cierran todas las sesiones de esa cuenta.

**Ingreso**
- La sesión dura 90 días en cada dispositivo.
- Después de 10 intentos fallidos en 15 minutos, por teléfono o por conexión,
  hay que esperar. Las sesiones ya abiertas siguen funcionando.
- El mensaje de error es el mismo si el teléfono no existe o si la contraseña
  está mal, para no revelar quién es mayorista.
- Se acepta el teléfono escrito con o sin 0, 15, 54 o espacios.
- **Quitar acceso** cierra sus sesiones y anula la invitación al instante. Sus
  pedidos y su deuda quedan.

**Pedidos**
- No tienen el tope de 5 por teléfono. El de 60 por conexión sigue.
- Si la sesión venció mientras armaba el pedido, la tienda pide ingresar de
  nuevo y conserva el carrito. Nunca lo cobra en silencio a precio común.

**Lo que debe**
- **Debe**: pedidos hechos con su cuenta, entregados y sin pagar.
- **En camino**: los que todavía no se entregaron y no están pagos.
- Los cancelados no cuentan.

**Alguien usa su teléfono sin haber ingresado.** En la tienda común el
teléfono no se verifica. Para que nadie pueda cargarle una deuda a un
mayorista ni ver sus datos con solo escribir su número:
- ese pedido entra a precio común, sin la etiqueta, y **no suma a su deuda**;
- no le cambia el nombre guardado;
- la tienda no completa sola el nombre ni las direcciones de un mayorista.

## Qué no incluye

- **Entrar con Google.** Pedido por el dueño para después, como segunda forma
  de entrar a la misma cuenta.
- **Límite de crédito y cuenta corriente completa** (pagos parciales, historial
  de pagos). El dueño confirmó el límite de crédito para la etapa que sigue.
- Un precio distinto por producto. Si el porcentaje no alcanza, se agrega.
- Que el mayorista vea en la tienda cuánto debe o sus pedidos anteriores.
- Que alguien se registre solo: solo el dueño da de alta.

## Lo que ningún sistema evita

Un mayorista puede prestar su contraseña o mostrar la pantalla. Lo pedido con
su cuenta queda a su nombre, y se le puede quitar el acceso.

## Formas que se consideraron

| | A favor | En contra |
|---|---|---|
| **Teléfono y contraseña propia** (elegida) | Le sirve a cualquiera; no depende de otra empresa | Se puede olvidar |
| Link personal | Sin claves | Quien recibe el link ve los precios. El dueño lo descartó por eso |
| Cuenta de Google | Más difícil de prestar | Exige cuenta de Google y configuración aparte. Queda para después |

## Para quien lo construya

**Restricciones**
- La cuenta va aparte del cliente (una por cliente, con descuento y acceso), y
  la forma de entrar va aparte de la cuenta: Google se tiene que poder sumar
  sin tocar precios, pedidos ni deuda.
- Cada pedido guarda si se hizo con una cuenta mayorista. La deuda sale de ahí,
  no del teléfono.
- Las contraseñas se guardan con `scrypt` y sal propia; invitaciones y sesiones,
  solo como hash. Quitar el acceso tiene que cortar las sesiones en el momento.
- El link lleva el código después de `#`, para que no quede en registros.
- Cookie `HttpOnly; Secure; SameSite=Strict`, distinta de la del panel. Una
  sesión de mayorista nunca abre una función `admin-*`.
- Las respuestas con precios mayoristas llevan `Cache-Control: private, no-store`.
- El precio mayorista se calcula en un solo lugar, usado por el catálogo y por
  la creación del pedido, con el mismo redondeo que hoy.
- Todo es por negocio (`negocio_id`): sirve para otros rubros.
- Sin dependencias nuevas.

**A elección de quien construye:** nombres de tablas y funciones, si la sesión
vive en una tabla o en un contador de versión, y el detalle visual, siguiendo
el estilo actual del panel y de la tienda.

## Cómo se sabe que está bien

- Sin ingresar, ninguna respuesta de la tienda contiene un precio mayorista ni
  indica que un teléfono es de un mayorista.
- Una invitación usada, vencida o reemplazada no permite crear una contraseña.
- Con el acceso quitado, el próximo pedido con esa sesión es rechazado.
- Un pedido mayorista por debajo del mínimo es rechazado, también si se manda
  salteando la página.
- El total que ve el mayorista es el que se guarda, con y sin promo.
- Un pedido con el teléfono de un mayorista y sin ingresar no cambia su deuda.

## Decisiones tomadas al construir

- El dueño puede corregir nombre y teléfono desde "Más opciones". Cambiar el teléfono borra la contraseña, las sesiones y la invitación: quien tenía el número equivocado pudo haberlas usado.
- Al registrar un mayorista se juntan en su cuenta los pedidos y direcciones que ese número ya tenía, escrito de cualquier forma.
- Un pedido sin ingresar con el teléfono de un mayorista queda en un cliente aparte, con el nombre que se escribió. Así no se puede averiguar desde la tienda qué teléfonos son de mayoristas.
- La tienda manda el total que mostró, solo para comparar. Si no coincide con el del servidor, no guarda el pedido, muestra los precios nuevos y pide confirmar otra vez.
- El WhatsApp del negocio se edita en Ajustes.

## App instalable

- El panel y la tienda de los mayoristas se instalan como dos apps web separadas, sin tiendas de aplicaciones.
- El panel ofrece "Instalar el panel en este dispositivo" en Ajustes. La tienda ofrece "Instalar la app" solo a quien ingresó como mayorista.
- La app de los mayoristas usa `/tienda/`, que muestra la misma página que `/`. Si usara `/`, abarcaría también `/admin/` y las dos chocarían en un mismo teléfono.
- En iPhone no se puede abrir el cartel de instalar desde la página: el botón muestra los pasos.
- La app instalada abre el ingreso si no hay una sesión. No guarda nada para usar sin conexión: los precios siempre vienen del servidor.

## Cambio: el acceso se pide y se autoriza

- La tienda común ya no nombra a los mayoristas. Solo en `/tienda/`, adonde llega quien ya entró, aparece "Ingresar como mayorista" si se cerró la sesión.
- `/mayorista/` es la puerta: entrar, o pedir el acceso. El negocio comparte `/mayorista/?pedir` desde Clientes.
- Pedir el acceso guarda una fila en `solicitudes_mayorista` y avisa al panel. No crea cuenta ni muestra precios.
- **Autorizar** (con el descuento) crea la cuenta por el mismo camino que "Agregar mayorista" y deja lista la invitación de WhatsApp. Como llega a ese número, nadie puede entrar con el teléfono de otro.
- Si el teléfono ya es de un mayorista, la respuesta es la misma y no queda nada pendiente: no se puede averiguar quién lo es.
