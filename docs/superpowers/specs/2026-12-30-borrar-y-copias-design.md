# Borrar productos y copias

**Para qué:** el negocio todavía está cargando y probando. Tiene que poder sacar lo que no va, y guardar cómo quedaron los productos cuando estén todos.

- **Borrar** marca `productos.borrado_en`; la fila nunca se elimina, porque los pedidos viejos la nombran. No se ve en la tienda, el panel, las listas ni los cambios de precio. Se puede deshacer desde el aviso.
- **Una copia** (`copias_productos`) guarda categorías, productos, opciones y qué fotos tenía cada uno. Las fotos que nombra una copia no se borran.
- **Volver a una copia** deja todo igual a ese momento, también el stock; lo agregado después queda borrado. Antes guarda una copia automática, así que volver también se puede deshacer.
- La copia vive en la misma base: cubre errores al editar, no la pérdida de la base.
- Descartado: un archivo para descargar y volver a subir. Es incómodo desde el celular; se puede sumar después.
- Pendiente: borrar los pedidos de prueba desde una fecha. No debe eliminar filas de `productos`, `opciones` ni `fotos`, porque las copias las necesitan.
