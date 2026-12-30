ALTER TABLE productos ADD COLUMN reparto_opciones TEXT NOT NULL DEFAULT 'conjunto'
  CHECK (reparto_opciones IN ('conjunto', 'independiente'));

ALTER TABLE dias_bloqueados ADD CONSTRAINT dias_bloqueados_negocio_fecha_key UNIQUE (negocio_id, fecha);

CREATE TABLE horarios_atencion (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  dia_semana INTEGER NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
  hora_desde TIME NOT NULL,
  hora_hasta TIME NOT NULL
);

CREATE TABLE clientes (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  nombre TEXT NOT NULL,
  telefono TEXT NOT NULL,
  UNIQUE (negocio_id, telefono)
);

CREATE TABLE direcciones_cliente (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  etiqueta TEXT NOT NULL,
  direccion TEXT NOT NULL
);

CREATE TABLE pedidos (
  id SERIAL PRIMARY KEY,
  negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  canal_origen TEXT NOT NULL CHECK (canal_origen IN ('publico', 'administrador')),
  estado TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'en_preparacion', 'listo', 'entregado', 'cancelado')),
  tipo_entrega TEXT NOT NULL CHECK (tipo_entrega IN ('retiro', 'envio')),
  direccion_id INTEGER REFERENCES direcciones_cliente(id),
  fecha_entrega DATE NOT NULL,
  pagado BOOLEAN NOT NULL DEFAULT false,
  metodo_pago TEXT,
  subtotal NUMERIC NOT NULL,
  costo_envio NUMERIC NOT NULL DEFAULT 0,
  descuento_pago_pct NUMERIC NOT NULL DEFAULT 0,
  total NUMERIC NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pedido_items (
  id SERIAL PRIMARY KEY,
  pedido_id INTEGER NOT NULL REFERENCES pedidos(id),
  producto_id INTEGER NOT NULL REFERENCES productos(id),
  cantidad INTEGER NOT NULL,
  precio_unitario NUMERIC NOT NULL
);

CREATE TABLE pedido_item_opciones (
  id SERIAL PRIMARY KEY,
  pedido_item_id INTEGER NOT NULL REFERENCES pedido_items(id),
  unidad_indice INTEGER,
  opcion_id INTEGER NOT NULL REFERENCES opciones(id),
  cantidad INTEGER NOT NULL DEFAULT 1 CHECK (cantidad > 0)
);
