import { useEffect, useRef, useState, useCallback } from 'react';
import type { Catalog, Line, Report, StatusResponse, Vehicle } from './types';
import { cacheGet, cacheSet } from './storage';
import { DEMO } from './router';

// Datos estáticos junto a la app: '/data/…' en la app instalable, './data/…' en la demo publicada.
const DATA = `${import.meta.env.BASE_URL}data`;
export const DEMO_MSG = 'No disponible en la versión demo: necesita el servidor de Monitoreo CDMX.';

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { accept: 'application/json', ...(init?.headers || {}) } });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

// ---------- Catálogo ----------
let catalogPromise: Promise<Catalog> | null = null;
export function loadCatalog() {
  catalogPromise ||= getJson<Catalog>(`${DATA}/catalog.json`).catch((e) => { catalogPromise = null; throw e; });
  return catalogPromise;
}

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const retry = useCallback(() => {
    setError(null);
    loadCatalog().then(setCatalog, (e) => setError(e.message));
  }, []);
  useEffect(retry, [retry]);
  return { catalog, error, retry };
}

const shapeCache = new Map<string, Promise<{ dir: number; path: [number, number][] | null }[]>>();
export function loadShape(line: Line) {
  if (!line.hasShape) return Promise.resolve([]);
  if (!shapeCache.has(line.id)) shapeCache.set(line.id, getJson<{ dir: number; path: [number, number][] | null }[]>(`${DATA}/shapes/${line.id}.json`).catch((e) => { shapeCache.delete(line.id); throw e; }));
  return shapeCache.get(line.id)!;
}

// ---------- Estado de la red ----------
export interface StatusState {
  data: StatusResponse | null;
  fetchedAt: string | null;
  offline: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useStatus(intervalMs = 60_000): StatusState {
  const cached = cacheGet<{ data: StatusResponse; fetchedAt: string }>('status', (v) => {
    const o = v as { data?: StatusResponse; fetchedAt?: string };
    return !!o?.data && typeof o.data.status === 'object' && Array.isArray(o.data.alerts) && Array.isArray(o.data.sources) && !Number.isNaN(Date.parse(o.fetchedAt || '')) && !Number.isNaN(Date.parse(o.data.serverTime || ''));
  });
  const [data, setData] = useState<StatusResponse | null>(cached?.data ?? null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(cached?.fetchedAt ?? null);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (DEMO) { setLoading(false); return; } // sin servidor: no hay avisos que consultar
    if (busy.current) return;
    busy.current = true; setLoading(true);
    try {
      const d = await getJson<StatusResponse>('/api/status');
      // La hora mostrada es la del servidor al generar el estado: si la respuesta viene de la
      // copia guardada (sin conexión), se ve su hora real y no la de ahora.
      const at = d.serverTime;
      setData(d); setFetchedAt(at); setOffline(!navigator.onLine); setError(null);
      cacheSet('status', { data: d, fetchedAt: at });
    } catch (e) {
      setOffline(!navigator.onLine || e instanceof TypeError);
      setError((e as Error).message);
    } finally { busy.current = false; setLoading(false); }
  }, []);

  useEffect(() => {
    refresh();
    const id = setInterval(refresh, intervalMs);
    const onVis = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', refresh);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', refresh); };
  }, [refresh, intervalMs]);

  return { data, fetchedAt, offline, loading, error, refresh };
}

// ---------- Reportes ----------
export function useReports(lineId: string) {
  const [reports, setReports] = useState<Report[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (DEMO) return;
    getJson<{ reports: Report[] }>(`/api/reports?line=${encodeURIComponent(lineId)}`).then((r) => { setReports(r.reports); setError(null); }, (e) => setError(e.message));
  }, [lineId]);
  useEffect(() => { load(); const id = setInterval(load, 60_000); return () => clearInterval(id); }, [load]);
  const submit = async (body: Partial<Report>) => {
    if (DEMO) throw new Error(DEMO_MSG);
    const r = await getJson<{ report: Report }>('/api/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, lineId }) });
    setReports((prev) => [r.report, ...prev]);
  };
  return { reports, error, submit, reload: load };
}

// ---------- GPS Metrobús ----------
export function useVehicles(line: Line | null, enabled: boolean) {
  const [state, setState] = useState<{ live: boolean; configured: boolean; vehicles: Vehicle[]; feedTimestamp: string | null } | null>(null);
  useEffect(() => {
    if (DEMO || !line || line.system !== 'metrobus' || !enabled) { setState(null); return; }
    let stop = false;
    const load = () => getJson<{ live: boolean; configured: boolean; vehicles: Vehicle[]; feedTimestamp: string | null }>(`/api/metrobus/vehicles?line=${line.id}`)
      .then((r) => !stop && setState(r), () => !stop && setState(null));
    load();
    const id = setInterval(load, 30_000);
    return () => { stop = true; clearInterval(id); };
  }, [line, enabled]);
  return state;
}

// ---------- Push ----------
function b64ToUint8(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const pushSupported = () => !DEMO && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function enablePush(lines: string[]) {
  if (!pushSupported()) throw new Error('Este navegador no permite notificaciones push. Instala la app en la pantalla de inicio y vuelve a intentar.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('No se dio permiso para notificaciones. Puedes activarlo en los ajustes del navegador.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await getJson<{ publicKey: string }>('/api/push/key');
  let sub: PushSubscription;
  try {
    sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(publicKey) }));
  } catch (e) {
    throw new Error(`Este dispositivo no pudo registrarse para notificaciones. En Android, revisa que Chrome tenga permiso de notificaciones y que la app esté instalada. (Detalle: ${(e as Error).message})`);
  }
  await getJson('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), lines }) });
  return sub;
}

export async function updatePushLines(lines: string[]) {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await getJson('/api/push/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: sub.toJSON(), lines }) });
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await getJson('/api/push/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
  await sub.unsubscribe();
}

export async function testPush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) throw new Error('Este dispositivo no tiene notificaciones activas.');
  await getJson('/api/push/test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
}
