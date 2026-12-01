// Integridad del catálogo generado (web/public/data). Corre después de `npm run data`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/public/data');
const catalog = JSON.parse(fs.readFileSync(path.join(DATA, 'catalog.json'), 'utf8'));
// Zona Metropolitana del Valle de México (holgada)
const inZmvm = (lat, lon) => lat > 19.0 && lat < 19.8 && lon > -99.4 && lon < -98.7;

test('32 líneas: Trolebús 13, Metrobús 7, Metro 12; ids únicos', () => {
  assert.equal(catalog.lines.length, 32);
  assert.deepEqual(catalog.counts, { trolebus: 13, metrobus: 7, metro: 12 });
  assert.equal(new Set(catalog.lines.map((l) => l.id)).size, 32);
});

test('correcciones del traspaso se conservan (L10, L11, L12, L13)', () => {
  const byId = Object.fromEntries(catalog.lines.map((l) => [l.id, l]));
  assert.match(byId['trolebus-10'].longName, /Constitución de 1917 – Santa Marta/);
  assert.equal(byId['trolebus-10'].directions[0].stops.at(-1).name, 'Santa Marta');
  const l11 = byId['trolebus-11'];
  assert.equal(l11.longName, 'Santa Marta – Chalco');
  assert.equal(l11.directions[0].stops.length, 15);
  assert.deepEqual(l11.directions[0].stops.filter((s) => s.status === 'pending').map((s) => s.name).sort(), ['La Virgen', 'Teotongo', 'Xico']);
  assert.match(byId['trolebus-12'].longName, /Tasqueña – Perisur/);
  assert.equal(byId['trolebus-13'].directions.length, 0, 'L13 sin paradas en GTFS');
  assert.equal(byId['metro-2'].directions[0].stops.length, 24, 'Metro L2 con 24 estaciones');
  const metroTotal = catalog.lines.filter((l) => l.system === 'metro').reduce((n, l) => n + l.directions[0].stops.length, 0);
  assert.equal(metroTotal, 195, 'Metro: 195 estaciones sumando líneas');
});

test('cada sentido: paradas con id único, coordenadas en la ZMVM y tiempos no decrecientes', () => {
  for (const l of catalog.lines) {
    for (const d of l.directions) {
      assert.ok(d.stops.length >= 2, `${l.id}/${d.dir}: al menos 2 paradas`);
      assert.equal(new Set(d.stops.map((s) => s.id)).size, d.stops.length, `${l.id}/${d.dir}: ids repetidos`);
      assert.equal(d.from, d.stops[0].name, `${l.id}/${d.dir}: from`);
      assert.equal(d.to, d.stops.at(-1).name, `${l.id}/${d.dir}: to`);
      let prev = -1;
      for (const s of d.stops) {
        if (s.lat != null) assert.ok(inZmvm(s.lat, s.lon), `${l.id}: ${s.name} fuera de la ZMVM (${s.lat}, ${s.lon})`);
        if (s.t != null) { assert.ok(s.t >= prev, `${l.id}/${d.dir}: tiempo decrece en ${s.name}`); prev = s.t; }
      }
    }
    if (l.directions.length === 2) {
      const [a, b] = l.directions;
      // L3 termina en andenes distintos por sentido (Mixcoac Norte / Mixcoac Sur), según el GTFS
      const base = (x) => x.replace(/ (Norte|Sur)$/, '');
      assert.equal(base(a.from), base(b.to), `${l.id}: sentidos no son inversos (${a.from} / ${b.to})`);
    }
  }
});

test('horarios: claves "sentido:día" válidas e intervalos razonables', () => {
  for (const l of catalog.lines) {
    for (const [k, wins] of Object.entries(l.schedule)) {
      assert.match(k, /^\d:[0-6]$/, `${l.id}: clave ${k}`);
      for (const [s, e, h] of wins) {
        assert.ok(s >= 0 && e > s && e <= 30 * 3600, `${l.id} ${k}: ventana ${s}-${e}`);
        assert.ok(h >= 60 && h <= 3600, `${l.id} ${k}: intervalo ${h}s`);
      }
    }
  }
});

test('trazos: un archivo por línea, por sentido, dentro de la ZMVM', () => {
  for (const l of catalog.lines) {
    const shapes = JSON.parse(fs.readFileSync(path.join(DATA, 'shapes', `${l.id}.json`), 'utf8'));
    assert.equal(l.hasShape, shapes.some((s) => s.path), `${l.id}: hasShape`);
    for (const s of shapes) for (const [la, lo] of s.path || []) assert.ok(inZmvm(la, lo), `${l.id}: trazo fuera`);
  }
});

test('toda nota cita fuentes existentes', () => {
  for (const l of catalog.lines) for (const n of [...l.notes, ...l.frequencyNotes]) {
    assert.ok(n.sources.length, `${l.id}: nota sin fuente`);
    for (const s of n.sources) assert.ok(catalog.sources[s], `${l.id}: fuente desconocida ${s}`);
  }
});

test('contraste de las insignias de línea ≥ 4.5:1', () => {
  const lum = (h) => { const c = h.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  for (const l of catalog.lines) {
    const [x, y] = [lum(l.color), lum(l.textColor)].sort((p, q) => q - p);
    assert.ok((x + 0.05) / (y + 0.05) >= 4.5, `${l.id}: contraste insuficiente`);
  }
});
