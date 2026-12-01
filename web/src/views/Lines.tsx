import { useEffect, useMemo, useState } from 'react';
import type { Catalog, System } from '../lib/types';
import { linkProps, useRestoreScroll } from '../lib/router';
import type { StatusState } from '../lib/api';
import { LineBadge, StatusChip, SYS_NAME } from '../components/ui';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
type Filter = System | 'todas';

export default function Lines({ catalog, status }: { catalog: Catalog; status: StatusState }) {
  const params = new URLSearchParams(location.search);
  const ss = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
  const valid = (f: string | null): f is Filter => !!f && ['todas', 'trolebus', 'metrobus', 'metro'].includes(f);
  const fromUrl = params.get('sistema'), saved = ss('lines-filter');
  const initial: Filter = valid(fromUrl) ? fromUrl : valid(saved) ? saved : 'todas';
  const [filter, setFilter] = useState<Filter>(initial);
  const [q, setQ] = useState(() => ss('lines-q') || '');
  useEffect(() => { try { sessionStorage.setItem('lines-filter', filter); sessionStorage.setItem('lines-q', q); } catch { /* */ } }, [filter, q]);
  useEffect(() => {
    const u = new URL(location.href);
    if (filter === 'todas') u.searchParams.delete('sistema'); else u.searchParams.set('sistema', filter);
    history.replaceState(history.state, '', u.pathname + u.search);
  }, [filter]);
  useEffect(() => { document.title = 'Líneas · Monitoreo CDMX'; }, []);
  useRestoreScroll(true);

  const list = useMemo(() => {
    const nq = norm(q.trim());
    return catalog.lines.filter((l) => (filter === 'todas' || l.system === filter) && (!nq
      || norm(`${SYS_NAME[l.system]} linea ${l.short} ${l.longName} ${l.subtitle ?? ''}`).includes(nq)
      || l.directions.some((d) => d.stops.some((s) => norm(s.name).includes(nq)))));
  }, [catalog, filter, q]);

  return (
    <>
      <h1 style={{ margin: '16px 0 10px' }}>Líneas</h1>
      <div className="tabs" role="group" aria-label="Filtrar por sistema">
        {(['todas', 'trolebus', 'metrobus', 'metro'] as const).map((f) => (
          <button key={f} type="button" className="btn" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === 'todas' ? `Todas (${catalog.lines.length})` : `${SYS_NAME[f]} (${catalog.counts[f]})`}
          </button>
        ))}
      </div>
      <label className="visually-hidden" htmlFor="q">Buscar línea o estación</label>
      <input id="q" className="search" type="search" placeholder="Buscar línea o estación (ej. Bellas Artes)" value={q} onChange={(e) => setQ(e.target.value)} style={{ margin: '8px 0 12px' }} />
      <p className="small muted" style={{ marginBottom: 8 }} aria-live="polite">{list.length} línea{list.length === 1 ? '' : 's'}</p>
      {list.length === 0 && <p className="card">No hay líneas ni estaciones que coincidan con “{q}”. <button type="button" className="btn" onClick={() => { setQ(''); setFilter('todas'); }}>Limpiar búsqueda</button></p>}
      <div className="line-list">
        {list.map((l) => (
          <a key={l.id} className={`line-item sys-${l.system}`} {...linkProps(`/linea/${l.id}`)}>
            <LineBadge line={l} />
            <span className="grow">
              <span className="sys-label sys-text" style={{ display: 'block' }}>{SYS_NAME[l.system]}</span>
              <span className="title" style={{ display: 'block' }}>{l.name}</span>
              <span className="desc" style={{ display: 'block' }}>{l.longName}</span>
              <span style={{ display: 'block', marginTop: 4 }}><StatusChip state={status.data?.status[l.id]?.state ?? 'sin-revision'} /></span>
            </span>
          </a>
        ))}
      </div>
    </>
  );
}
