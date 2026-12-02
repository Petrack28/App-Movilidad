// Copia de seguridad de los recorridos fuera del dispositivo.
//  - App instalada: servidor de Monitoreo CDMX (/api/trips), identificado por un id
//    aleatorio de este dispositivo (no se pide cuenta ni datos personales).
//  - Demo en claude.ai: base de datos privada de la página (solo la persona dueña la lee).
// Si nada de eso está disponible, los recorridos quedan solo en el dispositivo.
import { DEMO } from './router';
import { mergeRemote, setSyncer, type Trip } from './trips';

export type SyncMode = 'server' | 'page-db' | 'local';
let mode: SyncMode = 'local';
export const syncMode = () => mode;

function deviceId() {
  const k = 'monitoreo-cdmx:device-id';
  try {
    let id = localStorage.getItem(k);
    if (!id) { id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; localStorage.setItem(k, id); }
    return id;
  } catch { return null; }
}

async function json<T>(url: string, init?: RequestInit) {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers || {}) } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

type Claude = { use: (name: string) => Promise<any> };

export async function initTripSync(localTrips: () => Trip[]) {
  if (DEMO) {
    const claude = (window as unknown as { claude?: Claude }).claude;
    const [db, user] = await Promise.all([claude?.use('db').catch(() => null), claude?.use('user').catch(() => null)]);
    // Solo la persona dueña de la página escribe en su base de datos; cualquier otra persona guarda local.
    if (!db || !(await user?.isOwner?.().catch(() => false))) return;
    const col = db.collection('trips');
    try {
      const snap = await col.get();
      const remote = snap.docs.filter((d: any) => d.exists).map((d: any) => d.data() as Trip);
      mergeRemote(remote);
      const ids = new Set(remote.map((t: Trip) => t.id));
      for (const t of localTrips()) if (!ids.has(t.id)) await col.doc(t.id).set(t as unknown as Record<string, unknown>).catch(() => {});
      mode = 'page-db';
      setSyncer({
        save: (t) => col.doc(t.id).set(t as unknown as Record<string, unknown>),
        remove: (id) => col.doc(id).delete(),
      });
    } catch { /* sin permiso de escritura (no es la persona dueña): solo local */ }
    return;
  }
  const dev = deviceId();
  if (!dev) return;
  try {
    const { trips } = await json<{ trips: Trip[] }>(`/api/trips?device=${encodeURIComponent(dev)}`);
    mergeRemote(trips);
    const byId = new Map(trips.map((t) => [t.id, t]));
    for (const t of localTrips()) {
      const r = byId.get(t.id);
      if (!r || r.updatedAt < t.updatedAt) await json('/api/trips', { method: 'POST', body: JSON.stringify({ deviceId: dev, trip: t }) }).catch(() => {});
    }
    mode = 'server';
    setSyncer({
      save: (t) => json('/api/trips', { method: 'POST', body: JSON.stringify({ deviceId: dev, trip: t }) }).then(() => {}),
      remove: (id) => json('/api/trips/delete', { method: 'POST', body: JSON.stringify({ deviceId: dev, id }) }).then(() => {}),
    });
  } catch { /* servidor no disponible: solo local, se reintenta en la próxima apertura */ }
}
