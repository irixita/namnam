-- Marcado a mano en el panel: no tiene tope de pedidos por teléfono.
ALTER TABLE clientes ADD COLUMN de_confianza BOOLEAN NOT NULL DEFAULT false;
