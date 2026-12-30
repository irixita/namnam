import test from 'node:test';
import assert from 'node:assert/strict';
import { getPool } from './client.js';
import { cargarCatalogo } from './cargar-catalogo.js';
import { handler as catalogo } from '../netlify/functions/catalogo.js';
import { crearNegocio } from '../tests/ayuda.js';

test('carga los productos de los flyers una sola vez, primeros, sin tocar los que había', async () => {
  const pool = getPool();
  try {
    const { negocioId, productoId } = await crearNegocio(pool);
    assert.equal(await cargarCatalogo(pool, negocioId), 21);
    const ver = async () => JSON.parse((await catalogo({ queryStringParameters: { negocio_id: String(negocioId) } })).body).categorias;
    const [promos, miga, cantidad, burritos, platos, general] = await ver();
    assert.deepEqual([promos.nombre, miga.nombre, cantidad.nombre, burritos.nombre, platos.nombre, general.nombre], ['Promos', 'Sándwiches de miga', 'Miga por cantidad', 'Burritos', 'Platos', 'General']);
    assert.deepEqual([miga, cantidad, burritos, general].map((c) => c.productos.length), [5, 12, 2, 1]);
    assert.deepEqual(promos.productos.map((p) => [p.nombre, p.precio, p.fotos.length]), [['2 pizzas especiales + 2 docenas de sfijas', 32000, 2]]);
    assert.deepEqual(platos.productos.map((p) => [p.nombre, p.precio, p.fotos.length]), [['Humita con queso y chimi', 9000, 1]]);
    const ternera = cantidad.productos.find((p) => p.nombre === 'Ternera x 48');
    assert.deepEqual([ternera.precio, ternera.unidades, ternera.opciones.length, ternera.fotos.length], [82000, 48, 3, 1]);
    assert.deepEqual(burritos.productos.map((p) => [p.precio, p.unidades, p.fotos.length]), [[22000, 4, 3], [20000, null, 1]]);

    // Lo que después se cambia o se oculta no vuelve en la próxima publicación.
    await pool.query('UPDATE productos SET precio = 1, oculto = true WHERE id = $1', [ternera.id]);
    assert.equal(await cargarCatalogo(pool, negocioId), 0);
    const despues = await ver();
    assert.equal(despues[2].productos.length, 11);
    assert.equal(despues[5].productos[0].id, productoId);
  } finally {
    await pool.end();
  }
});
