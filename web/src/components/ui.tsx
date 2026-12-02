import type { ReactNode } from 'react';
import type { Line, LineState, System } from '../lib/types';

export const SYS_NAME: Record<System, string> = { trolebus: 'Trolebús', metrobus: 'Metrobús', metro: 'Metro' };

export const STATE_LABEL: Record<LineState, string> = {
  suspension: 'Sin servicio o suspensión',
  avisos: 'Con avisos',
  'sin-avisos': 'Sin avisos localizados',
  'sin-revision': 'Sin revisión automática',
};

export function StatusChip({ state, small }: { state: LineState; small?: boolean }) {
  return (
    <span className={`chip st-${state}${small ? ' small' : ''}`}>
      <span className="dot" aria-hidden="true" />
      {STATE_LABEL[state]}
    </span>
  );
}

export function LineBadge({ line, size }: { line: Line; size?: 'sm' }) {
  return (
    <span className={`badge${size ? ` ${size}` : ''}`} style={{ background: `#${line.color}`, color: `#${line.textColor}` }} aria-hidden="true">
      {line.short}
    </span>
  );
}

export function fullName(line: Line) {
  return `${SYS_NAME[line.system]} ${line.name}`;
}

export function Ext({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}<span className="visually-hidden"> (abre en otra pestaña)</span></a>;
}

export function Icon({ name, size = 22 }: { name: 'home' | 'list' | 'info' | 'star' | 'star-fill' | 'bell' | 'bell-off' | 'refresh' | 'back' | 'prev' | 'next' | 'map' | 'swap' | 'locate' | 'route'; size?: number }) {
  const p: Record<string, ReactNode> = {
    home: <path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
    list: <path d="M4 6h16M4 12h16M4 18h16" />,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
    star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z" />,
    'star-fill': <path fill="currentColor" d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z" />,
    bell: <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />,
    'bell-off': <path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8M10 20a2 2 0 0 0 4 0M4 4l16 16" />,
    refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />,
    back: <path d="M15 5 8 12l7 7" />,
    prev: <path d="M15 5 8 12l7 7" />,
    next: <path d="m9 5 7 7-7 7" />,
    map: <path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14" />,
    swap: <path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3" />,
    locate: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
    route: <><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="6" r="2.5" /><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" /></>,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p[name]}
    </svg>
  );
}
