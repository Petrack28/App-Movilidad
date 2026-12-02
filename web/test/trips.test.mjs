// Lógica de recorridos (web/src/lib/trips.ts) con relojes simulados. Datos de prueba, no reales.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trips-')), 'trips.mjs');
buildSync({ entryPoints: [path.join(root, 'src/lib/trips.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent', define: { 'import.meta.env.MODE': '"test"' } });
const T = await import(pathToFileURL(out));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'public/data/catalog.json'), 'utf8'));
const L1 = catalog.lines.find((l) => l.id === 'trolebus-1');
const d0 = L1.directions[0];
const at = (s) => new Date(`${s}-06:00`); // hora CDMX
const stop = (name) => d0.stops.find((s) => s.name === name);

test('flujo completo: esperar → subir → pasar paradas → bajar', () => {
  T.__reset();
  const s = stop('Bellas Artes');
  const t = T.startTrip(L1, 0, s, { boarded: false }, at('2026-12-01T08:00:00'));
  assert.equal(t.status, 'waiting'); assert.equal(t.weekday, 1); assert.equal(t.hour, 8);
  assert.throws(() => T.startTrip(L1, 0, s, { boarded: true }), /en curso/);
  T.boardTrip(at('2026-12-01T08:07:00'));
  const i = d0.stops.indexOf(s);
  assert.equal(T.markStop(L1, d0.stops[i + 1], 'manual', at('2026-12-01T08:09:00')), true);
  assert.equal(T.markStop(L1, d0.stops[i + 1], 'manual'), false, 'la misma parada dos veces');
  assert.equal(T.markStop(L1, s, 'manual'), false, 'una parada anterior');
  assert.equal(T.markStop(catalog.lines.find((l) => l.id === 'metro-2'), d0.stops[i + 2], 'manual'), false, 'otra línea');
  assert.equal(T.markStop(L1, d0.stops[i + 3], 'gps', at('2026-12-01T08:14:00')), true, 'saltar una parada (GPS no la vio) está permitido');
  const done = T.finishTrip(at('2026-12-01T08:15:00'));
  assert.equal(done.status, 'done');
  assert.deepEqual(done.events.map((e) => e.seq), [i, i + 1, i + 3]);
  assert.equal(T.activeTrip(), null);
});

test('cancelar descarta el recorrido; terminar mientras se espera también lo descarta', () => {
  T.__reset();
  T.startTrip(L1, 0, stop('Bellas Artes'), { boarded: false });
  T.cancelTrip();
  assert.equal(T.getTrips().length, 0);
  T.startTrip(L1, 0, stop('Bellas Artes'), { boarded: false });
  assert.equal(T.finishTrip(), null);
  assert.equal(T.getTrips().length, 0);
});

// Recorrido terminado construido a mano (prueba): sube en `from`, baja `mins` después en `to`
function mk(id, day, hour, fromName, toName, mins, wait = 5) {
  const a = stop(fromName), b = stop(toName);
  const start = at(`${day}T${String(hour).padStart(2, '0')}:00:00`);
  const board = new Date(start.getTime() + wait * 60e3), end = new Date(board.getTime() + mins * 60e3);
  return { id, v: 1, lineId: 'trolebus-1', dir: 0, toward: d0.to, originStopId: a.id, originName: a.name, originSeq: d0.stops.indexOf(a),
    startedAt: start.toISOString(), boardedAt: board.toISOString(), endedAt: end.toISOString(), status: 'done',
    weekday: (new Date(`${day}T12:00:00-06:00`).getUTCDay() + 6) % 7, hour, updatedAt: end.toISOString(),
    events: [{ stopId: a.id, stopName: a.name, seq: d0.stops.indexOf(a), at: board.toISOString(), source: 'manual' },
             { stopId: b.id, stopName: b.name, seq: d0.stops.indexOf(b), at: end.toISOString(), source: 'gps' }] };
}

test('estadísticas: promedio por día de la semana, franja y tramo frente a lo programado', () => {
  const trips = [
    mk('a', '2026-11-30', 8, 'Bellas Artes', 'Salto del Agua', 10), // lunes mañana
    mk('b', '2026-11-30', 18, 'Bellas Artes', 'Salto del Agua', 20), // lunes tarde
    mk('c', '2026-12-04', 8, 'Bellas Artes', 'Salto del Agua', 30), // viernes mañana
    mk('d', '2026-12-04', 8, 'Bellas Artes', 'Doctores', 15),        // otro trayecto
  ];
  const stats = T.computeStats(trips, catalog);
  assert.equal(stats.length, 2);
  const r = stats.find((x) => x.destName === 'Salto del Agua');
  assert.equal(r.ride.n, 3);
  assert.equal(Math.round(r.ride.avg), 20);
  assert.equal(r.byWeekday[0].n, 2); assert.equal(Math.round(r.byWeekday[0].avg), 15); // lunes
  assert.equal(r.byWeekday[4].n, 1); assert.equal(Math.round(r.byWeekday[4].avg), 30); // viernes
  assert.equal(r.byWeekday[2].n, 0); assert.equal(r.byWeekday[2].avg, null);
  assert.equal(r.byBand.find((_, i) => T.BANDS[i].id === 'manana').n, 2);
  assert.equal(r.byBand.find((_, i) => T.BANDS[i].id === 'tarde').n, 1);
  assert.equal(Math.round(r.wait.avg), 5);
  const seg = r.segments[0];
  const prog = stop('Salto del Agua').t - stop('Bellas Artes').t;
  assert.equal(seg.programmed, prog);
  assert.equal(Math.round(seg.excess), Math.round(20 * 60 - prog));
});

test('CSV: encabezado, fila de espera y fila por tramo; texto con comas va entre comillas', () => {
  const trips = [mk('a', '2026-11-30', 8, 'Bellas Artes', 'Salto del Agua', 10)];
  trips[0].toward = 'Central del Sur, andén "B"';
  const csv = T.toCSV(trips, catalog).trim().split('\n');
  assert.match(csv[0], /^recorrido_id,linea_id,sentido_hacia,dia_semana/);
  assert.equal(csv.length, 3);
  assert.match(csv[1], /,espera,Bellas Artes,Bellas Artes,/);
  assert.match(csv[2], /,tramo,Bellas Artes,Salto del Agua,.*,600,\d+,gps$/);
  assert.match(csv[1], /"Central del Sur, andén ""B"""/);
});

test('copia remota: gana la versión más reciente y no se duplican', () => {
  const old = mk('x', '2026-11-30', 8, 'Bellas Artes', 'Salto del Agua', 10);
  T.__reset([old]);
  const newer = { ...old, updatedAt: new Date(Date.parse(old.updatedAt) + 1000).toISOString(), toward: 'actualizado' };
  T.mergeRemote([newer, { ...old, updatedAt: '2000-01-01T00:00:00.000Z' }, { bogus: true }]);
  assert.equal(T.getTrips().length, 1);
  assert.equal(T.getTrips()[0].toward, 'actualizado');
});
