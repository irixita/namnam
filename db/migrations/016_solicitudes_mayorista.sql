-- Quien pide ser mayorista desde el link. No da ningún acceso: el negocio la
-- autoriza (y ahí nace la cuenta) o la rechaza.
CREATE TABLE solicitudes_mayorista (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  nombre TEXT NOT NULL,
  telefono_canonico TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (negocio_id, telefono_canonico)
);
