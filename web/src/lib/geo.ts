// Ubicación del dispositivo, compartida entre el mapa y el registro de recorridos.
// Un solo watchPosition para toda la app (con conteo de quién la está usando), y
// solo se pide permiso cuando la persona toca un botón, nunca al cargar.
import { useEffect, useSyncExternalStore } from 'react';
import { DEMO } from './router';

export interface Fix { lat: number; lon: number; acc: number; at: number }
export type GeoStatus = 'off' | 'waiting' | 'ok' | 'denied' | 'unavailable' | 'unsupported';

interface GeoState { status: GeoStatus; fix: Fix | null; message: string | null }

// En la demo publicada en claude.ai la página no tiene permiso de ubicación.
export const geoSupported = () => !DEMO && typeof navigator !== 'undefined' && 'geolocation' in navigator;
export const GEO_DEMO_MSG = 'Tu ubicación no está disponible en la versión demo. Funciona en la app instalada desde el servidor.';

let state: GeoState = { status: geoSupported() ? 'off' : 'unsupported', fix: null, message: geoSupported() ? null : GEO_DEMO_MSG };
const listeners = new Set<() => void>();
let watchId: number | null = null;
let users = 0;
const set = (s: Partial<GeoState>) => { state = { ...state, ...s }; listeners.forEach((l) => l()); };

function start() {
  if (!geoSupported() || watchId != null) return;
  set({ status: state.fix ? 'ok' : 'waiting', message: null });
  watchId = navigator.geolocation.watchPosition(
    (p) => set({ status: 'ok', message: null, fix: { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: p.timestamp } }),
    (e) => {
      if (e.code === e.PERMISSION_DENIED) { stopWatch(); set({ status: 'denied', message: 'No se dio permiso de ubicación. Puedes activarlo en los ajustes del navegador para este sitio.' }); }
      else set({ status: state.fix ? 'ok' : 'unavailable', message: 'No se pudo obtener tu ubicación. Revisa que el GPS esté encendido.' });
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
  );
}
function stopWatch() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

/** Pide la ubicación mientras el componente que llama la necesite. */
export function useGeolocation(active: boolean) {
  useEffect(() => {
    if (!active) return;
    users++; start();
    return () => { users--; if (users <= 0) { users = 0; stopWatch(); set({ status: state.status === 'denied' ? 'denied' : 'off' }); } };
  }, [active]);
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);
}

/** Distancia en metros (haversine). */
export function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function nearest<T extends { lat: number | null; lon: number | null }>(fix: Fix, items: T[]) {
  let best: { item: T; d: number; index: number } | null = null;
  items.forEach((it, index) => {
    if (it.lat == null || it.lon == null) return;
    const d = distanceM(fix, { lat: it.lat, lon: it.lon });
    if (!best || d < best.d) best = { item: it, d, index };
  });
  return best as { item: T; d: number; index: number } | null;
}

export const fmtDistance = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
