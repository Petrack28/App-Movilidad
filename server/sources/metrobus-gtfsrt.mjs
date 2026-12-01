// Tiempo real oficial de Metrobús (GTFS-Realtime, protobuf).
//
// Cómo entrega Metrobús el feed depende del registro en su portal de Datos Abiertos, y no
// pudimos confirmarlo desde fuera de México. Un proyecto público (anuar-git/cdmx-mobility)
// documenta que el sistema "Sinopticoplus" envía por correo ligas temporales de descarga.
// Por eso este módulo acepta dos vías, sin cambiar el resto de la app:
//   1) Sondeo directo: METROBUS_VEHICLES_URL / METROBUS_ALERTS_URL + clave opcional.
//   2) Ingesta: POST /api/ingest/metrobus/vehicles|alerts con el .pb en el cuerpo
//      (autorizado con INGEST_TOKEN), para cuando el feed llega por otra vía.
// La clave se lee solo de variables de entorno; nunca se registra en logs ni se envía al cliente.
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';

const { FeedMessage } = GtfsRealtimeBindings.transit_realtime;
export const LIVE_MAX_AGE_S = 120;      // feed más viejo que esto: no está en vivo
export const VEHICLE_MAX_AGE_S = 300;   // unidad sin reportar en 5 min: no se muestra
export const MAX_CLOCK_SKEW_S = 60;     // tolerancia si el reloj del feed va adelantado

export function configFromEnv(env = process.env) {
  return {
    vehiclesUrl: env.METROBUS_VEHICLES_URL || '',
    alertsUrl: env.METROBUS_ALERTS_URL || '',
    apiKey: env.METROBUS_API_KEY || '',
    keyMode: env.METROBUS_KEY_MODE || 'none', // none | header | query | bearer
    keyName: env.METROBUS_KEY_NAME || '',
  };
}

export const isPollingConfigured = (cfg) => Boolean(cfg.vehiclesUrl || cfg.alertsUrl);

function withKey(url, cfg) {
  const headers = { accept: 'application/x-protobuf, application/octet-stream' };
  let finalUrl = url;
  if (cfg.apiKey) {
    if (cfg.keyMode === 'bearer') headers.authorization = `Bearer ${cfg.apiKey}`;
    else if (cfg.keyMode === 'header' && cfg.keyName) headers[cfg.keyName.toLowerCase()] = cfg.apiKey;
    else if (cfg.keyMode === 'query' && cfg.keyName) {
      const u = new URL(url); u.searchParams.set(cfg.keyName, cfg.apiKey); finalUrl = u.toString();
    }
  }
  return { url: finalUrl, headers };
}

export async function fetchFeed(url, cfg, fetchImpl = fetch) {
  const { url: u, headers } = withKey(url, cfg);
  const res = await fetchImpl(u, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} al leer el feed de Metrobús`);
  return decodeFeed(Buffer.from(await res.arrayBuffer()));
}

export function decodeFeed(buf) {
  let msg;
  try { msg = FeedMessage.decode(buf); } catch (e) { throw Object.assign(new Error(`El cuerpo no es un feed GTFS-RT válido (${e.message})`), { status: 400 }); }
  return FeedMessage.toObject(msg, { longs: Number, enums: String, defaults: false });
}

// Relaciona el route_id del feed con una línea del catálogo.
export function makeRouteMatcher(lines) {
  const mb = lines.filter((l) => l.system === 'metrobus');
  const exact = new Map(mb.map((l) => [l.gtfsRouteId, l.id]));
  return (routeId) => {
    if (!routeId) return null;
    if (exact.has(routeId)) return exact.get(routeId);
    // Solo formas inequívocas: "1", "01", "L1", "MB1", "MB-1", "Línea 1". Nunca "SL01" (servicio de apoyo) ni "12".
    const norm = String(routeId).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const m = norm.match(/^(?:L|MB|LINEA)?[\s_-]*0*([1-7])$/i);
    return m ? mb.find((l) => l.short === m[1])?.id ?? null : null;
  };
}

export function vehiclesFromFeed(feed, matchRoute) {
  const headerTs = Number(feed.header?.timestamp || 0);
  const vehicles = [];
  for (const e of feed.entity || []) {
    const v = e.vehicle;
    if (!v?.position) continue;
    const routeId = v.trip?.routeId || null;
    vehicles.push({
      id: v.vehicle?.id || v.vehicle?.label || e.id,
      label: v.vehicle?.label || null,
      lineId: matchRoute(routeId),
      routeId,
      directionId: v.trip?.directionId ?? null,
      lat: v.position.latitude,
      lon: v.position.longitude,
      bearing: v.position.bearing ?? null,
      speed: v.position.speed ?? null,
      timestamp: Number(v.timestamp || headerTs) || null,
    });
  }
  return { feedTimestamp: headerTs || null, vehicles };
}

function pickText(ts) {
  const tr = ts?.translation || [];
  return (tr.find((t) => /^es/i.test(t.language || '')) || tr[0])?.text || null;
}

// Alertas oficiales del feed → formato común de alertas.
export function alertsFromFeed(feed, matchRoute, now = new Date()) {
  const headerTs = Number(feed.header?.timestamp || 0) * 1000 || now.getTime();
  const out = [];
  for (const e of feed.entity || []) {
    const a = e.alert;
    if (!a) continue;
    const lineIds = [...new Set((a.informedEntity || []).map((ie) => matchRoute(ie.routeId)).filter(Boolean))];
    if (!lineIds.length) continue;
    const period = (a.activePeriod || [])[0] || {};
    const start = Number(period.start || 0) * 1000 || headerTs;
    const end = Number(period.end || 0) * 1000 || null;
    const effect = a.effect || '';
    const severity = /NO_SERVICE/.test(effect) ? 'suspension' : /REDUCED_SERVICE|DETOUR|SIGNIFICANT_DELAYS|STOP_MOVED/.test(effect) ? 'afectacion' : 'aviso';
    const text = pickText(a.descriptionText) || pickText(a.headerText);
    if (!text) continue;
    out.push({
      id: `mb-rt-${e.id}`,
      lineIds,
      severity,
      title: pickText(a.headerText),
      text,
      segment: null,
      source: { name: 'Metrobús · feed oficial GTFS-RT', url: /^https?:\/\//.test(pickText(a.url) || '') ? pickText(a.url) : null, official: true },
      publishedAt: new Date(start).toISOString(),
      checkedAt: now.toISOString(),
      // Si el feed no da fin, la alerta dura mientras siga apareciendo en el feed (se renueva en cada lectura).
      expiresAt: new Date(end || now.getTime() + 15 * 60 * 1000).toISOString(),
      origin: 'metrobus-gtfsrt',
    });
  }
  return out;
}
