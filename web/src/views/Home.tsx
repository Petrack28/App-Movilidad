import { lazy, Suspense, useEffect } from 'react';
import type { Catalog, Line, System } from '../lib/types';
import { usePrefs } from '../lib/storage';
import { linkProps } from '../lib/router';
import type { StatusState } from '../lib/api';
import { fmtTime } from '../lib/time';
import { LineBadge, StatusChip, SYS_NAME, fullName } from '../components/ui';
import { EstimateCard } from '../components/LineParts';
import { DirectionToggle, useLineSelection } from './LineDetail';
import { LocationStatus, useLocate } from '../components/LocationStatus';

const MapView = lazy(() => import('../components/MapView'));

function YourLine({ catalog, line, status, chosen }: { catalog: Catalog; line: Line; status: StatusState; chosen: boolean }) {
  const { dir, stop, setDir, pickStop } = useLineSelection(line);
  const loc = useLocate();
  const st = status.data?.status[line.id]?.state ?? 'sin-revision';
  const nAlerts = (status.data?.alerts ?? []).filter((a) => a.lineIds.includes(line.id)).length;
  return (
    <section aria-labelledby="tu-linea-h" className={`sys-${line.system}`} style={{ ['--line-color' as string]: `#${line.color}` }}>
      <div className="row wrap" style={{ margin: '16px 0 8px' }}>
        <h2 id="tu-linea-h" className="grow">Tu línea</h2>
        <span className="small muted">{chosen ? 'Elegida por ti' : 'La última que consultaste'}</span>
      </div>
      <div className="card stack sys-stripe">
        <a {...linkProps(`/linea/${line.id}`)} className="row" style={{ textDecoration: 'none', color: 'inherit', alignItems: 'flex-start', minHeight: 48 }}>
          <LineBadge line={line} />
          <span className="grow">
            <span className="sys-label sys-text" style={{ display: 'block' }}>{SYS_NAME[line.system]}</span>
            <strong style={{ display: 'block', fontSize: '1.1rem', overflowWrap: 'anywhere' }}>{line.name}: {line.longName}</strong>
          </span>
        </a>
        <div className="row wrap">
          <StatusChip state={st} />
          {nAlerts > 0 && <span className="small">{nAlerts} aviso{nAlerts > 1 ? 's' : ''} vigente{nAlerts > 1 ? 's' : ''}</span>}
        </div>
        <DirectionToggle line={line} dir={dir} setDir={setDir} />
        {line.hasMap && (
          <Suspense fallback={<div className="map small skeleton" />}>
            <MapView line={line} dir={dir} myStopId={stop?.id ?? null} onPickStop={pickStop} small me={loc.me} locating={loc.geo.enabled} onLocate={loc.onLocate} />
          </Suspense>
        )}
        {line.hasMap && <LocationStatus geo={loc.geo} note={loc.note} />}
        <EstimateCard line={line} dir={dir} stop={stop} catalog={catalog} compact />
        <a className="btn primary" {...linkProps(`/linea/${line.id}`)}>Ver avisos, paradas y reportes</a>
      </div>
    </section>
  );
}

export default function Home({ catalog, status }: { catalog: Catalog; status: StatusState }) {
  const [prefs] = usePrefs();
  const yourId = prefs.yourLine ?? prefs.lastViewed ?? 'trolebus-1';
  const your = catalog.lines.find((l) => l.id === yourId) ?? catalog.lines.find((l) => l.id === 'trolebus-1')!;
  const favs = prefs.favorites.map((id) => catalog.lines.find((l) => l.id === id)).filter((l): l is Line => Boolean(l) && l!.id !== your.id);
  useEffect(() => { document.title = 'Monitoreo CDMX'; }, []);

  const summary = (s: System) => {
    const ls = catalog.lines.filter((l) => l.system === s);
    const states = ls.map((l) => status.data?.status[l.id]?.state ?? 'sin-revision');
    return { n: ls.length, susp: states.filter((x) => x === 'suspension').length, avisos: states.filter((x) => x === 'avisos').length, revisado: states.some((x) => x === 'sin-avisos') };
  };

  return (
    <>
      <YourLine catalog={catalog} line={your} status={status} chosen={Boolean(prefs.yourLine)} />

      <section className="section" aria-labelledby="red-h">
        <div className="row wrap" style={{ marginBottom: 8 }}>
          <h2 id="red-h" className="grow">La red hoy</h2>
          {status.fetchedAt && <span className="small muted">{fmtTime(status.fetchedAt)}</span>}
        </div>
        <div className="sys-grid">
          {(['trolebus', 'metrobus', 'metro'] as const).map((s) => {
            const x = summary(s);
            return (
              <a key={s} className={`sys-card sys-${s}`} {...linkProps(`/lineas?sistema=${s}`)}>
                <strong>{SYS_NAME[s]}</strong>
                <span className="n">{x.n} líneas</span>
                <span className="n" style={{ display: 'block' }}>
                  {x.susp ? `${x.susp} sin servicio · ` : ''}{x.avisos ? `${x.avisos} con avisos` : x.susp ? '' : x.revisado ? 'Sin avisos localizados' : 'Sin revisión automática'}
                </span>
              </a>
            );
          })}
        </div>
      </section>

      {favs.length > 0 && (
        <section className="section" aria-labelledby="fav-h">
          <h2 id="fav-h">Favoritas</h2>
          <div className="line-list">
            {favs.map((l) => (
              <a key={l.id} className="line-item" {...linkProps(`/linea/${l.id}`)}>
                <LineBadge line={l} />
                <span className="grow">
                  <span className="title" style={{ display: 'block' }}>{fullName(l)}</span>
                  <span className="desc" style={{ display: 'block' }}>{l.longName}</span>
                </span>
                <StatusChip state={status.data?.status[l.id]?.state ?? 'sin-revision'} />
              </a>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
