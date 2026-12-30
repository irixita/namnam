import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparPorDia, linkListo, resumenProduccion, siguienteEstado, telefonoWhatsapp } from '../public/admin/reglas.js';

let id = 0;
const pedido = (datos = {}) => ({
  id: ++id,
  fecha_entrega: '2027-01-14',
  entrega_desde: '11:00',
  entrega_hasta: '13:00',
  tipo_entrega: 'retiro',
  estado: 'pendiente',
  cliente: { id: 1, nombre: 'Mora', telefono: '1122334455', frecuente: false },
  items: [],
  ...datos,
});
const item = (producto_id, nombre, cantidad, opciones = {}) => ({
  producto_id,
  nombre,
  cantidad,
  opciones: Object.entries(opciones).map(([n, c]) => ({ nombre: n, cantidad: c })),
});

test('resumenProduccion: suma el mismo producto entre pedidos e ignora listos, entregados y cancelados', () => {
  const pedidos = [
    pedido({ items: [item(1, 'Torta', 2, { Chocolate: 1, Vainilla: 1 }), item(2, 'Alfajor', 1)] }),
    pedido({ estado: 'en_preparacion', items: [item(1, 'Torta', 1, { Chocolate: 1 })] }),
    ...['listo', 'entregado', 'cancelado'].map((estado) => pedido({ estado, items: [item(1, 'Torta', 5, { Chocolate: 5 })] })),
  ];
  assert.deepEqual(resumenProduccion(pedidos), [
    { nombre: 'Torta', cantidad: 3, opciones: [{ nombre: 'Chocolate', cantidad: 2 }, { nombre: 'Vainilla', cantidad: 1 }] },
    { nombre: 'Alfajor', cantidad: 1, opciones: [] },
  ]);
  assert.deepEqual(resumenProduccion([]), []);
});

test('resumenProduccion: dos productos distintos con el mismo nombre no se mezclan', () => {
  const r = resumenProduccion([pedido({ items: [item(1, 'Torta', 1), item(2, 'Torta', 1)] })]);
  assert.deepEqual(r.map((p) => p.cantidad), [1, 1]);
});

test('agruparPorDia: un pedido de ayer sin entregar aparece en Atrasados, uno entregado o cancelado no', () => {
  const atrasado = pedido({ fecha_entrega: '2027-01-12', estado: 'listo' });
  const grupos = agruparPorDia(
    [
      atrasado,
      pedido({ fecha_entrega: '2027-01-12', estado: 'entregado' }),
      pedido({ fecha_entrega: '2027-01-12', estado: 'cancelado' }),
    ],
    '2027-01-13'
  );
  assert.deepEqual(grupos, [{ clave: 'atrasados', titulo: 'Atrasados', pedidos: [atrasado] }]);
});

test('agruparPorDia: titula hoy, mañana y las demás fechas, también al cambiar de mes', () => {
  const titulos = (fechas, hoy) => agruparPorDia(fechas.map((f) => pedido({ fecha_entrega: f })), hoy).map((g) => g.titulo);
  assert.deepEqual(titulos(['2027-01-13', '2027-01-14', '2027-01-15'], '2027-01-13'), ['Hoy', 'Mañana', 'Viernes 15/01']);
  assert.deepEqual(titulos(['2027-01-31', '2027-02-01'], '2027-01-31'), ['Hoy', 'Mañana']);
});

test('agruparPorDia: dentro del día, los entregados y cancelados van al final sin alterar el resto del orden', () => {
  const [a, b, c, d] = ['entregado', 'pendiente', 'cancelado', 'listo'].map((estado) => pedido({ estado }));
  const [grupo] = agruparPorDia([a, b, c, d], '2027-01-14');
  assert.deepEqual(grupo.pedidos.map((p) => p.id), [b.id, d.id, a.id, c.id]);
});

test('siguienteEstado: avanza de a un paso y no ofrece nada después de entregado o cancelado', () => {
  assert.deepEqual(siguienteEstado('pendiente'), { estado: 'en_preparacion', accion: 'Empezar a preparar' });
  assert.deepEqual(siguienteEstado('en_preparacion'), { estado: 'listo', accion: 'Marcar listo' });
  assert.deepEqual(siguienteEstado('listo'), { estado: 'entregado', accion: 'Marcar entregado' });
  assert.equal(siguienteEstado('entregado'), null);
  assert.equal(siguienteEstado('cancelado'), null);
});

test('telefonoWhatsapp: todas las formas de escribir el mismo número dan el formato internacional', () => {
  for (const t of ['1122334455', '01122334455', '541122334455', '+54 9 11 2233-4455', '5491122334455']) {
    assert.equal(telefonoWhatsapp(t), '5491122334455', t);
  }
});

test('telefonoWhatsapp: quita el 15 de los celulares, según el largo del código de área', () => {
  assert.equal(telefonoWhatsapp('11 15 2233-4455'), '5491122334455');
  assert.equal(telefonoWhatsapp('011 15 2233-4455'), '5491122334455');
  assert.equal(telefonoWhatsapp('0223 15 555-1234'), '5492235551234');
  assert.equal(telefonoWhatsapp('02901 15 12-3456'), '5492901123456');
  assert.equal(telefonoWhatsapp('11 1523-4455'), '5491115234455');
});

test('agruparPorDia: una fecha lejana lleva el año', () => {
  const [grupo] = agruparPorDia([pedido({ fecha_entrega: '2028-01-14' })], '2027-01-13');
  assert.equal(grupo.titulo, 'Viernes 14/01/2028');
});

test('linkListo: el mensaje depende de si retira o se le envía, y viaja codificado', () => {
  const texto = (p) => new URL(linkListo(p, 'Nam & Nam')).searchParams.get('text');
  assert.ok(linkListo(pedido(), 'Nam & Nam').startsWith('https://wa.me/5491122334455?text='));
  assert.equal(texto(pedido()), 'Hola Mora! Tu pedido de Nam & Nam ya está listo para retirar.');
  assert.equal(texto(pedido({ tipo_entrega: 'envio' })), 'Hola Mora! Tu pedido de Nam & Nam ya está listo y sale para tu dirección.');
});

test('resumenProduccion: el mismo sabor de otra parte del combo va aparte', () => {
  const combo = (jyq) => ({
    producto_id: 1, nombre: 'Combo', cantidad: 1,
    opciones: [{ parte: 'Sorrentinos', nombre: 'Jamón y queso', cantidad: jyq }, { parte: 'Tartas', nombre: 'Jamón y queso', cantidad: 3 }],
  });
  assert.deepEqual(resumenProduccion([pedido({ items: [combo(2)] }), pedido({ items: [combo(1)] })])[0].opciones, [
    { parte: 'Sorrentinos', nombre: 'Jamón y queso', cantidad: 3 },
    { parte: 'Tartas', nombre: 'Jamón y queso', cantidad: 6 },
  ]);
});
