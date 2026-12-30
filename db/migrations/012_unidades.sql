-- Cuántas unidades trae una promo o bandeja, para repartir entre los sabores.
-- Sin valor, se pide de a una como siempre.
ALTER TABLE productos ADD COLUMN unidades INTEGER CHECK (unidades > 1);
