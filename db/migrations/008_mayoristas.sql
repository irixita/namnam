-- La cuenta va aparte del cliente, y la forma de entrar aparte de la cuenta:
-- así se puede sumar otra (Google) sin tocar precios, pedidos ni deuda.
ALTER TABLE negocios ADD COLUMN minimo_mayorista NUMERIC CHECK (minimo_mayorista > 0);
ALTER TABLE pedidos ADD COLUMN mayorista BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE mayoristas (
  cliente_id INTEGER PRIMARY KEY REFERENCES clientes(id),
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  telefono_canonico TEXT NOT NULL,
  descuento_pct NUMERIC NOT NULL CHECK (descuento_pct > 0 AND descuento_pct < 100),
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (negocio_id, telefono_canonico)
);
CREATE TABLE mayorista_claves (
  cliente_id INTEGER PRIMARY KEY REFERENCES mayoristas(cliente_id),
  password_hash TEXT,
  invitacion_hash TEXT UNIQUE,
  invitacion_vence TIMESTAMPTZ
);
CREATE TABLE mayorista_sesiones (
  token_hash TEXT PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES mayoristas(cliente_id),
  vence_en TIMESTAMPTZ NOT NULL
);
CREATE INDEX mayorista_sesiones_cliente_idx ON mayorista_sesiones (cliente_id);
