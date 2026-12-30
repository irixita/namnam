import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularTotal, estadoReparto, formatFecha, hoyEnNegocio, opcionesEntrega, validarFecha, esFechaCalendarioValida, normalizarTelefono } from './pedido-reglas.js';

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

// El negocio opera en America/Argentina/Buenos_Aires (UTC-3, sin horario de verano).
// Los "ahora" de abajo son instantes UTC explícitos para que el test no dependa
// de la zona horaria de quien lo corre; el comentario da la hora local equivalente.

test('validarFecha: a blocked date is rejected with a reason', () => {
  const r = validarFecha({ fecha: '2026-12-31', horariosAtencion: everyDayAllHours, diasBloqueados: ['2026-12-31'], horarioCorte: null, ahora: new Date('2026-12-30T13:00:00Z') }); // 10:00 AR
  assert.equal(r.valida, false);
  assert.ok(r.motivo);
});

test('validarFecha: a day with no horariosAtencion row is rejected', () => {
  const sinDomingo = everyDayAllHours.filter((h) => h.dia_semana !== 0);
  const r = validarFecha({ fecha: '2026-12-27', horariosAtencion: sinDomingo, diasBloqueados: [], horarioCorte: null, ahora: new Date('2026-12-20T13:00:00Z') }); // 10:00 AR
  assert.equal(r.valida, false);
  assert.ok(r.motivo);
});

test('validarFecha: same-day order after the configured cutoff is rejected', () => {
  // 2026-12-30 21:00 AR = 2026-12-31 00:00 UTC — "hoy" sigue siendo el 30 en la zona del negocio
  const r = validarFecha({ fecha: '2026-12-30', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-31T00:00:00Z') });
  assert.equal(r.valida, false);
});

test('validarFecha: same-day order before the configured cutoff is accepted', () => {
  const r = validarFecha({ fecha: '2026-12-30', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-30T13:00:00Z') }); // 10:00 AR
  assert.equal(r.valida, true);
});

test('validarFecha: a future date is unaffected by today\'s cutoff', () => {
  const r = validarFecha({ fecha: '2026-12-31', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-31T00:00:00Z') }); // 21:00 AR del 30
  assert.equal(r.valida, true);
});

test('validarFecha: the cutoff is evaluated in the business\'s own timezone, not the server\'s', () => {
  // 18:00 en Buenos Aires = 21:00 UTC. Un servidor en UTC que comparara la hora
  // sin convertir vería "21:00 >= 20:00" y rechazaría un pedido que en AR es de las 6 de la tarde.
  const r = validarFecha({ fecha: '2026-12-30', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: '20:00', ahora: new Date('2026-12-30T21:00:00Z') });
  assert.equal(r.valida, true);
});

test('esFechaCalendarioValida: rejects a calendar date that does not exist, even though Date would silently roll it over', () => {
  assert.equal(esFechaCalendarioValida('2026-02-30'), false);
  assert.equal(esFechaCalendarioValida('2026-04-31'), false);
  assert.equal(esFechaCalendarioValida('2026-02-28'), true);
  assert.equal(esFechaCalendarioValida('2028-02-29'), true); // bisiesto
});

test('normalizarTelefono: strips everything but digits so the same phone matches regardless of formatting', () => {
  assert.equal(normalizarTelefono('(11) 2233-4455'), '1122334455');
  assert.equal(normalizarTelefono('11 2233 4455'), '1122334455');
});

test('validarFecha: a date in the past is rejected', () => {
  const r = validarFecha({ fecha: '2020-01-15', horariosAtencion: everyDayAllHours, diasBloqueados: [], horarioCorte: null, ahora: new Date('2026-12-30T13:00:00Z') });
  assert.equal(r.valida, false);
  assert.ok(r.motivo);
});

const franjasDe = (args) => opcionesEntrega({ modo: 'franja', anticipacionMinutos: 0, ...args }).franjas;

const deNueveAVeinte = everyDayAllHours.map((h) => ({ ...h, hora_desde: '09:00:00', hora_hasta: '20:00:00' }));

test('opcionesEntrega: splits the opening hours into slots, and the last one ends at closing time', () => {
  const franjas = franjasDe({ fecha: '2027-01-15', horariosAtencion: deNueveAVeinte, franjaMinutos: 120, ahora: new Date('2026-12-30T13:00:00Z') });
  assert.deepEqual(franjas, [
    { desde: '09:00', hasta: '11:00' },
    { desde: '11:00', hasta: '13:00' },
    { desde: '13:00', hasta: '15:00' },
    { desde: '15:00', hasta: '17:00' },
    { desde: '17:00', hasta: '19:00' },
    { desde: '19:00', hasta: '20:00' },
  ]);
});

test('opcionesEntrega: today only offers slots that have not started yet, in the business timezone', () => {
  // 18:00 UTC = 15:00 en Argentina
  const ahora = new Date('2026-12-30T18:00:00Z');
  const franjas = franjasDe({ fecha: '2026-12-30', horariosAtencion: deNueveAVeinte, franjaMinutos: 120, ahora });
  assert.deepEqual(franjas.map((f) => f.desde), ['17:00', '19:00']);
  const tarde = franjasDe({ fecha: '2026-12-30', horariosAtencion: deNueveAVeinte, franjaMinutos: 120, ahora: new Date('2026-12-30T23:30:00Z') });
  assert.deepEqual(tarde, []);
});

test('opcionesEntrega: a day with a midday break offers nothing during the break', () => {
  // 2027-01-15 es viernes (5); las filas llegan desordenadas a propósito
  const partido = [
    { dia_semana: 5, hora_desde: '17:00', hora_hasta: '19:00' },
    { dia_semana: 5, hora_desde: '09:00', hora_hasta: '13:00' },
    { dia_semana: 6, hora_desde: '08:00', hora_hasta: '09:00' },
  ];
  const franjas = franjasDe({ fecha: '2027-01-15', horariosAtencion: partido, franjaMinutos: 120, ahora: new Date('2026-12-30T13:00:00Z') });
  assert.deepEqual(franjas.map((f) => f.desde), ['09:00', '11:00', '17:00']);
});

test('formatFecha shows the date the way customers write it', () => {
  assert.equal(formatFecha('2027-01-15'), '15/01/2027');
});

// 10:55 en Argentina
const diezCincuentaYCinco = new Date('2026-12-30T13:55:00Z');
const entrega = (args) =>
  opcionesEntrega({ modo: 'franja', horariosAtencion: deNueveAVeinte, franjaMinutos: 120, ahora: diezCincuentaYCinco, ...args });

test('opcionesEntrega: con 3 horas de anticipación, a las 10:55 la primera franja de hoy es la de las 15', () => {
  const r = entrega({ fecha: '2026-12-30', anticipacionMinutos: 180 });
  assert.equal(r.disponible, true);
  assert.deepEqual(r.franjas.map((f) => f.desde), ['15:00', '17:00', '19:00']);
});

test('opcionesEntrega: la anticipación de 24 horas también recorta las franjas de mañana', () => {
  const r = entrega({ fecha: '2026-12-31', anticipacionMinutos: 24 * 60 });
  assert.deepEqual(r.franjas.map((f) => f.desde), ['11:00', '13:00', '15:00', '17:00', '19:00']);
  assert.equal(entrega({ fecha: '2026-12-30', anticipacionMinutos: 24 * 60 }).disponible, false);
});

test('opcionesEntrega: solo el día está disponible hasta que el cierre queda dentro de la anticipación', () => {
  const dia = (anticipacionMinutos) => entrega({ modo: 'dia', fecha: '2026-12-30', anticipacionMinutos });
  assert.deepEqual(dia(180), { disponible: true, franjas: [] });
  assert.deepEqual(dia(600), { disponible: false, franjas: [] });
});

test('hoyEnNegocio: a las 22 de Argentina todavía es el mismo día aunque en UTC ya sea el siguiente', () => {
  assert.equal(hoyEnNegocio(new Date('2026-12-31T01:00:00Z')), '2026-12-30');
});
