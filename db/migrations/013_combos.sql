-- Las partes de un combo: [{"nombre": "Tartas", "unidades": 3}, ...]. Sin valor,
-- es un producto común. Cada opción dice de qué parte es.
ALTER TABLE productos ADD COLUMN partes JSONB;
ALTER TABLE opciones ADD COLUMN parte TEXT;
