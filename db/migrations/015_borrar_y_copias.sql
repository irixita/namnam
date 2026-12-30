-- Un producto borrado no se ve en ningún lado, pero su fila queda: los pedidos
-- viejos lo siguen nombrando y se puede recuperar.
ALTER TABLE productos ADD COLUMN borrado_en TIMESTAMPTZ;

-- Cómo estaban los productos en un momento, para poder volver.
-- detalle: {"categorias": [...], "productos": [...], "opciones": [...], "fotos": [{"id", "producto_id", "orden"}]}
-- Las fotos que nombra una copia no se borran aunque el producto las suelte.
CREATE TABLE copias_productos (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  detalle JSONB NOT NULL,
  fotos UUID[] NOT NULL,
  automatica BOOLEAN NOT NULL DEFAULT false,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX copias_productos_negocio_idx ON copias_productos (negocio_id);
