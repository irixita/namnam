import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTotal, estadoReparto, validarFecha } from './pedido-reglas.js';

const everyDayAllHours = Array.from({ length: 7 }, (_, dia_semana) => ({
  dia_semana,
  hora_desde: '00:00',
  hora_hasta: '23:59',
}));

test('calcularTotal: free shipping applies exactly at the threshold, not only above it', () => {
  const r = calcularTotal({ items: [{ precioUnitario: 10000, cantidad: 1 }], costoEnvio: 500, envioGratisDesde: 10000, descuentoPagoPct: 0, tipoEntrega: 'envio' });
  assert.equal(r.costoEnvio, 0);
  assert.equal(r.total, 10000);
});

test('calcularTotal: discount applies to subtotal only, shipping added after', () => {
  const r = calcularTotal({ items: [{ precioUnitario: 10000, cantidad: 1 }], costoEnvio: 500, envioGratisDesde: null, descuentoPagoPct: 10, tipoEntrega: 'envio' });
  assert.equal(r.descuentoPago, 1000);
  assert.equal(r.total, 10000 - 1000 + 500);
});

test('calcularTotal: retiro never charges shipping even with a configured cost', () => {
  const r = calcularTotal({ items: [{ precioUnitario: 5000, cantidad: 1 }], costoEnvio: 500, envioGratisDesde: null, descuentoPagoPct: 0, tipoEntrega: 'retiro' });
  assert.equal(r.costoEnvio, 0);
});

test('estadoReparto (conjunto): incomplete until assigned equals cantidad, exactly matching the 4-tortas example', () => {
  let s = estadoReparto({ cantidad: 4, maxOpciones: 2, repartoOpciones: 'conjunto', seleccion: { chocolate: 3 } });
  assert.equal(s.completo, false);
  assert.equal(s.faltan, 1);
  s = estadoReparto({ cantidad: 4, maxOpciones: 2, repartoOpciones: 'conjunto', seleccion: { chocolate: 3, vainilla: 1 } });
  assert.equal(s.completo, true);
});

test('estadoReparto (conjunto): rejects more distinct flavors than maxOpciones even if the count matches', () => {
  const s = estadoReparto({ cantidad: 2, maxOpciones: 1, repartoOpciones: 'conjunto', seleccion: { chocolate: 1, vainilla: 1 } });
  assert.equal(s.completo, false);
});

test('estadoReparto (independiente): complete only when every unit has a selection', () => {
  let s = estadoReparto({ cantidad: 3, maxOpciones: 2, repartoOpciones: 'independiente', seleccion: ['chocolate', null, 'vainilla'] });
  assert.equal(s.completo, false);
  s = estadoReparto({ cantidad: 3, maxOpciones: 2, repartoOpciones: 'independiente', seleccion: ['chocolate', 'chocolate', 'vainilla'] });
  assert.equal(s.completo, true);
});

test('validarFecha: a blocked date is rejected with a reason', () => {
  const r = validarFecha({ fecha: '2026-12-31', horariosAtencion: everyDayAllHours, diasBloqueados: ['2026-12-31'], horarioCorte: null, ahora: new Date('2026-12-30T10:00:00') });
  assert.equal(r.valida, false);
  assert.ok(r.motivo);
});

test('validarFecha: a day with no horariosAtencion row is rejected', () => {
  const sinDomingo = everyDayAllHours.filter((h) => h.dia_semana !== 0);
  const r = validarFecha({ fecha: '2026-12-27', horariosAtencion: sinDomingo, diasBloqueados: [], horarioCorte: null, ahora: new Date('2026-12-20T10:00:00') });
  assert.equal(r.valida, false);
  assert.ok(r.motivo);
});

test('validarFecha: same-day order after the configured cutoff is rejected', () => {
  const r = validarFecha({ fecha: '2026-12-30', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-30T21:00:00') });
  assert.equal(r.valida, false);
});

test('validarFecha: same-day order before the configured cutoff is accepted', () => {
  const r = validarFecha({ fecha: '2026-12-30', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-30T10:00:00') });
  assert.equal(r.valida, true);
});

test('validarFecha: a future date is unaffected by today\'s cutoff', () => {
  const r = validarFecha({ fecha: '2026-12-31', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-30T21:00:00') });
  assert.equal(r.valida, true);
});
