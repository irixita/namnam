-- Las fotos de los productos, ya achicadas. Cambiar la foto crea otra fila:
-- la dirección de cada una se puede guardar en caché para siempre.
CREATE TABLE fotos (
  id UUID PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  datos BYTEA NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
