// Pruebas de la estimación por horario (web/src/lib/schedule.ts), con horas CDMX simuladas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sched-')), 'schedule.mjs');
buildSync({ entryPoints: [path.join(root, 'src/lib/schedule.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const { estimate } = await import(pathToFileURL(out));
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'public/data/catalog.json'), 'utf8'));
const line = (id) => catalog.lines.find((l) => l.id === id);
// Hora local CDMX (UTC−6, sin horario de verano)
const at = (isoLocal) => new Date(`${isoLocal}-06:00`);
// 2026-11-30 es lunes; 2026-12-01 martes; 2026-12-05 sábado; 2026-12-06 domingo

test('mediodía de lunes, Trolebús L1 en Bellas Artes: cada ~8 min', () => {
  const l = line('trolebus-1'); const d = l.directions[0];
  const e = estimate(l, 0, d.stops.find((s) => s.name === 'Bellas Artes'), at('2026-11-30T12:00:00'));
  assert.equal(e.kind, 'in-service');
  assert.equal(e.minH, 480); assert.equal(e.maxH, 480);
  assert.ok(e.travel > 0);
});

test('después de medianoche, una unidad que salió a las 23:30 todavía va en camino', () => {
  // L1 sale de Central del Norte hasta las 24:00 (lun–sáb). A las 00:20 del martes, en una parada
  // a ~51 min de la terminal, aún pueden pasar unidades que salieron antes de medianoche.
  const l = line('trolebus-1'); const d = l.directions[0];
  const s = d.stops.find((x) => x.t > 45 * 60);
  const e = estimate(l, 0, s, at('2026-12-01T00:20:00'));
  assert.equal(e.kind, 'in-service', `esperado en servicio, obtuve ${e.kind}`);
  assert.deepEqual(e.window, [5 * 3600, 24 * 3600], 'franja en hora original, no negativa');
  assert.equal(e.day, 'lunes', 'la franja pertenece al servicio del lunes');
});

test('a las 03:00 está fuera de servicio y la primera llegada incluye el recorrido', () => {
  const l = line('trolebus-1'); const d = l.directions[0];
  const s = d.stops.find((x) => x.name === 'Bellas Artes');
  const e = estimate(l, 0, s, at('2026-12-01T03:00:00'));
  assert.equal(e.kind, 'out-of-service');
  assert.equal(e.nextStart, 5 * 3600 + s.t);
});

test('domingo usa el horario de domingo (L1 abre a las 06:00, no a las 05:00)', () => {
  const l = line('trolebus-1');
  const e = estimate(l, 0, l.directions[0].stops[0], at('2026-12-06T05:30:00'));
  assert.equal(e.kind, 'out-of-service');
  assert.equal(e.nextStart, 6 * 3600);
});

test('Metrobús con servicio que termina después de las 24:00 (24:02)', () => {
  const l = line('metrobus-4');
  const e = estimate(l, 0, l.directions[0].stops[0], at('2026-12-01T00:01:00'));
  assert.equal(e.kind, 'in-service');
});

test('varios servicios a la vez → rango de intervalos (Metrobús L2)', () => {
  const l = line('metrobus-2');
  const e = estimate(l, 0, l.directions[0].stops[3], at('2026-11-30T08:00:00'));
  assert.equal(e.kind, 'in-service');
  assert.ok(e.minH <= e.maxH);
});

test('sin horario publicado (Trolebús L11) → no-data, nunca una cifra inventada', () => {
  const l = line('trolebus-11');
  assert.equal(estimate(l, 0, l.directions[0].stops[4], at('2026-11-30T12:00:00')).kind, 'no-data');
});

test('parada agregada sin tiempo (L10 Santa Marta) no rompe la estimación', () => {
  const l = line('trolebus-10');
  const d = l.directions.find((x) => x.to === 'Santa Marta');
  const e = estimate(l, d.dir, d.stops.at(-1), at('2026-11-30T12:00:00'));
  assert.ok(['in-service', 'out-of-service'].includes(e.kind));
  assert.equal(e.travel, null);
});

test('las 32 líneas, todo sentido, cada hora de la semana: nunca lanza error y los intervalos son > 0', () => {
  for (const l of catalog.lines) for (const d of l.directions.length ? l.directions : [{ dir: 0, stops: [] }]) {
    for (let day = 0; day < 7; day++) for (let h = 0; h < 24; h++) {
      const when = new Date(at('2026-11-30T00:00:00').getTime() + (day * 24 + h) * 3600e3);
      const e = estimate(l, d.dir, d.stops[Math.floor(d.stops.length / 2)] ?? null, when);
      if (e.kind === 'in-service') assert.ok(e.minH > 0 && e.maxH >= e.minH);
    }
  }
});
