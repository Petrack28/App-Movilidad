// Servidor de Monitoreo CDMX: sirve la app instalable y una API pequeña.
//   GET  /api/status                 estado por línea + alertas vigentes + fuentes revisadas
//   GET  /api/reports?line=ID        reportes de usuarios (no verificados, 60 min)
//   POST /api/reports                nuevo reporte
//   GET  /api/metrobus/vehicles      GPS oficial de Metrobús (solo si el feed está conectado)
//   GET  /api/push/key | POST /api/push/subscribe | POST /api/push/unsubscribe | POST /api/push/test
//   POST /api/admin/alerts           alta manual de un aviso con fuente (ADMIN_TOKEN)
//   POST /api/admin/alerts/:id/withdraw
//   POST /api/ingest/metrobus/:kind  ingesta de un .pb GTFS-RT (INGEST_TOKEN)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.mjs';
import { validateAlert, normalizeAlert, isActive, computeStatus } from './alerts.mjs';
import * as mb from './sources/metrobus-gtfsrt.mjs';
import * as incidentes from './sources/incidentes.mjs';
import { setupVapid, createPush } from './push.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createApp({ env = process.env, stateDir, log = console, pushSender } = {}) {
  const store = createStore(stateDir || env.STATE_DIR || path.join(ROOT, 'data/state'));
  const distDir = path.join(ROOT, 'web/dist');
  const catalogPath = fs.existsSync(path.join(distDir, 'data/catalog.json'))
    ? path.join(distDir, 'data/catalog.json') : path.join(ROOT, 'web/public/data/catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const lines = catalog.lines;
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const lineIds = new Set(lineById.keys());
  const matchRoute = mb.makeRouteMatcher(lines);
  const mbCfg = mb.configFromEnv(env);
  const vapidPublic = setupVapid(store, env);
  const push = createPush(store, { sender: pushSender, log });

  const runtime = { vehicles: { feedTimestamp: null, receivedAt: null, vehicles: [] }, lastError: {} };

  // Fuentes y cuándo se revisaron por última vez con éxito.
  const checks = store.read('checks', {});
  checks.admin = { name: 'Avisos capturados a mano desde canales oficiales', systems: ['trolebus', 'metrobus', 'metro'], enabled: false, ...checks.admin };
  // Avisos y posiciones se registran por separado: recibir posiciones NO significa que se revisaron avisos.
  checks['metrobus-gtfsrt'] = { name: 'Metrobús · avisos del feed oficial GTFS-RT', systems: ['metrobus'], ...checks['metrobus-gtfsrt'], enabled: Boolean(mbCfg.alertsUrl || env.INGEST_TOKEN) };
  checks['metrobus-gps'] = { name: 'Metrobús · posiciones GPS del feed oficial', systems: [], ...checks['metrobus-gps'], enabled: Boolean(mbCfg.vehiclesUrl || env.INGEST_TOKEN) };
  checks.incidentes = { name: 'incidentesmovilidad.cdmx.gob.mx (estado oficial del servicio)', systems: ['metro', 'trolebus', 'metrobus'], ...checks.incidentes, enabled: incidentes.isEnabled(env) };
  store.write('checks', checks);

  const getAlerts = () => store.read('alerts', []);
  const setAlerts = (a) => store.write('alerts', a);

  function replaceOrigin(origin, fresh) {
    const keep = getAlerts().filter((a) => a.origin !== origin);
    setAlerts([...keep, ...fresh]);
  }

  function prune(now = new Date()) {
    // Las vencidas se conservan 24 h marcadas como caducadas (para el historial) y luego se borran.
    const cutoff = now.getTime() - 24 * 3600 * 1000;
    setAlerts(getAlerts().filter((a) => new Date(a.expiresAt).getTime() > cutoff));
    store.write('reports', store.read('reports', []).filter((r) => new Date(r.expiresAt) > now));
  }

  async function refreshStatus(now = new Date()) {
    prune(now);
    const prev = store.read('status', {});
    const next = computeStatus(lines, getAlerts(), checks, now);
    store.write('status', next);
    const alertsById = new Map(getAlerts().map((a) => [a.id, a]));
    const result = await push.notifyChanges(prev, next, lineById, alertsById);
    if (result.changed) log.info(`estado: ${result.changed} línea(s) cambiaron, ${result.sent} push enviados`);
    return next;
  }

  function markCheck(id, ok, error) {
    const c = checks[id];
    c.lastRunAt = new Date().toISOString();
    if (ok) { c.lastOkAt = c.lastRunAt; c.lastError = null; } else c.lastError = String(error).slice(0, 200);
    store.write('checks', checks);
  }

  function ingestVehicles(feed) {
    const v = mb.vehiclesFromFeed(feed, matchRoute);
    runtime.vehicles = { ...v, receivedAt: new Date().toISOString() };
    markCheck('metrobus-gps', true);
  }
  function ingestAlerts(feed) {
    replaceOrigin('metrobus-gtfsrt', mb.alertsFromFeed(feed, matchRoute).map((a) => normalizeAlert(a, 'metrobus-gtfsrt')));
    markCheck('metrobus-gtfsrt', true);
  }

  async function pollVehicles() {
    if (!mbCfg.vehiclesUrl) return;
    try { ingestVehicles(await mb.fetchFeed(mbCfg.vehiclesUrl, mbCfg)); } catch (e) { markCheck('metrobus-gps', false, e.message); }
  }

  async function tick() {
    if (mbCfg.alertsUrl) {
      try { ingestAlerts(await mb.fetchFeed(mbCfg.alertsUrl, mbCfg)); } catch (e) { markCheck('metrobus-gtfsrt', false, e.message); }
    }
    if (checks.incidentes.enabled) {
      try { incidentes.parseIncidentes(); } catch (e) { markCheck('incidentes', false, e.message); }
    }
    return refreshStatus();
  }

  // ---------- HTTP ----------
  const rate = new Map();
  function limited(ip, max = 5, windowMs = 10 * 60 * 1000) {
    const now = Date.now();
    const arr = (rate.get(ip) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return true;
    arr.push(now); rate.set(ip, arr); return false;
  }

  const SECURITY_HEADERS = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" };
  const json = (res, code, body, headers = {}) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...headers });
    res.end(JSON.stringify(body));
  };
  const readBody = (req, limit = 64 * 1024) => new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    let over = false;
    // Al pasar el límite se deja de guardar (el resto se descarta) y se responde 413 en vez de cortar la conexión.
    req.on('data', (c) => { if (over) return; size += c.length; if (size > limit) { over = true; chunks.length = 0; reject(Object.assign(new Error('cuerpo demasiado grande'), { status: 413 })); } else chunks.push(c); });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
  const readJson = async (req) => { try { return JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch (e) { throw Object.assign(new Error(e.status ? e.message : 'JSON inválido'), { status: e.status || 400 }); } };
  const tokenOk = (req, token) => {
    if (!token) return false;
    const got = Buffer.from((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    const want = Buffer.from(token);
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  };

  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain' };
  function serveStatic(req, res, pathname) {
    if (!fs.existsSync(distDir)) return json(res, 503, { error: 'Falta compilar la app: npm run build' });
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { return json(res, 400, { error: 'ruta inválida' }); }
    let file = path.normalize(path.join(distDir, decoded));
    if (!file.startsWith(distDir)) return json(res, 400, { error: 'ruta inválida' });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(distDir, 'index.html');
    const ext = path.extname(file);
    const noCache = ['index.html', 'sw.js', 'manifest.webmanifest'].includes(path.basename(file)) || file.includes(`${path.sep}data${path.sep}`);
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': noCache ? 'no-cache' : 'public, max-age=31536000, immutable',
      ...SECURITY_HEADERS,
    });
    fs.createReadStream(file).pipe(res);
  }

  const KINDS = ['paso', 'afectacion', 'lleno', 'sin-servicio', 'otro'];

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    // X-Forwarded-For solo se cree si el servidor está detrás de un proxy declarado; si no, cualquiera lo falsifica.
    const ip = (env.TRUST_PROXY === '1' && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0] : req.socket.remoteAddress || '').trim();
    try {
      if (req.method === 'GET' && p === '/api/health') return json(res, 200, { ok: true });

      if (req.method === 'GET' && p === '/api/status') {
        const now = new Date();
        const all = getAlerts();
        const status = store.read('status', {});
        return json(res, 200, {
          serverTime: now.toISOString(),
          status,
          alerts: all.filter((a) => isActive(a, now)),
          expired: all.filter((a) => !isActive(a, now)).map((a) => ({ ...a, expired: true })),
          sources: Object.entries(checks).map(([id, c]) => ({ id, name: c.name, systems: c.systems, enabled: c.enabled, lastOkAt: c.lastOkAt || null, lastRunAt: c.lastRunAt || null, lastError: c.lastError || null })),
          metrobusLive: liveInfo(),
        });
      }

      if (req.method === 'GET' && p === '/api/reports') {
        const line = url.searchParams.get('line');
        const list = store.read('reports', []).filter((r) => !line || r.lineId === line);
        return json(res, 200, { reports: list.slice(-50).reverse() });
      }
      if (req.method === 'POST' && p === '/api/reports') {
        if (limited(ip)) return json(res, 429, { error: 'Demasiados reportes seguidos. Intenta en unos minutos.' });
        const b = await readJson(req);
        if (!lineIds.has(b.lineId)) return json(res, 400, { error: 'línea desconocida' });
        if (!KINDS.includes(b.kind)) return json(res, 400, { error: `kind: uno de ${KINDS.join(', ')}` });
        const now = new Date();
        const r = {
          id: crypto.randomUUID(), lineId: b.lineId, kind: b.kind,
          stopName: b.stopName ? String(b.stopName).slice(0, 80) : null,
          dir: Number.isInteger(b.dir) ? b.dir : null,
          text: b.text ? String(b.text).slice(0, 280) : null,
          createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
        };
        store.write('reports', [...store.read('reports', []), r].slice(-2000));
        return json(res, 201, { report: r });
      }

      if (req.method === 'GET' && p === '/api/metrobus/vehicles') {
        const line = url.searchParams.get('line');
        const info = liveInfo();
        const nowS = Date.now() / 1000;
        const vehicles = info.live
          ? runtime.vehicles.vehicles.filter((v) => (!line || v.lineId === line) && (!v.timestamp || nowS - v.timestamp <= mb.VEHICLE_MAX_AGE_S))
          : [];
        return json(res, 200, { ...info, vehicles });
      }

      // ---------- Recorridos (copia de seguridad por dispositivo) ----------
      if (p === '/api/trips' || p === '/api/trips/delete') {
        const validDev = (d) => typeof d === 'string' && /^[\w-]{8,64}$/.test(d);
        const all = store.read('trips', {});
        if (req.method === 'GET' && p === '/api/trips') {
          const dev = url.searchParams.get('device');
          if (!validDev(dev)) return json(res, 400, { error: 'device inválido' });
          return json(res, 200, { trips: Object.values(all[dev] || {}) });
        }
        if (req.method === 'POST') {
          if (limited(`trips:${ip}`, 600)) return json(res, 429, { error: 'Demasiadas solicitudes. Intenta en unos minutos.' });
          const b = await readJson(req);
          if (!validDev(b.deviceId)) return json(res, 400, { error: 'deviceId inválido' });
          const mine = all[b.deviceId] || {};
          if (p === '/api/trips/delete') {
            delete mine[String(b.id)]; all[b.deviceId] = mine; store.write('trips', all);
            return json(res, 200, { ok: true });
          }
          const t = b.trip;
          const okTrip = t && t.v === 1 && typeof t.id === 'string' && t.id.length <= 64 && lineIds.has(t.lineId)
            && Array.isArray(t.events) && t.events.length <= 300 && ['waiting', 'riding', 'done'].includes(t.status)
            && !Number.isNaN(new Date(t.startedAt).getTime());
          if (!okTrip) return json(res, 400, { error: 'recorrido inválido' });
          if (!mine[t.id] && Object.keys(mine).length >= 3000) return json(res, 507, { error: 'Límite de recorridos guardados para este dispositivo.' });
          if (!all[b.deviceId] && Object.keys(all).length >= 5000) return json(res, 507, { error: 'El servidor alcanzó el límite de dispositivos.' });
          mine[t.id] = { ...t, receivedAt: new Date().toISOString() };
          all[b.deviceId] = mine; store.write('trips', all);
          return json(res, 201, { ok: true });
        }
      }

      if (req.method === 'GET' && p === '/api/push/key') return json(res, 200, { publicKey: vapidPublic });
      if (req.method === 'POST' && p === '/api/push/subscribe') {
        if (limited(`sub:${ip}`, 20)) return json(res, 429, { error: 'Demasiadas solicitudes. Intenta en unos minutos.' });
        const b = await readJson(req);
        if (push.count() >= (Number(env.MAX_SUBSCRIPTIONS) || 5000) && !push.find(b.subscription?.endpoint || '')) return json(res, 503, { error: 'El servidor alcanzó el máximo de dispositivos suscritos.' });
        const lines = (b.lines || []).filter((id) => lineIds.has(id));
        const id = push.upsert(b.subscription, lines);
        return json(res, 201, { id, lines });
      }
      if (req.method === 'POST' && p === '/api/push/unsubscribe') {
        const b = await readJson(req); push.remove(b.endpoint || ''); return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && p === '/api/push/test') {
        if (limited(`push:${ip}`, 3)) return json(res, 429, { error: 'Espera unos minutos para otra prueba.' });
        const b = await readJson(req);
        const sub = push.find(b.endpoint || '');
        if (!sub) return json(res, 404, { error: 'Este dispositivo no está suscrito.' });
        const ok = await push.send(sub, { title: 'Monitoreo CDMX · prueba', body: 'Las notificaciones funcionan en este dispositivo.', url: '/', tag: 'prueba' });
        return json(res, ok ? 200 : 502, { sent: ok });
      }

      if (req.method === 'POST' && p === '/api/admin/alerts') {
        if (!tokenOk(req, env.ADMIN_TOKEN)) return json(res, 401, { error: 'no autorizado' });
        const b = await readJson(req);
        const errors = validateAlert(b, lineIds);
        if (errors.length) return json(res, 400, { errors });
        const a = normalizeAlert(b, 'admin');
        setAlerts([...getAlerts(), a]);
        markCheck('admin', true);
        await refreshStatus();
        return json(res, 201, { alert: a });
      }
      const w = p.match(/^\/api\/admin\/alerts\/([\w-]+)\/withdraw$/);
      if (req.method === 'POST' && w) {
        if (!tokenOk(req, env.ADMIN_TOKEN)) return json(res, 401, { error: 'no autorizado' });
        const all = getAlerts(); const a = all.find((x) => x.id === w[1]);
        if (!a) return json(res, 404, { error: 'no existe' });
        a.withdrawnAt = new Date().toISOString(); setAlerts(all); await refreshStatus();
        return json(res, 200, { alert: a });
      }

      const ing = p.match(/^\/api\/ingest\/metrobus\/(vehicles|alerts)$/);
      if (req.method === 'POST' && ing) {
        if (!tokenOk(req, env.INGEST_TOKEN)) return json(res, 401, { error: 'no autorizado' });
        const feed = mb.decodeFeed(await readBody(req, 20 * 1024 * 1024));
        if (ing[1] === 'vehicles') ingestVehicles(feed); else { ingestAlerts(feed); await refreshStatus(); }
        return json(res, 200, { ok: true, entities: (feed.entity || []).length });
      }

      if (p.startsWith('/api/')) return json(res, 404, { error: 'no existe' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'método no permitido' });
      return serveStatic(req, res, p);
    } catch (e) {
      if (!e.status) log.error(e);
      return json(res, e.status || 500, { error: e.status ? e.message : 'error interno' });
    }
  }

  function liveInfo() {
    const ts = runtime.vehicles.feedTimestamp;
    const age = ts ? Math.round(Date.now() / 1000 - ts) : null;
    const clockAhead = age != null && age < -mb.MAX_CLOCK_SKEW_S;
    return {
      configured: checks['metrobus-gps'].enabled,
      live: age != null && !clockAhead && age <= mb.LIVE_MAX_AGE_S,
      feedTimestamp: ts ? new Date(ts * 1000).toISOString() : null,
      ageSeconds: age,
      lastError: clockAhead ? `La hora del feed va ${-age} s adelantada respecto al servidor; no se muestra como en vivo.` : checks['metrobus-gps'].lastError || null,
    };
  }

  const server = http.createServer(handle);
  const timers = [];
  return {
    server, tick, refreshStatus, store, push,
    start(port = Number(env.PORT) || 8080) {
      const pollMin = Number(env.POLL_MINUTES) || 5;
      timers.push(setInterval(() => tick().catch((e) => log.error(e)), pollMin * 60 * 1000));
      if (mbCfg.vehiclesUrl) { pollVehicles(); timers.push(setInterval(pollVehicles, 30 * 1000)); }
      tick().catch((e) => log.error(e));
      return new Promise((r) => server.listen(port, () => { log.info(`Monitoreo CDMX en http://localhost:${port}`); r(server); }));
    },
    stop() { timers.forEach(clearInterval); return new Promise((r) => server.close(r)); },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createApp().start();
}
