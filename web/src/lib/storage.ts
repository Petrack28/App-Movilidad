// Preferencias de este dispositivo (favoritas, mi parada, tu línea). Todo envuelto en
// try/catch: si el navegador bloquea el almacenamiento, la app funciona igual sin recordarlas.
import { useCallback, useSyncExternalStore } from 'react';

const KEY = 'monitoreo-cdmx:prefs:v1';

export interface Prefs {
  favorites: string[];
  yourLine: string | null; // elegida a mano; si es null se usa la última consultada o Trolebús L1
  lastViewed: string | null;
  dirs: Record<string, number>;
  myStops: Record<string, { dir: number; stopId: string }>;
  notify: boolean;
}

const DEFAULTS: Prefs = { favorites: [], yourLine: null, lastViewed: null, dirs: {}, myStops: {}, notify: false };

let state: Prefs = load();
const listeners = new Set<() => void>();

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Toma solo los campos con el tipo correcto: datos viejos o dañados nunca rompen la app. */
export function sanitizePrefs(v: unknown): Prefs {
  const o = isObj(v) ? v : {};
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  const dirs: Record<string, number> = {};
  if (isObj(o.dirs)) for (const [k, d] of Object.entries(o.dirs)) if (Number.isInteger(d)) dirs[k] = d as number;
  const myStops: Prefs['myStops'] = {};
  if (isObj(o.myStops)) for (const [k, m] of Object.entries(o.myStops)) if (isObj(m) && Number.isInteger(m.dir) && typeof m.stopId === 'string') myStops[k] = { dir: m.dir as number, stopId: m.stopId };
  return {
    favorites: Array.isArray(o.favorites) ? o.favorites.filter((x): x is string => typeof x === 'string') : [],
    yourLine: str(o.yourLine), lastViewed: str(o.lastViewed), dirs, myStops, notify: o.notify === true,
  };
}

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitizePrefs(JSON.parse(raw)) : { ...DEFAULTS };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setPrefs(update: (p: Prefs) => Prefs) {
  state = update(state);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* sin almacenamiento */ }
  listeners.forEach((l) => l());
}

export function usePrefs(): [Prefs, typeof setPrefs] {
  const p = useSyncExternalStore(
    useCallback((cb: () => void) => { listeners.add(cb); return () => listeners.delete(cb); }, []),
    () => state,
  );
  return [p, setPrefs];
}

export const getPrefs = () => state;

export function cacheGet<T>(key: string, valid?: (v: unknown) => boolean): T | null {
  try {
    const r = localStorage.getItem(`monitoreo-cdmx:${key}`);
    const v = r ? JSON.parse(r) : null;
    return v != null && (!valid || valid(v)) ? (v as T) : null;
  } catch { return null; }
}
export function cacheSet(key: string, value: unknown) {
  try { localStorage.setItem(`monitoreo-cdmx:${key}`, JSON.stringify(value)); } catch { /* sin almacenamiento */ }
}
