import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { createApp } from '../index.mjs';
import { defaultExpiry, validateAlert } from '../alerts.mjs';

const { FeedMessage } = GtfsRealtimeBindings.transit_realtime;
const quiet = { info() {}, warn() {}, error() {} };
const sent = [];
let app, base, stateDir;

// Feed GTFS-RT SINTÉTICO, solo para pruebas del decodificador (no son datos reales de Metrobús).
function syntheticFeed({ vehicles = [], alerts = [] }) {
  const now = Math.floor(Date.now() / 1000);
  const msg = FeedMessage.fromObject({
    header: { gtfsRealtimeVersion: '2.0', timestamp: now },
    entity: [
      ...vehicles.map((v, i) => ({ id: `v${i}`, vehicle: { trip: { routeId: v.routeId }, vehicle: { id: v.id }, position: { latitude: v.lat, longitude: v.lon }, timestamp: now } })),
      ...alerts.map((a, i) => ({ id: `a${i}`, alert: { informedEntity: [{ routeId: a.routeId }], effect: a.effect, headerText: { translation: [{ text: a.text, language: 'es' }] } } })),
    ],
  });
  return Buffer.from(FeedMessage.encode(msg).finish());
}

before(async () => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcdmx-'));
  app = createApp({
    env: { ADMIN_TOKEN: 'admin-test', INGEST_TOKEN: 'ingest-test' },
    stateDir, log: quiet,
    pushSender: async (sub, payload) => { sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) }); },
  });
  await new Promise((r) => app.server.listen(0, r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app.stop(); fs.rmSync(stateDir, { recursive: true, force: true }); });

const post = (p, body, token) => fetch(base + p, {
  method: 'POST',
  headers: { 'content-type': Buffer.isBuffer(body) ? 'application/x-protobuf' : 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
});

test('la caducidad por defecto no pasa del fin del día CDMX de la fuente', () => {
  // 22:00 CDMX = 04:00Z del día siguiente → debe caducar a las 23:59:59 CDMX, no 12 h después
  const exp = defaultExpiry('2026-12-01T04:00:00Z');
  assert.equal(exp.toISOString(), '2026-12-01T05:59:59.000Z');
  const exp2 = defaultExpiry('2026-12-01T15:00:00Z'); // 09:00 CDMX → +12 h = 21:00 CDMX
  assert.equal(exp2.toISOString(), '2026-12-02T03:00:00.000Z');
});

test('un aviso sin enlace a la fuente o sin fecha se rechaza', () => {
  const ids = new Set(['trolebus-1']);
  const errs = validateAlert({ lineIds: ['trolebus-1'], severity: 'aviso', text: 'Servicio parcial', source: { name: 'STE' } }, ids);
  assert.ok(errs.some((e) => e.startsWith('source.url')));
  assert.ok(errs.some((e) => e.startsWith('publishedAt')));
});

test('sin fuentes automáticas, el estado es "sin revisión", nunca "todo normal"', async () => {
  await app.refreshStatus();
  const s = await (await fetch(`${base}/api/status`)).json();
  assert.equal(Object.keys(s.status).length, 32);
  assert.equal(s.status['trolebus-1'].state, 'sin-revision');
  assert.equal(s.metrobusLive.live, false);
});

test('alta de aviso: requiere token, queda vigente, cambia el estado y manda push a quien sigue la línea', async () => {
  const sub = { endpoint: 'https://push.example.invalid/abc', keys: { p256dh: 'BPk', auth: 'x' } };
  assert.equal((await post('/api/push/subscribe', { subscription: sub, lines: ['trolebus-1'] })).status, 201);
  // estado previo conocido para la línea
  await app.refreshStatus();

  const alert = {
    lineIds: ['trolebus-1'], severity: 'afectacion', text: 'Servicio en dos circuitos por manifestación en Eje Central.',
    segment: 'Dr. Pascua – Glorieta del Tío Sam', publishedAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    source: { name: 'STE (prueba)', url: 'https://example.invalid/aviso-de-prueba', official: true },
  };
  assert.equal((await post('/api/admin/alerts', alert)).status, 401);
  const r = await post('/api/admin/alerts', alert, 'admin-test');
  assert.equal(r.status, 201);
  const { alert: saved } = await r.json();
  assert.ok(saved.checkedAt && saved.expiresAt && saved.source.url);

  const s = await (await fetch(`${base}/api/status`)).json();
  assert.equal(s.status['trolebus-1'].state, 'avisos');
  assert.ok(s.alerts.find((a) => a.id === saved.id));
  assert.ok(sent.some((x) => x.endpoint === sub.endpoint && /Trolebús Línea 1/.test(x.payload.title)), 'push enviado');

  // retiro → deja de estar vigente
  assert.equal((await post(`/api/admin/alerts/${saved.id}/withdraw`, {}, 'admin-test')).status, 200);
  const s2 = await (await fetch(`${base}/api/status`)).json();
  assert.ok(!s2.alerts.find((a) => a.id === saved.id));
});

test('un aviso vencido no aparece como vigente', async () => {
  const old = {
    lineIds: ['trolebus-1'], severity: 'afectacion', text: 'Circuitos del día anterior.',
    publishedAt: new Date(Date.now() - 30 * 3600 * 1000 + 60000).toISOString(),
    source: { name: 'STE (prueba)', url: 'https://example.invalid/ayer', official: true },
  };
  const r = await post('/api/admin/alerts', old, 'admin-test');
  const { alert } = await r.json();
  const s = await (await fetch(`${base}/api/status`)).json();
  assert.ok(!s.alerts.find((a) => a.id === alert.id));
});

test('GTFS-RT de Metrobús (feed sintético): posiciones por línea y alerta oficial', async () => {
  const veh = syntheticFeed({ vehicles: [{ id: 'MB-001', routeId: 'B_CMX0300L1', lat: 19.43, lon: -99.15 }, { id: 'MB-002', routeId: 'L2', lat: 19.40, lon: -99.10 }] });
  assert.equal((await post('/api/ingest/metrobus/vehicles', veh)).status, 401);
  assert.equal((await post('/api/ingest/metrobus/vehicles', veh, 'ingest-test')).status, 200);
  const v = await (await fetch(`${base}/api/metrobus/vehicles?line=metrobus-1`)).json();
  assert.equal(v.live, true);
  assert.deepEqual(v.vehicles.map((x) => x.id), ['MB-001']);
  const v2 = await (await fetch(`${base}/api/metrobus/vehicles?line=metrobus-2`)).json();
  assert.deepEqual(v2.vehicles.map((x) => x.id), ['MB-002']);

  const al = syntheticFeed({ alerts: [{ routeId: 'B_CMX0300L2', effect: 'NO_SERVICE', text: 'Prueba: sin servicio en tramo poniente' }] });
  assert.equal((await post('/api/ingest/metrobus/alerts', al, 'ingest-test')).status, 200);
  const s = await (await fetch(`${base}/api/status`)).json();
  assert.equal(s.status['metrobus-2'].state, 'suspension');
  // con el feed conectado, otras líneas de Metrobús pasan a "sin avisos localizados"
  assert.equal(s.status['metrobus-3'].state, 'sin-avisos');
  // Trolebús y Metro siguen sin revisión automática
  assert.equal(s.status['metro-2'].state, 'sin-revision');
});

test('reportes de usuarios: validados, con caducidad de 60 min y límite por persona', async () => {
  const ok = await post('/api/reports', { lineId: 'trolebus-1', kind: 'paso', stopName: 'Bellas Artes', dir: 0 });
  assert.equal(ok.status, 201);
  const { report } = await ok.json();
  assert.equal(new Date(report.expiresAt) - new Date(report.createdAt), 3600 * 1000);
  assert.equal((await post('/api/reports', { lineId: 'no-existe', kind: 'paso' })).status, 400);
  const list = await (await fetch(`${base}/api/reports?line=trolebus-1`)).json();
  assert.equal(list.reports[0].stopName, 'Bellas Artes');
  let last;
  for (let i = 0; i < 6; i++) last = await post('/api/reports', { lineId: 'trolebus-1', kind: 'otro' });
  assert.equal(last.status, 429);
});

// ---------- Regresiones encontradas en QA (tiempo real) ----------
test('QA: recibir solo posiciones NO marca los avisos de Metrobús como revisados', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcdmx-qa-'));
  const a = createApp({ env: { INGEST_TOKEN: 't' }, stateDir: dir, log: quiet });
  await new Promise((r) => a.server.listen(0, r));
  const b = `http://127.0.0.1:${a.server.address().port}`;
  const veh = syntheticFeed({ vehicles: [{ id: 'U1', routeId: 'B_CMX0300L1', lat: 19.48, lon: -99.12 }] });
  await fetch(`${b}/api/ingest/metrobus/vehicles`, { method: 'POST', headers: { authorization: 'Bearer t' }, body: veh });
  await a.refreshStatus();
  const s = await (await fetch(`${b}/api/status`)).json();
  assert.equal(s.status['metrobus-1'].state, 'sin-revision');
  assert.equal(s.metrobusLive.live, true);
  await a.stop(); fs.rmSync(dir, { recursive: true, force: true });
});

test('QA: route_id ambiguo no se asigna a una línea equivocada', async () => {
  const { makeRouteMatcher } = await import('../sources/metrobus-gtfsrt.mjs');
  const lines = JSON.parse(fs.readFileSync(new URL('../../web/public/data/catalog.json', import.meta.url))).lines;
  const m = makeRouteMatcher(lines);
  assert.equal(m('B_CMX0300L4'), 'metrobus-4');
  for (const ok of ['1', '01', 'L1', 'MB1', 'MB-1', 'Línea 1']) assert.equal(m(ok), 'metrobus-1', ok);
  for (const bad of ['SL01', '12', 'L12', 'X1Y', '', null, '8']) assert.equal(m(bad), null, String(bad));
});

test('QA: unidades sin reportar >5 min no se muestran; reloj adelantado no cuenta como en vivo; feed corrupto = 400', async () => {
  const now = Math.floor(Date.now() / 1000);
  const msg = (ts, ents) => Buffer.from(FeedMessage.encode(FeedMessage.fromObject({ header: { gtfsRealtimeVersion: '2.0', timestamp: ts }, entity: ents })).finish());
  const ent = (id, ts) => ({ id, vehicle: { trip: { routeId: 'B_CMX0300L1' }, vehicle: { id }, position: { latitude: 19.4, longitude: -99.1 }, timestamp: ts } });
  await post('/api/ingest/metrobus/vehicles', msg(now, [ent('VIVA', now), ent('FANTASMA', now - 1200)]), 'ingest-test');
  let v = await (await fetch(`${base}/api/metrobus/vehicles?line=metrobus-1`)).json();
  assert.deepEqual(v.vehicles.map((x) => x.id), ['VIVA']);
  await post('/api/ingest/metrobus/vehicles', msg(now + 600, [ent('FUT', now + 600)]), 'ingest-test');
  v = await (await fetch(`${base}/api/metrobus/vehicles`)).json();
  assert.equal(v.live, false);
  assert.match(v.lastError, /adelantada/);
  assert.equal((await post('/api/ingest/metrobus/vehicles', Buffer.from('no es protobuf'), 'ingest-test')).status, 400);
});

test('QA: alerta del feed sin enlace guarda url null (no el texto "null")', async () => {
  const al = syntheticFeed({ alerts: [{ routeId: 'B_CMX0300L5', effect: 'DETOUR', text: 'Desvío de prueba' }] });
  await post('/api/ingest/metrobus/alerts', al, 'ingest-test');
  const s = await (await fetch(`${base}/api/status`)).json();
  const a = s.alerts.find((x) => x.lineIds.includes('metrobus-5'));
  assert.equal(a.source.url, null);
});

test('QA: entradas inválidas responden 4xx, no 500', async () => {
  assert.equal((await fetch(`${base}/%E0%A4%A`)).status, 400);
  assert.equal((await fetch(`${base}/../../etc/passwd`)).status !== 500, true);
  const bad = await fetch(`${base}/api/push/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{no json' });
  assert.equal(bad.status, 400);
  const r = await post('/api/admin/alerts', { lineIds: ['trolebus-1'], severity: 'aviso', text: { x: 1 }, publishedAt: new Date().toISOString(), expiresAt: new Date(Date.now() - 1000).toISOString(), source: { name: 'x', url: 'https://example.invalid' } }, 'admin-test');
  assert.equal(r.status, 400);
  const { errors } = await r.json();
  assert.ok(errors.some((e) => e.startsWith('expiresAt')) && errors.some((e) => e.startsWith('text')));
});

test('recorridos: el servidor guarda, devuelve y borra por dispositivo; rechaza datos inválidos', async () => {
  const dev = 'dispositivo-prueba-1234';
  const trip = { id: 'trip-1', v: 1, lineId: 'trolebus-1', dir: 0, toward: 'Central del Sur', originStopId: 'x', originName: 'X', originSeq: 0,
    startedAt: new Date().toISOString(), boardedAt: new Date().toISOString(), endedAt: new Date().toISOString(), events: [], status: 'done', weekday: 0, hour: 8, updatedAt: new Date().toISOString() };
  const postJ = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await postJ('/api/trips', { deviceId: dev, trip })).status, 201);
  let r = await (await fetch(`${base}/api/trips?device=${dev}`)).json();
  assert.deepEqual(r.trips.map((t) => t.id), ['trip-1']);
  r = await (await fetch(`${base}/api/trips?device=otro-dispositivo-99`)).json();
  assert.equal(r.trips.length, 0, 'cada dispositivo ve solo los suyos');
  assert.equal((await postJ('/api/trips', { deviceId: 'x', trip })).status, 400);
  assert.equal((await postJ('/api/trips', { deviceId: dev, trip: { ...trip, lineId: 'no-existe' } })).status, 400);
  assert.equal((await postJ('/api/trips', { deviceId: dev, trip: { ...trip, events: 'no' } })).status, 400);
  assert.equal((await postJ('/api/trips/delete', { deviceId: dev, id: 'trip-1' })).status, 200);
  r = await (await fetch(`${base}/api/trips?device=${dev}`)).json();
  assert.equal(r.trips.length, 0);
});

test('QA3: cuerpo demasiado grande responde 413 (no corta la conexión) y el servidor sigue', async () => {
  const r = await fetch(`${base}/api/push/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ x: 'y'.repeat(200 * 1024) }) });
  assert.equal(r.status, 413);
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});

test('QA3: un archivo de estado dañado se aparta (no se pierde) y el servidor arranca', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcdmx-danado-'));
  fs.writeFileSync(path.join(dir, 'trips.json'), '{"dev":{"t1"');
  const warn = console.warn; let warned = ''; console.warn = (m) => { warned += m; };
  const a = createApp({ env: {}, stateDir: dir, log: quiet });
  await new Promise((r) => a.server.listen(0, r));
  const res = await fetch(`http://127.0.0.1:${a.server.address().port}/api/trips?device=dispositivo-123456`);
  console.warn = warn;
  assert.equal(res.status, 200);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('trips.json.danado-')), 'copia apartada');
  assert.match(warned, /trips\.json estaba dañado/);
  await a.stop(); fs.rmSync(dir, { recursive: true, force: true });
});
