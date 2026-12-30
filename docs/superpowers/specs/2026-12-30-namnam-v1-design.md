# Diseño: Nam Nam v1 — rediseño desde cero

## Intención y por qué

Nam Nam es la app de gestión de pedidos de un microemprendimiento (hoy de
comida; el modelo de datos no debe asumir un rubro). El código y el
repositorio actuales están vacíos — este es un rediseño que arranca de cero,
no una migración.

El dueño del negocio quiere modernizar la herramienta con un estilo
profesional y simple, sin funciones que no va a usar todavía. Hoy toma
pedidos por WhatsApp a mano; quiere una herramienta que:

- le permita compartir un link público para que los clientes arme su propio
  pedido (catálogo con fotos, precios y opciones), reduciendo la carga manual;
- le dé, para los pedidos que igual le siguen llegando por WhatsApp en texto,
  una forma rápida de cargarlos con la misma lógica de catálogo;
- reemplace sus anotaciones sueltas por un panel visual de pedidos, con
  fecha de pedido vs. fecha de entrega/retiro, estado y si está pagado.

## Alcance v1 (goals)

1. **Catálogo de productos**, con nombre, foto, precio publicado, y
   **opciones** configurables por producto (nombre genérico — no "sabores":
   el mismo mecanismo sirve para sabores de torta, colores de un tejido,
   etc.), con un máximo configurable de opciones seleccionables por producto
   (ej. "hasta 2").
2. **Armador de pedidos**, con dos puntos de entrada sobre el mismo
   catálogo:
   - **Público**: un link que el dueño comparte (redes, WhatsApp) para que
     el cliente arme su pedido sin necesidad de registrarse. Al cerrar el
     pedido, pide nombre y teléfono del cliente (para identificar clientes
     frecuentes) y muestra el total.
   - **Interno**: la misma pantalla de armado, usada por el dueño/quien
     administra para cargar a mano un pedido que llegó como mensaje de
     WhatsApp.
   - El total se actualiza a medida que se agregan productos.
   - **Envío**: una única regla general configurable por el dueño — costo
     fijo de envío, gratis si el pedido supera un monto configurable. (Sin
     reglas por producto o por cantidad en v1; se agrega si hace falta.)
   - Al terminar el pedido, un botón abre WhatsApp con el resumen del
     pedido ya redactado (sin API de WhatsApp, sin costo).
3. **Panel de pedidos** (vista del dueño/administrador):
   - Tarjetas de pedido, con vista lista y vista calendario.
   - Por pedido: fecha en que se hizo, fecha de entrega/retiro, si es
     retiro o envío, estado (pendiente / en preparación / listo /
     entregado), y si está pagado y con qué método (efectivo, transferencia,
     etc. — un dato simple, no una cuenta corriente).
   - Vista de clientes frecuentes, a partir del nombre/teléfono capturado al
     pedir.
4. **Modelo de datos multi-negocio desde el día uno**: todo producto, pedido
   y cliente queda asociado a un negocio (`negocio_id`). Esto no implica
   construir pantallas de alta de cuentas ni login de dueños en v1 — hoy se
   da de alta un único negocio a mano; sumar otro negocio en el futuro es
   crear su registro, no rediseñar el esquema.

## Fuera de alcance v1 (non-goals) y hoja de ruta futura

Explícitamente fuera de v1, en el orden en que se abordarían después:

- **Etapa 2**: agente/bot de WhatsApp Business (API real, con costo y
  automatización de respuestas) — hoy se reemplaza por el botón de resumen
  manual. **Cuentas de mayoristas**: login de clientes mayoristas, precio
  mayorista diferenciado, y cuenta corriente (saldo) por mayorista. Se
  agrupan porque ambas son piezas grandes que requieren un sistema de login
  de clientes que hoy no existe.
- **Etapa 3**: escaneo de comprobantes de transferencia para generar pagos
  automáticamente.
- **Etapa 4**: optimización de rutas de reparto de envíos (requiere
  direcciones geolocalizadas y cálculo de rutas — típicamente con un mapa
  de por medio).
- **Nunca en v1, revisar más adelante si hace falta**: manejo de stock/
  inventario.

## Anti-objetivos

- No convertir v1 en un sistema de gestión contable (cuentas corrientes,
  mayoristas) — eso es justamente lo que se pospuso a la etapa 2.
- No requerir que el cliente final se registre o inicie sesión para hacer
  un pedido simple.
- No atar el diseño a un solo rubro (comida): la terminología y el modelo
  de catálogo deben leer genérico.

## Restricciones

- Presupuesto: $0 de costos fijos mientras el volumen sea bajo (negocio
  chico, pedidos son registros de texto, no van a llenar ningún plan
  gratuito por volumen).
- Código en el repositorio privado de GitHub `irixita/namnam` ya existente.
- Un solo negocio activo en producción durante v1.

## Enfoque técnico (decisión del diseñador, no del dueño del negocio)

**Elegido:**
- **GitHub** (`irixita/namnam`, privado) como control de versiones del
  código.
- **Netlify** para hosting, funciones de backend (Netlify Functions) y
  almacenamiento de fotos (Netlify Blobs), con despliegue automático al
  subir cambios al repositorio.
- **Neon** (Postgres estándar) como base de datos, desacoplada de Netlify.
  Se eligió sobre Supabase porque el plan gratis de Supabase pausa el
  proyecto tras una semana sin uso; Neon "duerme" el cómputo pero no
  bloquea ni borra datos, y al ser Postgres estándar no ata el proyecto a
  un proveedor específico.
- Login del dueño del negocio: simple (una sola cuenta de administrador),
  sin pantallas de alta/registro — no hace falta todavía con un solo
  negocio.

**Descartado:**
- No-code (Airtable/Glide/Softr): rápido para probar, pero no da el control
  de diseño "profesional y simple" pedido, y se queda corto para la futura
  integración con WhatsApp Business API.
- Supabase: ver arriba.

## Lo que queda a cargo de quien construya

- Los montos exactos de la regla de envío (costo fijo y umbral para envío
  gratis) son datos de configuración del dueño, no una decisión de diseño:
  deben ser editables desde el panel, sin valores por defecto fijados en
  código.
- El detalle visual exacto (tipografía, paleta, layout de las tarjetas) no
  fue discutido con el dueño del negocio; seguir una estética simple y
  profesional como se pidió, y mostrarle variantes tempranas para validar
  antes de avanzar en todas las pantallas.
- El máximo de opciones seleccionables por producto es configurable por
  producto (no un número fijo global).
- Los nombres exactos de los estados de pedido pueden ajustarse en el
  copy final, pero las cuatro etapas (pendiente / en preparación / listo /
  entregado) son las que se pidieron.
