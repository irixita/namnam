-- Un producto que ya no se vende se oculta, y una opción quitada se desactiva:
-- los pedidos viejos los siguen nombrando.
ALTER TABLE productos ADD COLUMN oculto BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE opciones ADD COLUMN activa BOOLEAN NOT NULL DEFAULT true;

-- Cada cambio de muchos precios juntos, para poder deshacerlo.
-- detalle: [{"id": producto, "antes": 1000, "despues": 1100}]
CREATE TABLE cambios_precio (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  detalle JSONB NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  deshecho_en TIMESTAMPTZ
);
