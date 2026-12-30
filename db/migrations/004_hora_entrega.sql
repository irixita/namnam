ALTER TABLE negocios ADD COLUMN franja_minutos INTEGER NOT NULL DEFAULT 120 CHECK (franja_minutos > 0);

ALTER TABLE pedidos ADD COLUMN entrega_desde TIME;
ALTER TABLE pedidos ADD COLUMN entrega_hasta TIME;
