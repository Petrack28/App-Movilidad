// Ubicación del dispositivo en tiempo real, compartida por toda la app (mapas y recorridos).
//
// Comportamiento tipo Google Maps:
//  - La persona la activa una vez (botón de ubicación del mapa o Ajustes). La preferencia se
//    recuerda y, al volver a abrir la app, se enciende sola SI el permiso ya está concedido
//    (nunca se muestra el aviso de permiso al cargar).
//  - Un solo watchPosition para toda la app; se pausa cuando la app pasa a segundo plano y se
//    reanuda al volver (ahorra batería).
//  - El registro de recorridos puede pedirla mientras dura el recorrido aunque la preferencia
//    esté apagada (conteo de quién la usa).
import { useEffect, useSyncExternalStore } from 'react';
import { DEMO } from './router';

export interface Fix { lat: number; lon: number; acc: number; at: number; heading: number | null; speed: number | null }
export type GeoStatus = 'off' | 'waiting' | 'ok' | 'denied' | 'unavailable' | 'unsupported';
interface GeoState { status: GeoStatus; fix: Fix | null; message: string | null; enabled: boolean }

// En la demo publicada en claude.ai la página no tiene permiso de ubicación.
export const geoSupported = () => !DEMO && typeof navigator !== 'undefined' && 'geolocation' in navigator;
export const GEO_DEMO_MSG = 'Tu ubicación no está disponible en la versión demo. Funciona en la app instalada desde el servidor.';
/** Una lectura más vieja que esto se muestra como desactualizada (punto gris). */
export const STALE_MS = 30_000;

const PREF_KEY = 'monitoreo-cdmx:location-on';
const readPref = () => { try { return localStorage.getItem(PREF_KEY) === '1'; } catch { return false; } };
const writePref = (on: boolean) => { try { localStorage.setItem(PREF_KEY, on ? '1' : '0'); } catch { /* sin almacenamiento */ } };

let state: GeoState = {
  status: geoSupported() ? 'off' : 'unsupported',
  fix: null,
  message: geoSupported() ? null : GEO_DEMO_MSG,
  enabled: geoSupported() && readPref(),
};
const listeners = new Set<() => void>();
let watchId: number | null = null;
let users = 0;
const set = (s: Partial<GeoState>) => { state = { ...state, ...s }; listeners.forEach((l) => l()); };
const wanted = () => (state.enabled || users > 0) && state.status !== 'denied';
const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

function startWatch() {
  if (!geoSupported() || watchId != null) return;
  set({ status: state.fix ? 'ok' : 'waiting', message: null });
  watchId = navigator.geolocation.watchPosition(
    (p) => set({
      status: 'ok', message: null,
      fix: { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, at: p.timestamp || Date.now(),
        heading: Number.isFinite(p.coords.heading as number) ? p.coords.heading : null,
        speed: Number.isFinite(p.coords.speed as number) ? p.coords.speed : null },
    }),
    (e) => {
      if (e.code === 1 /* PERMISSION_DENIED */) {
        stopWatch();
        set({ status: 'denied', enabled: false, message: 'No se dio permiso de ubicación. Puedes activarlo en los ajustes del navegador para este sitio.' });
        writePref(false);
      } else set({ status: state.fix ? 'ok' : 'unavailable', message: 'No se pudo obtener tu ubicación. Revisa que el GPS esté encendido.' });
    },
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 },
  );
}
function stopWatch() {
  if (watchId != null && geoSupported()) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}
function reconcile() {
  if (wanted() && visible()) startWatch();
  else { stopWatch(); if (!wanted() && state.status !== 'denied' && state.status !== 'unsupported') set({ status: 'off', fix: null }); }
}

if (geoSupported() && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', reconcile);
  // Autoarranque sin aviso: solo si la persona la dejó activada y el permiso ya está concedido.
  if (state.enabled) {
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (perms?.query) {
      perms.query({ name: 'geolocation' as PermissionName }).then((p) => {
        if (p.state === 'granted') reconcile();
        else if (p.state === 'denied') { set({ status: 'denied', enabled: false }); writePref(false); }
        // 'prompt': esperar a que la persona toque el botón de ubicación
      }, () => reconcile());
    } else reconcile();
  }
}

/** Enciende o apaga "mostrar siempre mi ubicación" (se recuerda). Llamar desde un toque. */
export function setLocationEnabled(on: boolean) {
  if (!geoSupported()) { set({ message: GEO_DEMO_MSG }); return; }
  writePref(on);
  if (on && state.status === 'denied') set({ status: 'off', message: null }); // reintentar: el navegador decide
  set({ enabled: on });
  reconcile();
}

/** Estado de la ubicación. `need` = este componente la necesita aunque la preferencia esté apagada. */
export function useGeolocation(need = false) {
  useEffect(() => {
    if (!need) return;
    users++; reconcile();
    return () => { users = Math.max(0, users - 1); reconcile(); };
  }, [need]);
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);
}

export const isStale = (fix: Fix | null, now = Date.now()) => !fix || now - fix.at > STALE_MS;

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

/** Distancia legible; el espacio antes de la unidad no se rompe de renglón. */
export const fmtDistance = (m: number) => (m < 15 ? 'menos de 15\u00a0m' : m < 1000 ? `${Math.round(m / 10) * 10}\u00a0m` : `${(m / 1000).toFixed(1)}\u00a0km`);

/** Solo para pruebas. */
export const __geoState = () => state;
