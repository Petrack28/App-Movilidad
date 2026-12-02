import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { estimate, fmtHeadway } from '../lib/schedule';
import type { Catalog, Line } from '../lib/types';
import { usePrefs, setPrefs, getPrefs } from '../lib/storage';
import { useReports, useVehicles, updatePushLines, type StatusState } from '../lib/api';
import { navigate } from '../lib/router';
import { fmtGtfsDate, fmtTime, minutes } from '../lib/time';
import { Icon, LineBadge, SYS_NAME, Ext, fullName } from '../components/ui';
import { EstimateCard, LineStatusSection, LinksRow, ReportsSection, OFFICIAL } from '../components/LineParts';
import TripPanel from '../components/TripPanel';
import { activeTrip, useTrips } from '../lib/trips';
import { fmtDistance, geoSupported, GEO_DEMO_MSG, nearest, useGeolocation } from '../lib/geo';

const MapView = lazy(() => import('../components/MapView'));

export function useLineSelection(line: Line) {
  const [prefs] = usePrefs();
  const dirs = line.directions.map((d) => d.dir);
  const dir = dirs.includes(prefs.dirs[line.id]) ? prefs.dirs[line.id] : (dirs[0] ?? 0);
  const d = line.directions.find((x) => x.dir === dir) || null;
  const mine = prefs.myStops[line.id];
  const stop = d && mine && mine.dir === dir ? d.stops.find((s) => s.id === mine.stopId) ?? null : null;

  const setDir = (nd: number) => setPrefs((p) => {
    // Conserva "mi parada" al cambiar de sentido si existe una parada con el mismo nombre
    const cur = p.myStops[line.id];
    let myStops = p.myStops;
    if (cur && cur.dir !== nd) {
      const oldName = line.directions.find((x) => x.dir === cur.dir)?.stops.find((s) => s.id === cur.stopId)?.name;
      const match = line.directions.find((x) => x.dir === nd)?.stops.find((s) => s.name === oldName);
      myStops = { ...p.myStops, [line.id]: match ? { dir: nd, stopId: match.id } : cur };
    }
    return { ...p, dirs: { ...p.dirs, [line.id]: nd }, myStops };
  });
  const pickStop = (stopId: string) => setPrefs((p) => ({ ...p, myStops: { ...p.myStops, [line.id]: { dir, stopId } } }));
  return { dir, d, stop, setDir, pickStop };
}

export function DirectionToggle({ line, dir, setDir }: { line: Line; dir: number; setDir: (d: number) => void }) {
  if (line.directions.length < 2) {
    const d = line.directions[0];
    if (!d) return null;
    return <p className="small muted">{d.from === d.to ? `Circuito: sale de ${d.from} y regresa a ${d.to}.` : `Recorrido en un solo sentido: ${d.from} → ${d.to}.`}</p>;
  }
  return (
    <div className="seg" role="group" aria-label="Sentido">
      {line.directions.map((d) => (
        <button key={d.dir} type="button" className="btn" aria-pressed={d.dir === dir} onClick={() => setDir(d.dir)}>
          <small>Hacia </small>{d.to}
        </button>
      ))}
    </div>
  );
}

export default function LineDetail({ catalog, line, status }: { catalog: Catalog; line: Line; status: StatusState }) {
  const [prefs] = usePrefs();
  const { dir, d, stop, setDir, pickStop: rawPick } = useLineSelection(line);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 6000); return () => clearTimeout(t); }, [toast]);
  const pickStop = (stopId: string) => {
    rawPick(stopId);
    const s = d?.stops.find((x) => x.id === stopId);
    if (!s) return;
    const e = estimate(line, dir, s);
    setToast(`${s.name} es tu parada${e.kind === 'in-service' ? ` · pasa ${fmtHeadway(e.minH, e.maxH)} (programado)` : e.kind === 'out-of-service' ? ' · fuera del horario programado' : ''}`);
  };
  const reports = useReports(line.id);
  const vehicles = useVehicles(line, Boolean(status.data?.metrobusLive.configured));
  const idx = catalog.lines.findIndex((l) => l.id === line.id);
  const prev = catalog.lines[(idx - 1 + catalog.lines.length) % catalog.lines.length];
  const next = catalog.lines[(idx + 1) % catalog.lines.length];
  const fav = prefs.favorites.includes(line.id);
  const isYourLine = (prefs.yourLine ?? null) === line.id;

  useEffect(() => { setPrefs((p) => (p.lastViewed === line.id ? p : { ...p, lastViewed: line.id })); }, [line.id]);
  useEffect(() => { document.title = `${fullName(line)} · Monitoreo CDMX`; }, [line]);

  const toggleFav = () => {
    setPrefs((p) => ({ ...p, favorites: fav ? p.favorites.filter((x) => x !== line.id) : [...p.favorites, line.id] }));
    const p = getPrefs();
    if (p.notify) updatePushLines(pushLines()).catch(() => {});
  };

  const vehiclesForDir = useMemo(() => vehicles?.live ? vehicles.vehicles : null, [vehicles]);

  // Mi ubicación (solo si la persona la activa) y recorrido en curso en esta línea
  const [showMe, setShowMe] = useState(false);
  const [centerTick, setCenterTick] = useState(0);
  const [geoNote, setGeoNote] = useState<string | null>(null);
  const geo = useGeolocation(showMe);
  const me = geo.status === 'ok' ? geo.fix : null;
  const near = me && d ? nearest(me, d.stops) : null;
  const tripList = useTrips();
  const trip = activeTrip(tripList);
  const tripHere = trip && trip.lineId === line.id ? trip : null;
  useEffect(() => { if (tripHere && tripHere.dir !== dir) setDir(tripHere.dir); /* el recorrido manda el sentido */ }, [tripHere?.id]);
  const passed = new Map((tripHere && tripHere.dir === dir ? tripHere.events : []).map((e) => [e.stopId, e]));
  const toggleMe = () => {
    if (!geoSupported()) { setGeoNote(GEO_DEMO_MSG); return; }
    setGeoNote(null);
    if (!showMe) { setShowMe(true); setCenterTick((n) => n + 1); } else setShowMe(false);
  };
  const live = Boolean(vehicles?.live);

  return (
    <div className={`sys-${line.system}`} style={{ ['--line-color' as string]: `#${line.color}` }}>
      <nav className="detail-nav" aria-label="Cambiar de línea">
        <button type="button" className="btn icon" onClick={() => navigate(`/linea/${prev.id}`, { replace: true })} aria-label={`Línea anterior: ${fullName(prev)}`}><Icon name="prev" /></button>
        <label className="visually-hidden" htmlFor="line-select">Ir a otra línea</label>
        <select id="line-select" value={line.id} onChange={(e) => navigate(`/linea/${e.target.value}`, { replace: true })}>
          {(['trolebus', 'metrobus', 'metro'] as const).map((s) => (
            <optgroup key={s} label={SYS_NAME[s]}>
              {catalog.lines.filter((l) => l.system === s).map((l) => <option key={l.id} value={l.id}>{SYS_NAME[s]} {l.name} · {l.longName}</option>)}
            </optgroup>
          ))}
        </select>
        <button type="button" className="btn icon" onClick={() => navigate(`/linea/${next.id}`, { replace: true })} aria-label={`Línea siguiente: ${fullName(next)}`}><Icon name="next" /></button>
      </nav>

      <header className="card sys-stripe" style={{ marginTop: 12 }}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <LineBadge line={line} />
          <div className="grow">
            <div className="sys-label sys-text">{SYS_NAME[line.system]}</div>
            <h1>{line.name}: {line.longName}</h1>
            {line.subtitle && <p className="small muted">{line.subtitle}</p>}
          </div>
          <button type="button" className="btn icon ghost" aria-pressed={fav} onClick={toggleFav} aria-label={fav ? 'Quitar de favoritas' : 'Agregar a favoritas'} title={fav ? 'Quitar de favoritas' : 'Agregar a favoritas'}>
            <Icon name={fav ? 'star-fill' : 'star'} />
          </button>
        </div>
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button type="button" className="btn" disabled={isYourLine} onClick={() => setPrefs((p) => ({ ...p, yourLine: line.id }))}>
            {isYourLine ? 'Es tu línea en el inicio' : 'Mostrar en el inicio'}
          </button>
        </div>
      </header>

      <LineStatusSection line={line} status={status.data} fetchedAt={status.fetchedAt} offline={status.offline} />

      <section className="section" aria-labelledby="sentido-h">
        <h2 id="sentido-h">Sentido</h2>
        <DirectionToggle line={line} dir={dir} setDir={setDir} />
      </section>

      <section className="section" aria-labelledby="est-h">
        <h2 id="est-h" className="visually-hidden">Estimación de paso</h2>
        <EstimateCard line={line} dir={dir} stop={stop} catalog={catalog} />
      </section>

      <section className="section" aria-labelledby="trip-h">
        <h2 id="trip-h" className="visually-hidden">Registro de recorrido</h2>
        <TripPanel line={line} dir={dir} stop={stop} catalog={catalog} onMessage={setToast} />
      </section>

      {line.hasMap && (
        <section className="section" aria-labelledby="mapa-h">
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <h2 id="mapa-h" className="grow">Mapa</h2>
            {line.system === 'metrobus' && (live
              ? <span className="chip live">GPS oficial Metrobús en vivo · {vehicles?.vehicles.length ?? 0} unidad{vehicles?.vehicles.length === 1 ? '' : 'es'}{vehicles?.feedTimestamp ? ` · ${fmtTime(vehicles.feedTimestamp)}` : ''}</span>
              : <span className="chip est">{status.data?.metrobusLive.configured
                ? `GPS de Metrobús sin datos recientes${status.data.metrobusLive.feedTimestamp ? ` (último a las ${fmtTime(status.data.metrobusLive.feedTimestamp)})` : ''}`
                : 'GPS de Metrobús aún no conectado'}</span>)}
          </div>
          <div className="btn-row" style={{ marginBottom: 8 }}>
            <button type="button" className="btn" aria-pressed={showMe} onClick={toggleMe}><Icon name="locate" />{showMe ? 'Ocultar mi ubicación' : 'Mostrar mi ubicación'}</button>
            {me && <button type="button" className="btn" onClick={() => setCenterTick((n) => n + 1)}>Centrar en mí</button>}
          </div>
          {geoNote && <p className="small" role="status" style={{ marginBottom: 8 }}>{geoNote}</p>}
          {showMe && geo.status === 'waiting' && <p className="small muted" role="status" style={{ marginBottom: 8 }}>Buscando tu ubicación…</p>}
          {showMe && geo.message && <p className="small" role="status" style={{ marginBottom: 8 }}>{geo.message}</p>}
          {near && <p className="small" style={{ marginBottom: 8 }}>Parada más cercana en este sentido: <strong>{near.item.name}</strong>, a {fmtDistance(near.d)}.{near.item.id !== stop?.id && near.item.status !== 'pending' && <> <button type="button" className="btn" style={{ marginTop: 6 }} onClick={() => pickStop(near.item.id)}>Hacerla mi parada</button></>}</p>}
          <Suspense fallback={<div className="map skeleton" />}>
            <MapView line={line} dir={dir} myStopId={stop?.id ?? null} onPickStop={pickStop} vehicles={vehiclesForDir} me={me} centerOnMe={centerTick} passedStopIds={[...passed.keys()]} />
          </Suspense>
        </section>
      )}

      <section className="section" aria-labelledby="links-h">
        <h2 id="links-h" className="visually-hidden">Enlaces</h2>
        <LinksRow line={line} dir={dir} stop={stop} />
      </section>

      {d && (
        <section className="section" aria-labelledby="paradas-h">
          <h2 id="paradas-h">Paradas hacia {d.to} <span className="muted small">({d.stops.length})</span></h2>
          {d.variants > 1 && <p className="small muted" style={{ marginBottom: 8 }}>El GTFS registra {d.variants} servicios distintos en este sentido (ramales o servicios parciales). Se muestra el recorrido entre las terminales de la línea.</p>}
          <p className="small muted" style={{ marginBottom: 8 }}>Toca una parada para elegirla como mi parada.</p>
          <ol className="stops">
            {d.stops.map((s, i) => {
              const terminal = i === 0 || i === d.stops.length - 1;
              const mine = s.id === stop?.id;
              const pending = s.status === 'pending';
              return (
                <li key={s.id}>
                  <button type="button" className={`stop-btn${terminal ? ' terminal' : ''}${mine ? ' mine' : ''}${pending ? ' pending' : ''}`} onClick={() => !pending && pickStop(s.id)} aria-disabled={pending} aria-current={mine ? 'true' : undefined}>
                    <span className="stop-dot" aria-hidden="true"><span /></span>
                    <span className="stop-name">
                      {s.name}
                      {mine && <strong> · mi parada</strong>}
                      {pending && <span className="small"> · Aún no abre</span>}
                      {s.note && !pending && <span className="small muted" style={{ display: 'block' }}>{s.note}</span>}
                    </span>
                    {s.a11y && <span className="small muted" title="Accesible en silla de ruedas (GTFS)">♿<span className="visually-hidden">Accesible</span></span>}
                    {passed.has(s.id)
                      ? <span className="stop-meta passed">✓ {fmtTime(passed.get(s.id)!.at)}<span className="visually-hidden"> registrada</span></span>
                      : s.t != null && i > 0 && <span className="stop-meta">{minutes(s.t)}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
          {d.stops.some((s) => s.t != null) && <p className="small muted" style={{ marginTop: 6 }}>Los minutos son el tiempo programado desde {d.from}, no tiempo real.</p>}
        </section>
      )}
      {!d && <p className="section card">Esta línea no tiene lista de paradas publicada.</p>}

      {toast && <div className="toast" role="status">{toast}</div>}

      <ReportsSection line={line} dir={dir} stop={stop} reports={reports.reports} error={reports.error} submit={reports.submit} />

      <section className="section" aria-labelledby="notas-h">
        <h2 id="notas-h">Notas y fuentes</h2>
        <div className="card stack small">
          {line.notes.map((n, i) => (
            <p key={i}>{n.text} <span className="muted">Fuente: {n.sources.map((s, j) => {
              const src = catalog.sources[s];
              return <span key={s}>{j ? '; ' : ''}{src?.url ? <Ext href={src.url}>{src.name}</Ext> : src?.name ?? s}</span>;
            })}.</span></p>
          ))}
          <p>Paradas, orden, trazo y horarios: <Ext href={catalog.sources.gtfs.url!}>{catalog.sources.gtfs.name}</Ext>{line.source === 'override' ? ' (esta línea no está en el GTFS; ver notas)' : ''}. Archivos del {catalog.sources.gtfs.filesDated ? fmtGtfsDate(catalog.sources.gtfs.filesDated.replace(/-/g, '')) : '—'}.</p>
          <p>Para decisiones importantes consulta los canales oficiales: {OFFICIAL[line.system].map((o, i) => <span key={o.url}>{i ? ' · ' : ''}<Ext href={o.url}>{o.name}</Ext></span>)}.</p>
        </div>
      </section>
    </div>
  );
}

export function pushLines() {
  const p = getPrefs();
  return [...new Set([...p.favorites, p.yourLine ?? p.lastViewed ?? 'trolebus-1'])];
}
