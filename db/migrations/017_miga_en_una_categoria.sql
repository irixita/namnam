-- Los sándwiches de miga estaban en dos categorías según la cantidad. Quedan en
-- una, cada tipo con sus tamaños seguidos: Clásicos x 8, x 24, x 48…
WITH pares AS (
  SELECT miga.id AS queda, cantidad.id AS sobra
  FROM categorias miga JOIN categorias cantidad ON cantidad.negocio_id = miga.negocio_id
  WHERE miga.nombre = 'Sándwiches de miga' AND cantidad.nombre = 'Miga por cantidad'
), partidos AS (
  SELECT p.id, pares.queda, p.orden, p.categoria_id = pares.sobra AS de_la_otra,
    regexp_replace(p.nombre, '\s+x\s+\d+$', '') AS tipo,
    COALESCE(substring(p.nombre FROM '\s+x\s+(\d+)$')::int, 0) AS tamano
  FROM pares JOIN productos p ON p.categoria_id IN (pares.queda, pares.sobra)
), tipos AS (
  SELECT queda, tipo, row_number() OVER (PARTITION BY queda ORDER BY min(ARRAY[de_la_otra::int, orden, id])) AS lugar
  FROM partidos GROUP BY queda, tipo
), ordenados AS (
  SELECT id, queda, row_number() OVER (PARTITION BY queda ORDER BY lugar, tamano, id) AS lugar
  FROM partidos JOIN tipos USING (queda, tipo)
)
UPDATE productos p SET categoria_id = o.queda, orden = o.lugar FROM ordenados o WHERE o.id = p.id;

DELETE FROM categorias c
WHERE c.nombre = 'Miga por cantidad'
  AND NOT EXISTS (SELECT 1 FROM productos p WHERE p.categoria_id = c.id);
