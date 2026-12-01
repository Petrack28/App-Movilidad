import { useEffect, useSyncExternalStore } from 'react';

// Dos modos de navegación con la misma API:
//  - App instalable: rutas reales (/linea/trolebus-1) con history.pushState.
//  - Demo publicada como página de claude.ai: solo pasa un "#nombre" simple
//    (#linea-trolebus-1, #lineas-metro, #acerca), así que se navega por el hash.
export const DEMO = import.meta.env.MODE === 'demo';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

// ---------- Traducción ruta ↔ hash (solo demo) ----------
export function toHash(to: string) {
  const [p, q] = to.split('?');
  const sistema = new URLSearchParams(q).get('sistema');
  if (p === '/' || p === '') return '';
  if (p === '/lineas') return sistema ? `lineas-${sistema}` : 'lineas';
  const m = p.match(/^\/linea\/([\w-]+)$/);
  if (m) return `linea-${m[1]}`;
  return p.replace(/^\//, '').replace(/[^\w-]/g, '-');
}
export function fromHash(hash: string) {
  const h = hash.replace(/^#/, '');
  if (!h) return { path: '/', search: '' };
  const l = h.match(/^lineas(?:-(trolebus|metrobus|metro))?$/);
  if (l) return { path: '/lineas', search: l[1] ? `?sistema=${l[1]}` : '' };
  const d = h.match(/^linea-([\w-]+)$/);
  if (d) return { path: `/linea/${d[1]}`, search: '' };
  return { path: `/${h}`, search: '' };
}

const scrollByHash = new Map<string, number>();
let depth = 0;          // profundidad dentro de la app (demo)
let programmatic = false;

if (DEMO) {
  window.addEventListener('hashchange', () => {
    if (programmatic) { programmatic = false; window.scrollTo(0, 0); }
    else { depth = Math.max(0, depth - 1); const y = scrollByHash.get(location.hash) ?? 0; requestAnimationFrame(() => window.scrollTo(0, y)); }
    notify();
  });
} else {
  window.addEventListener('popstate', notify);
  // La app restaura el scroll por su cuenta; la restauración automática del navegador la contradice.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
}

export const currentPath = () => (DEMO ? fromHash(location.hash).path : location.pathname);
export const currentSearch = () => new URLSearchParams(DEMO ? fromHash(location.hash).search : location.search);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (DEMO) {
    const h = toHash(to);
    if (h === location.hash.replace(/^#/, '')) return;
    scrollByHash.set(location.hash, window.scrollY);
    programmatic = true;
    if (opts.replace) location.replace(`#${h}`); else { depth++; location.hash = h; }
    return;
  }
  if (to === location.pathname + location.search) return;
  // Guardar el scroll de la vista actual para restaurarlo al volver
  history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, '');
  // idx = profundidad dentro de la app; permite saber si "Atrás" sigue en la app o saldría de ella.
  const idx = (history.state?.idx ?? 0) + (opts.replace ? 0 : 1);
  if (opts.replace) history.replaceState({ idx }, '', to); else history.pushState({ idx }, '', to);
  notify();
  window.scrollTo(0, 0);
}

/** Atrás dentro de la app; si se entró directo a esta pantalla (enlace o notificación), va al inicio. */
export function goBack() {
  const inside = DEMO ? depth > 0 : (history.state?.idx ?? 0) > 0;
  if (inside) history.back(); else navigate('/', { replace: true });
}

/** Cambia el filtro de la URL sin crear una entrada nueva en el historial. */
export function replaceSearch(path: string, search: string) {
  if (DEMO) { const h = toHash(path + search); if (h !== location.hash.replace(/^#/, '')) { programmatic = true; location.replace(`#${h}`); } return; }
  history.replaceState(history.state, '', path + search);
}

export function usePath() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, currentPath);
}

/** Restaura el scroll guardado cuando se vuelve con "atrás" (en la demo lo hace el hashchange). */
export function useRestoreScroll(ready: boolean) {
  useEffect(() => {
    if (!ready || DEMO) return;
    const y = history.state?.scrollY;
    if (typeof y === 'number') requestAnimationFrame(() => window.scrollTo(0, y));
  }, [ready]);
}

export function linkProps(to: string) {
  return {
    href: DEMO ? `#${toHash(to)}` : to,
    onClick: (e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(to);
    },
  };
}
