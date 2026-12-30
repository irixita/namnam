-- Un pedido cargado a mano puede ser de alguien que no dejó su teléfono.
ALTER TABLE clientes ALTER COLUMN telefono DROP NOT NULL;
