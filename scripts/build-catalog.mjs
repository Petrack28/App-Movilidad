#!/usr/bin/env node
// Genera el catálogo de 32 líneas (Trolebús 13, Metrobús 7, Metro 12) a partir del
// GTFS estático de SEMOVI más las correcciones con fuente de data/overrides.json.
//
// Uso: node scripts/build-catalog.mjs [carpeta-gtfs]
// Salida: web/public/data/catalog.json y web/public/data/shapes/<linea>.json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GTFS_DIR = path.resolve(process.argv[2] || path.join(ROOT, 'data/raw/gtfs'));
const OUT_DIR = path.join(ROOT, 'web/public/data');
const overrides = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/overrides.json'), 'utf8'));
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gtfs-source.json'), 'utf8'));

// ---------- CSV ----------
function parseCSV(file) {
  const text = fs.readFileSync(path.join(GTFS_DIR, file), 'utf8').replace(/^﻿/, '');
  const rows = [];
  let field = '', row = [], inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const head = rows.shift().map((h) => h.trim());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

const toSec = (t) => {
  if (!t) return null;
  const [h, m, s] = t.split(':').map(Number);
  return h * 3600 + m * 60 + (s || 0);
};

// ---------- Selección de líneas ----------
const SYSTEMS = {
  TROLE: 'trolebus',
  MB: 'metrobus',
  METRO: 'metro',
};

const routes = parseCSV('routes.txt');
const wanted = [];
for (const r of routes) {
  let system = SYSTEMS[r.agency_id];
  if (r.route_id === 'TR13') system = 'trolebus'; // publicado con agencia SEMOVI
  if (!system) continue;
  if (system === 'metrobus' && /^SL/i.test(r.route_short_name)) continue; // servicio de apoyo, no línea
  const short = r.route_short_name.replace(/^L(?=\d)/, '');
  wanted.push({ route: r, system, short, id: `${system}-${short.toLowerCase()}` });
}

const routeIds = new Set(wanted.map((w) => w.route.route_id));
const trips = parseCSV('trips.txt').filter((t) => routeIds.has(t.route_id));
const tripIds = new Set(trips.map((t) => t.trip_id));

const stopsById = new Map(parseCSV('stops.txt').map((s) => [s.stop_id, s]));
const stopTimes = new Map();
for (const st of parseCSV('stop_times.txt')) {
  if (!tripIds.has(st.trip_id)) continue;
  if (!stopTimes.has(st.trip_id)) stopTimes.set(st.trip_id, []);
  stopTimes.get(st.trip_id).push(st);
}
for (const arr of stopTimes.values()) arr.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));

const freqs = new Map();
for (const f of parseCSV('frequencies.txt')) {
  if (!tripIds.has(f.trip_id)) continue;
  if (!freqs.has(f.trip_id)) freqs.set(f.trip_id, []);
  freqs.get(f.trip_id).push(f);
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const calendar = new Map(parseCSV('calendar.txt').map((c) => [c.service_id, c]));

const shapeIds = new Set(trips.map((t) => t.shape_id).filter(Boolean));
const shapes = new Map();
for (const p of parseCSV('shapes.txt')) {
  if (!shapeIds.has(p.shape_id)) continue;
  if (!shapes.has(p.shape_id)) shapes.set(p.shape_id, []);
  shapes.get(p.shape_id).push([Number(p.shape_pt_sequence), Number(p.shape_pt_lat), Number(p.shape_pt_lon)]);
}
for (const arr of shapes.values()) arr.sort((a, b) => a[0] - b[0]);

// ---------- Utilidades geométricas ----------
function simplify(points, tolMeters = 6) {
  // Douglas–Peucker sobre proyección equirectangular local
  if (points.length < 3) return points;
  const lat0 = (points[0][0] * Math.PI) / 180;
  const k = 111320;
  const xy = points.map(([la, lo]) => [lo * k * Math.cos(lat0), la * k]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((xy[i][0] - ax) * dx + (xy[i][1] - ay) * dy) / len2));
      const px = ax + t * dx - xy[i][0], py = ay + t * dy - xy[i][1];
      const d = Math.hypot(px, py);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tolMeters) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return points.filter((_, i) => keep[i]);
}

const round5 = (n) => Math.round(n * 1e5) / 1e5;

function hexLum(hex) {
  const c = hex.match(/\w\w/g).map((h) => parseInt(h, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const [x, y] = [hexLum(a), hexLum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const textOn = (bg) => (contrast(bg, 'FFFFFF') >= contrast(bg, '111111') ? 'FFFFFF' : '111111');

// Nombres de terminales con criterio de capitalización consistente
const tidy = (s) => s.replace(/\s+/g, ' ').replace(/\bverdes\b/, 'Verdes').replace('Río de lo Remedios', 'Río de los Remedios').trim(); // errata del GTFS: sus propias paradas dicen "Río de los Remedios"

// ---------- Construcción ----------
const SYSTEM_ORDER = { trolebus: 0, metrobus: 1, metro: 2 };
const lineOrder = (s) => { const n = parseInt(s, 10); return Number.isNaN(n) ? 100 + s.charCodeAt(0) : n; };

const shapeOut = {};
const lines = [];

for (const w of wanted) {
  const ov = overrides.lines[w.id] || {};
  const rTrips = trips.filter((t) => t.route_id === w.route.route_id);
  const dirOf = (t) => (t.direction_id === '' ? '0' : String(parseInt(t.direction_id, 10)));

  // Patrón representativo por sentido: primero el viaje cuyas terminales coinciden con
  // el nombre oficial de la línea (p. ej. "Tepalcates - Tacubaya"); a igualdad, el de más paradas.
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const nameParts = norm(w.route.route_long_name).split(/ - | \/ /).map((p) => p.trim()).filter(Boolean);
  const termScore = (sts) => {
    if (!sts.length) return 0;
    const ends = [stopsById.get(sts[0].stop_id).stop_name, stopsById.get(sts.at(-1).stop_id).stop_name].map(norm);
    return ends.filter((e) => nameParts.some((p) => p && (e.includes(p) || p.includes(e)))).length;
  };
  const byDir = {};
  for (const t of rTrips) {
    const d = dirOf(t);
    const sts = stopTimes.get(t.trip_id) || [];
    const n = sts.length;
    const score = termScore(sts);
    const cur = byDir[d];
    if (!cur || score > cur.score || (score === cur.score && n > cur.n)) byDir[d] = { trip: t, n, score };
  }

  const directions = [];
  for (const d of Object.keys(byDir).sort()) {
    const { trip, n } = byDir[d];
    if (!n || ov.forceNoStops) continue;
    const sts = stopTimes.get(trip.trip_id);
    const t0 = toSec(sts[0].arrival_time);
    const stops = sts.map((st) => {
      const s = stopsById.get(st.stop_id);
      return {
        id: st.stop_id,
        name: tidy(s.stop_name),
        lat: round5(Number(s.stop_lat)),
        lon: round5(Number(s.stop_lon)),
        t: toSec(st.arrival_time) - t0, // segundos desde la terminal de origen (programado)
        ...(s.wheelchair_boarding === '1' ? { a11y: true } : {}),
      };
    });
    // Errata del GTFS: la misma parada dos veces seguidas (p. ej. Trolebús L7 "Av. 11") → se deja una.
    for (let i = stops.length - 1; i > 0; i--) if (stops[i].id === stops[i - 1].id) stops.splice(i, 1);
    // Circuitos (inicio = fin, p. ej. Trolebús L8): ids únicos por posición para poder elegir cada una.
    const seen = new Map();
    for (const st of stops) {
      const n = (seen.get(st.id) || 0) + 1; seen.set(st.id, n);
      if (n > 1) st.id = `${st.id}~${n}`;
    }
    // Variantes / ramales del mismo sentido
    const variants = new Set(rTrips.filter((t) => dirOf(t) === d).map((t) => (stopTimes.get(t.trip_id) || []).map((s) => s.stop_id).join('|')));
    let shape = null;
    if (trip.shape_id && shapes.has(trip.shape_id)) {
      shape = simplify(shapes.get(trip.shape_id).map(([, la, lo]) => [la, lo])).map(([la, lo]) => [round5(la), round5(lo)]);
    }
    directions.push({
      dir: Number(d),
      headsign: tidy(trip.trip_headsign || stops[stops.length - 1].name),
      from: stops[0].name,
      to: stops[stops.length - 1].name,
      stops,
      variants: variants.size,
      _shape: shape,
    });
  }

  // Frecuencias programadas por día de la semana (0=lunes … 6=domingo) y sentido
  const schedule = {};
  for (const t of rTrips) {
    const cal = calendar.get(t.service_id);
    if (!cal) continue;
    for (const f of freqs.get(t.trip_id) || []) {
      DAYS.forEach((day, i) => {
        if (cal[day] !== '1') return;
        const key = `${dirOf(t)}:${i}`;
        (schedule[key] ||= []).push([toSec(f.start_time), toSec(f.end_time), Number(f.headway_secs)]);
      });
    }
  }
  for (const k of Object.keys(schedule)) {
    const uniq = new Map(schedule[k].map((x) => [x.join(','), x]));
    schedule[k] = [...uniq.values()].sort((a, b) => a[0] - b[0]);
  }
  const serviceIds = [...new Set(rTrips.map((t) => t.service_id))];
  const calEnd = serviceIds.map((s) => calendar.get(s)?.end_date).filter(Boolean).sort().pop() || null;

  const color = (w.route.route_color || '').toUpperCase() || (w.system === 'metrobus' ? '8A1B61' : w.system === 'metro' ? 'F57C00' : '1F5AF0');

  const gtfsName = tidy(w.route.route_long_name);
  const isCorridor = /^corredor/i.test(gtfsName);
  const autoName = isCorridor && directions.length ? `${directions[0].from} – ${directions[0].to}` : gtfsName.replace(/\s+-\s+|-(?=[A-ZÁÉÍÓÚ])/g, ' – ');
  const line = {
    id: w.id,
    system: w.system,
    short: w.short,
    name: `Línea ${w.short}`,
    longName: ov.longName || autoName,
    ...(isCorridor ? { subtitle: gtfsName.replace(/^corredor/i, 'Corredor') } : {}),
    color,
    textColor: textOn(color),
    terminals: ov.terminals || (directions.length ? [directions[0].from, directions[0].to] : []),
    directions,
    schedule,
    calendarValidUntil: calEnd,
    hasMap: directions.some((d) => d._shape || d.stops.length),
    notes: ov.notes || [],
    frequencyNotes: ov.frequencyNotes || [],
    source: 'gtfs',
    gtfsRouteId: w.route.route_id,
  };

  if (ov.appendStops) {
    const { towardEnd, stop } = ov.appendStops;
    for (const d of line.directions) {
      const extra = { id: `${w.id}-extra-${stop.name}`, name: stop.name, lat: stop.lat, lon: stop.lon, t: null, note: stop.note, approx: stop.approx, source: 'override' };
      if (d.to === towardEnd) { d.stops.push(extra); d.to = stop.name; d.headsign = stop.name; }
      else if (d.from === towardEnd) { d.stops.unshift(extra); d.from = stop.name; }
    }
  }
  lines.push(line);
}

// Líneas que no están en el GTFS (manuales, con fuente)
for (const [id, ov] of Object.entries(overrides.lines)) {
  if (!ov.manual || lines.some((l) => l.id === id)) continue;
  const [system, short] = id.split('-');
  lines.push({
    id, system, short: short.toUpperCase(), name: `Línea ${short.toUpperCase()}`,
    longName: ov.longName, color: '1F5AF0', textColor: textOn('1F5AF0'),
    terminals: ov.terminals, directions: ov.directions || [], schedule: {}, calendarValidUntil: null,
    hasMap: Boolean(ov.directions?.some((d) => d.stops.some((s) => s.lat != null))), notes: ov.notes || [], frequencyNotes: [], source: 'override',
  });
}

lines.sort((a, b) => SYSTEM_ORDER[a.system] - SYSTEM_ORDER[b.system] || lineOrder(a.short) - lineOrder(b.short));
for (const l of lines) {
  shapeOut[l.id] = l.directions.map((d) => ({ dir: d.dir, path: d._shape }));
  l.directions.forEach((d) => delete d._shape);
  l.hasShape = shapeOut[l.id].some((s) => s.path);
}

const counts = lines.reduce((acc, l) => ((acc[l.system] = (acc[l.system] || 0) + 1), acc), {});
const catalog = {
  version: 1,
  generatedAt: new Date().toISOString(),
  sources: {
    gtfs: {
      name: 'GTFS estático de la Ciudad de México (SEMOVI)',
      official: true,
      url: meta.producer_url,
      mirror: meta.hosted_url,
      filesDated: meta.files_dated,
      archivedAt: meta.downloaded_at,
      note: 'Red programada, no posición de vehículos. Copia archivada por Mobility Database porque el portal de Datos Abiertos CDMX no responde fuera de México.',
    },
    ...overrides.sources,
  },
  counts,
  lines,
};

fs.mkdirSync(path.join(OUT_DIR, 'shapes'), { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, 'catalog.json'), JSON.stringify(catalog));
for (const [id, s] of Object.entries(shapeOut)) fs.writeFileSync(path.join(OUT_DIR, 'shapes', `${id}.json`), JSON.stringify(s));

console.log('Líneas:', lines.length, counts);
for (const l of lines) {
  console.log(
    l.id.padEnd(14), l.longName.slice(0, 48).padEnd(48),
    l.directions.map((d) => `${d.dir}:${d.stops.length}${d.variants > 1 ? `(${d.variants}v)` : ''}`).join(' ').padEnd(18),
    l.hasShape ? 'trazo' : 'sin trazo', 'vigencia', l.calendarValidUntil,
  );
}
