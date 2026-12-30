CREATE TABLE negocios (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL,
  logo_url TEXT,
  horario_atencion TEXT,
  horario_envio TEXT,
  horario_corte TEXT,
  descuento_pago_pct NUMERIC,
  envio_costo NUMERIC,
  envio_gratis_desde NUMERIC,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE categorias (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  nombre TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE productos (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  nombre TEXT NOT NULL,
  foto_url TEXT,
  precio NUMERIC NOT NULL,
  descuento_pct NUMERIC,
  max_opciones INTEGER NOT NULL DEFAULT 0,
  cantidad_fija NUMERIC,
  unidad TEXT,
  disponible BOOLEAN NOT NULL DEFAULT true,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE opciones (
  id SERIAL PRIMARY KEY,
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  nombre TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE dias_bloqueados (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  fecha DATE NOT NULL
);
