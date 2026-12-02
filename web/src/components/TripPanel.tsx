import { useEffect, useState } from 'react';
import type { Line, Stop } from '../lib/types';
import { activeTrip, boardTrip, cancelTrip, finishTrip, isForgotten, lastActivity, markStop, startTrip, useTrips } from '../lib/trips';
import { useRef } from 'react';
import { distanceM, fmtDistance, geoSupported, GEO_DEMO_MSG, useGeolocation } from '../lib/geo';
import { fmtTime, minutes } from '../lib/time';
import { linkProps } from '../lib/router';
import { fullName } from './ui';
import type { Catalog } from '../lib/types';

export { useNow } from '../lib/useNow';
import { useNow } from '../lib/useNow';
const elapsed = (from: string, now: number) => minutes(Math.max(0, (now - new Date(from).getTime()) / 1000));

// Radio para dar por pasada una parada con la ubicación; con precisión peor que MAX_ACC no se marca.
const PASS_RADIUS_M = 60;
const MAX_ACC_M = 80;
const LOOKAHEAD = 6;

export default function TripPanel({ line, dir, stop, catalog, onMessage }: { line: Line; dir: number; stop: Stop | null; catalog: Catalog; onMessage: (m: string) => void }) {
  const list = useTrips();
  const trip = activeTrip(list);
  const here = trip && trip.lineId === line.id ? trip : null;
  const [auto, setAuto] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const geo = useGeolocation(Boolean(here && here.status === 'riding' && auto));
  const now = useNow(1000);
  const d = line.directions.find((x) => x.dir === (here ? here.dir : dir));

  // Marca automática con la ubicación: la primera de las siguientes paradas a menos de 60 m.
  useEffect(() => {
    if (!here || here.status !== 'riding' || !auto || !geo.fix || !d) return;
    if (geo.fix.acc > MAX_ACC_M) return;
    const lastSeq = here.events.at(-1)?.seq ?? here.originSeq;
    const next = d.stops.slice(lastSeq + 1, lastSeq + 1 + LOOKAHEAD);
    const hit = next.find((s) => s.lat != null && s.lon != null && distanceM(geo.fix!, { lat: s.lat!, lon: s.lon! }) <= PASS_RADIUS_M);
    if (hit && markStop(line, hit, 'gps')) onMessage(`Paso registrado: ${hit.name} (${fmtTime(Date.now())})`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.fix?.at, auto, here?.id, here?.events.length]);

  // Un segundo toque en menos de 1.2 s se ignora (doble toque accidental, o botón que cambia bajo el dedo).
  const lastTap = useRef(0);
  const act = (fn: () => void) => {
    if (Date.now() - lastTap.current < 1200) return;
    lastTap.current = Date.now();
    try { fn(); } catch (e) { onMessage((e as Error).message); }
  };

  if (trip && !here) {
    const other = catalog.lines.find((l) => l.id === trip.lineId);
    return (
      <div className="card stack">
        <h3>Registrar mi recorrido</h3>
        <p className="small">Tienes un recorrido en curso en {other ? fullName(other) : 'otra línea'}.</p>
        <a className="btn" {...linkProps(`/linea/${trip.lineId}`)}>Ir al recorrido en curso</a>
      </div>
    );
  }

  if (!here) {
    const pending = stop?.status === 'pending';
    return (
      <div className="card stack">
        <h3>Registrar mi recorrido</h3>
        <p className="small muted">Guarda cuánto esperas y cuánto tardas entre paradas. Con el tiempo verás qué días y horas tarda más.</p>
        {!stop && <p className="small">Primero elige tu parada en la lista o en el mapa.</p>}
        {pending && <p className="small">Esa estación aún no abre.</p>}
        <div className="btn-row">
          <button type="button" className="btn primary" disabled={!stop || pending} onClick={() => act(() => { startTrip(line, dir, stop!, { boarded: false }); onMessage(`Esperando en ${stop!.name}. Toca "Ya subí" cuando llegue la unidad.`); })}>
            Estoy esperando{stop ? ` en ${stop.name}` : ''}
          </button>
          <button type="button" className="btn" disabled={!stop || pending} onClick={() => act(() => { startTrip(line, dir, stop!, { boarded: true }); onMessage(`Recorrido iniciado a bordo desde ${stop!.name}.`); })}>
            Ya voy a bordo
          </button>
        </div>
      </div>
    );
  }

  const last = here.events.at(-1);
  const lastSeq = last?.seq ?? here.originSeq;
  const nextStop = d?.stops[lastSeq + 1] ?? null;
  const nextD = geo.fix && nextStop?.lat != null ? distanceM(geo.fix, { lat: nextStop.lat!, lon: nextStop.lon! }) : null;

  return (
    <div className="card stack trip-live" aria-live="polite">
      <div className="row wrap">
        <h3 className="grow">{here.status === 'waiting' ? `Esperando en ${here.originName}` : `A bordo hacia ${here.toward}`}</h3>
        <span className="chip live">Registrando</span>
      </div>

      {isForgotten(here, now) && (
        <div className="notice warn stack" role="alert">
          <span>Este recorrido lleva {minutes((now - lastActivity(here)) / 1000)} sin actividad. Si ya terminó, ciérralo para no alterar tus promedios.</span>
          <div className="btn-row">
            {here.status === 'riding' && last && <button type="button" className="btn" onClick={() => act(() => { finishTrip(new Date(), { atLastStop: true }); onMessage(`Recorrido cerrado a las ${fmtTime(last.at)} en ${last.stopName}.`); })}>Terminar a las {fmtTime(last.at)} en {last.stopName}</button>}
            <button type="button" className="btn" onClick={() => { cancelTrip(); onMessage('Recorrido descartado.'); }}>Descartar</button>
          </div>
        </div>
      )}

      {here.status === 'waiting' && (
        <>
          <p className="est-big">{elapsed(here.startedAt, now)} <span className="small muted">de espera, desde las {fmtTime(here.startedAt)}</span></p>
          <button type="button" className="btn primary big" onClick={() => act(() => { boardTrip(); onMessage('Subida registrada.'); })}>Ya subí</button>
        </>
      )}

      {here.status === 'riding' && (
        <>
          <p className="est-big">{elapsed(here.boardedAt!, now)} <span className="small muted">a bordo, desde las {fmtTime(here.boardedAt!)}</span></p>
          <p className="small">Última parada registrada: <strong>{last?.stopName}</strong> a las {last ? fmtTime(last.at) : '—'}{last?.source === 'gps' ? ' (por ubicación)' : ''}</p>
          {nextStop ? (
            <button type="button" className="btn primary big" onClick={() => act(() => { if (markStop(line, nextStop, 'manual')) onMessage(`Paso registrado: ${nextStop.name}`); })}>
              Pasé por {nextStop.name}{nextD != null ? ` · a ${fmtDistance(nextD)}` : ''}
            </button>
          ) : <p className="small">Llegaste a la terminal.</p>}

          <div className="toggle-row">
            <label className="switch">
              <input id="auto-gps" type="checkbox" checked={auto} disabled={!geoSupported()} onChange={(e) => setAuto(e.target.checked)} />
              <span>Marcar las paradas automáticamente con mi ubicación</span>
            </label>
            {!geoSupported() && <p className="small muted">{GEO_DEMO_MSG} Aquí puedes marcar cada parada con el botón.</p>}
            {auto && geo.status === 'waiting' && <p className="small muted">Buscando tu ubicación…</p>}
            {auto && geo.fix && geo.fix.acc > MAX_ACC_M && <p className="small muted">Ubicación poco precisa (±{Math.round(geo.fix.acc)} m): espera o márcalas a mano.</p>}
            {auto && geo.message && <p className="small">{geo.message}</p>}
          </div>

          <button type="button" className="btn" onClick={() => act(() => {
            const t = finishTrip();
            if (t) {
              const ride = (new Date(t.endedAt!).getTime() - new Date(t.boardedAt!).getTime()) / 1000;
              const wait = t.startedAt !== t.boardedAt ? (new Date(t.boardedAt!).getTime() - new Date(t.startedAt).getTime()) / 1000 : null;
              onMessage(`Recorrido guardado: ${wait != null ? `espera ${minutes(wait)}, ` : ''}a bordo ${minutes(ride)}, bajaste en ${t.events.at(-1)!.stopName}.`);
            }
          })}>Me bajé en {last?.stopName}</button>
        </>
      )}

      {!confirmCancel
        ? <button type="button" className="btn ghost" onClick={() => setConfirmCancel(true)}>Cancelar recorrido</button>
        : (
          <div className="row wrap">
            <span className="small grow">¿Descartar este recorrido? No se guardará.</span>
            <button type="button" className="btn" onClick={() => { cancelTrip(); setConfirmCancel(false); onMessage('Recorrido descartado.'); }}>Sí, descartar</button>
            <button type="button" className="btn" onClick={() => setConfirmCancel(false)}>No</button>
          </div>
        )}
    </div>
  );
}
