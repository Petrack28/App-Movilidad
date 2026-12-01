import { useEffect, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
window.addEventListener('popstate', notify);
// La app restaura el scroll por su cuenta; la restauración automática del navegador la contradice.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

export function navigate(to: string, opts: { replace?: boolean } = {}) {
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
  if ((history.state?.idx ?? 0) > 0) history.back(); else navigate('/', { replace: true });
}

export function usePath() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => location.pathname);
}

/** Restaura el scroll guardado cuando se vuelve con "atrás". */
export function useRestoreScroll(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const y = history.state?.scrollY;
    if (typeof y === 'number') requestAnimationFrame(() => window.scrollTo(0, y));
  }, [ready]);
}

export function linkProps(to: string) {
  return {
    href: to,
    onClick: (e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(to);
    },
  };
}
