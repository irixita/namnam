ALTER TABLE negocios ADD COLUMN tiempo_retiro TEXT NOT NULL DEFAULT 'franja' CHECK (tiempo_retiro IN ('franja', 'dia'));
ALTER TABLE negocios ADD COLUMN tiempo_envio TEXT NOT NULL DEFAULT 'franja' CHECK (tiempo_envio IN ('franja', 'dia'));
ALTER TABLE negocios ADD COLUMN anticipacion_minutos INTEGER NOT NULL DEFAULT 0 CHECK (anticipacion_minutos >= 0);

CREATE TABLE intentos (
  id SERIAL PRIMARY KEY,
  clave TEXT NOT NULL,
  ip TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX intentos_clave_ip_idx ON intentos (clave, ip, creado_en);

CREATE TABLE suscripciones_push (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX pedidos_negocio_fecha_idx ON pedidos (negocio_id, fecha_entrega);
