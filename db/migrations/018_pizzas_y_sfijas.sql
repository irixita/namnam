-- "Pizzas y sfijas" pasa a ser dos categorías, en el mismo lugar.
INSERT INTO categorias (negocio_id, nombre, orden)
SELECT junta.negocio_id, separada.nombre, junta.orden
FROM categorias junta CROSS JOIN (VALUES (1, 'Pizzas'), (2, 'Sfijas')) AS separada (lugar, nombre)
WHERE junta.nombre = 'Pizzas y sfijas'
  AND NOT EXISTS (SELECT 1 FROM categorias c WHERE c.negocio_id = junta.negocio_id AND c.nombre = separada.nombre)
ORDER BY junta.id, separada.lugar;

-- "Pizzas" ya podía existir, en otro lugar.
UPDATE categorias c SET orden = junta.orden
FROM categorias junta
WHERE junta.nombre = 'Pizzas y sfijas' AND c.negocio_id = junta.negocio_id AND c.nombre IN ('Pizzas', 'Sfijas');

UPDATE productos p SET categoria_id = c.id
FROM categorias junta JOIN categorias c ON c.negocio_id = junta.negocio_id
WHERE junta.nombre = 'Pizzas y sfijas' AND p.categoria_id = junta.id
  AND c.nombre = CASE WHEN p.nombre ILIKE '%sfija%' THEN 'Sfijas' ELSE 'Pizzas' END;

DELETE FROM categorias WHERE nombre = 'Pizzas y sfijas';
