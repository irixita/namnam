-- Cada producto puede tener varias fotos, en orden. productos.foto_url queda
-- sin uso: las funciones anteriores la leen hasta que termina la publicación.
ALTER TABLE fotos ADD COLUMN producto_id INTEGER REFERENCES productos(id);
ALTER TABLE fotos ADD COLUMN orden INTEGER NOT NULL DEFAULT 0;
UPDATE fotos f SET producto_id = p.id FROM productos p WHERE p.foto_url = '/api/foto?id=' || f.id;
CREATE INDEX fotos_producto_idx ON fotos (producto_id);
