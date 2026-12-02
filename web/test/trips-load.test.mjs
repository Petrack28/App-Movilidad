// Regresión: los recorridos guardados deben cargarse al ARRANCAR el módulo (como en el teléfono),
// no solo con __reset(). Un error de orden de declaración los perdía en silencio al recargar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trips-load-')), 'trips.mjs');
buildSync({ entryPoints: [path.join(root, 'src/lib/trips.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent', define: { 'import.meta.env.MODE': '"test"' } });

test('al iniciar, se cargan los recorridos guardados y se descartan los dañados', async () => {
  const old = new Date(Date.now() - 6 * 3600e3).toISOString();
  const good = { id: 'ok-1', v: 1, lineId: 'trolebus-1', dir: 0, toward: 'Central del Sur', originStopId: 's', originName: 'S', originSeq: 10,
    startedAt: old, boardedAt: old, endedAt: null, events: [{ stopId: 's', stopName: 'S', seq: 10, at: old, source: 'manual' }], status: 'riding', weekday: 1, hour: 8, updatedAt: old };
  const store = { 'monitoreo-cdmx:trips:v1': JSON.stringify([good, { id: 'roto', status: 'riding' }, null]) };
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  const T = await import(pathToFileURL(out) + '?arranque');
  assert.deepEqual(T.getTrips().map((t) => t.id), ['ok-1']);
  assert.equal(T.activeTrip()?.id, 'ok-1');
  assert.equal(T.isForgotten(T.activeTrip()), true, 'abierto hace 6 h → olvidado');
  const done = T.finishTrip(new Date(), { atLastStop: true });
  assert.equal(done.endedAt, old, 'cerrar un recorrido olvidado usa la hora de la última parada');
});
