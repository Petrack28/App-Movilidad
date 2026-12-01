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

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS };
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

export function cacheGet<T>(key: string): T | null {
  try { const r = localStorage.getItem(`monitoreo-cdmx:${key}`); return r ? (JSON.parse(r) as T) : null; } catch { return null; }
}
export function cacheSet(key: string, value: unknown) {
  try { localStorage.setItem(`monitoreo-cdmx:${key}`, JSON.stringify(value)); } catch { /* sin almacenamiento */ }
}
