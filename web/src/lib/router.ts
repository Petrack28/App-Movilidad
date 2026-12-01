import { useEffect, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
window.addEventListener('popstate', notify);

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  if (to === location.pathname + location.search) return;
  // Guardar el scroll de la vista actual para restaurarlo al volver
  history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, '');
  if (opts.replace) history.replaceState({}, '', to); else history.pushState({}, '', to);
  notify();
  window.scrollTo(0, 0);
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
