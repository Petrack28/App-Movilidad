import { useState } from 'react';
import type { Alert, Catalog, Line, LineState, Report, Stop, StatusResponse } from '../lib/types';
import { estimate, fmtHeadway } from '../lib/schedule';
import { ago, fmtDateTime, fmtGtfsDate, fmtTime, hhmm, minutes } from '../lib/time';
import { Ext, StatusChip, SYS_NAME } from './ui';
import { DEMO } from '../lib/router';
import { DEMO_MSG } from '../lib/api';

// ---------- Canales oficiales (URLs de agency.txt del GTFS; X de Metro según el traspaso) ----------
export const OFFICIAL: Record<Line['system'], { name: string; url: string }[]> = {
  trolebus: [{ name: 'STE · Servicio de Transportes Eléctricos', url: 'https://www.ste.cdmx.gob.mx/' }],
  metrobus: [{ name: 'Metrobús CDMX', url: 'https://www.metrobus.cdmx.gob.mx' }],
  metro: [{ name: 'Metro CDMX', url: 'https://www.metro.cdmx.gob.mx/' }, { name: '@MetroCDMX en X', url: 'https://x.com/MetroCDMX' }],
};

// ---------- Estimación ----------
export function EstimateCard({ line, dir, stop, catalog, compact }: { line: Line; dir: number; stop: Stop | null; catalog: Catalog; compact?: boolean }) {
  const d = line.directions.find((x) => x.dir === dir);
  const e = estimate(line, dir, stop);
  const gtfs = catalog.sources.gtfs;
  return (
    <div className="card stack" aria-live="polite">
      <div className="row wrap">
        <h3 className="grow">{stop ? <>Mi parada: {stop.name}</> : line.directions.length ? 'Elige tu parada' : 'Frecuencia programada'}</h3>
        <span className="chip est">Estimado por horario</span>
      </div>
      {!stop && line.directions.length > 0 && <p className="muted small">Toca una parada en la lista o en el mapa para ver cada cuánto pasa según lo programado.</p>}
      {e.kind === 'no-data' && <p>{e.reason}</p>}
      {e.kind === 'in-service' && (
        <>
          <p className="est-big">Pasa {fmtHeadway(e.minH, e.maxH)}</p>
          <p>Si el servicio va según lo programado, debería pasar una unidad en los próximos <strong>0 a {Math.round(e.maxH / 60)} min</strong>. No es una hora exacta.</p>
          <p className="small muted">
            Franja programada: {hhmm(e.window[0])} a {hhmm(e.window[1])} (salidas de {d?.from}), horario del {e.day}.
            {e.travel != null && e.travel > 0 && <> Recorrido programado desde {d?.from}: ~{minutes(e.travel)}.</>}
          </p>
        </>
      )}
      {e.kind === 'out-of-service' && (
        <>
          <p className="est-big">Fuera del horario programado</p>
          <p className="small muted">
            {e.firstLast ? <>Hoy ({e.day}) el GTFS programa salidas de {hhmm(e.firstLast[0])} a {hhmm(e.firstLast[1])} desde {d?.from}.</> : <>El GTFS no programa servicio en este sentido hoy ({e.day}).</>}
            {e.nextStart != null && <> Primera unidad estimada en tu parada hacia las {hhmm(e.nextStart)}.</>}
          </p>
        </>
      )}
      {!compact && line.frequencyNotes.map((n, i) => <p key={i} className="small muted">{n.text}</p>)}
      {compact ? <p className="small muted">Estimado con el horario GTFS de SEMOVI; no es la posición GPS de una unidad.</p> : <p className="small muted">
        Fuente: {gtfs.name}{line.calendarValidUntil ? `, programación con vigencia declarada hasta el ${fmtGtfsDate(line.calendarValidUntil)}` : ''}. Es la red programada, no la posición GPS de una unidad.
      </p>}
    </div>
  );
}

// ---------- Avisos ----------
const SEV_LABEL = { suspension: 'Suspensión', afectacion: 'Afectación', aviso: 'Aviso' };

export function AlertCard({ a }: { a: Alert }) {
  return (
    <article className={`alert sev-${a.severity}${a.expired ? ' expired' : ''}`}>
      <div className="row wrap">
        <strong className="grow">{a.expired ? 'Caducado · ' : ''}{SEV_LABEL[a.severity]}{a.title ? `: ${a.title}` : ''}</strong>
        {a.source.official ? <span className="chip est">Fuente oficial</span> : <span className="chip est">Fuente no oficial</span>}
      </div>
      <p style={{ marginTop: 6 }}>{a.text}</p>
      <dl className="meta-grid">
        {a.segment && <><dt>Tramo</dt><dd>{a.segment}</dd></>}
        <dt>Fuente</dt><dd>{a.source.url ? <Ext href={a.source.url}>{a.source.name}</Ext> : a.source.name}</dd>
        <dt>Publicado</dt><dd>{fmtDateTime(a.publishedAt)}</dd>
        <dt>Revisado</dt><dd>{fmtDateTime(a.checkedAt)}</dd>
        <dt>{a.expired ? 'Caducó' : 'Vence'}</dt><dd>{fmtDateTime(a.expiresAt)}</dd>
      </dl>
    </article>
  );
}

export function LineStatusSection({ line, status, fetchedAt, offline }: { line: Line; status: StatusResponse | null; fetchedAt: string | null; offline: boolean }) {
  const st = status?.status[line.id];
  const state: LineState = st?.state ?? 'sin-revision';
  const alerts = (status?.alerts ?? []).filter((a) => a.lineIds.includes(line.id));
  const expired = (status?.expired ?? []).filter((a) => a.lineIds.includes(line.id));
  const sources = (status?.sources ?? []).filter((s) => s.systems.includes(line.system) && s.enabled);
  return (
    <section className="section" aria-labelledby="estado-h">
      <h2 id="estado-h">Estado de esta línea</h2>
      <div className="card stack">
        <div className="row wrap"><StatusChip state={state} />{fetchedAt && <span className="small muted">Consultado a las {fmtTime(fetchedAt)}{offline ? ' · sin conexión, se muestra la última copia' : ''}</span>}</div>
        {!status && DEMO && <p className="small">En la versión demo no hay servidor que revise avisos. Antes de salir, consulta: {OFFICIAL[line.system].map((o, i) => <span key={o.url}>{i ? ' · ' : ''}<Ext href={o.url}>{o.name}</Ext></span>)}.</p>}
        {!status && !DEMO && <p className="muted">No se pudo consultar el estado. {offline ? 'Sin conexión.' : ''}</p>}
        {state === 'sin-avisos' && <p className="small">No se localizaron avisos en las fuentes revisadas{st?.lastCheckedAt ? ` a las ${fmtTime(st.lastCheckedAt)}` : ''}. Eso no garantiza que el servicio sea normal.</p>}
        {state === 'sin-revision' && !alerts.length && status && (
          <p className="small">
            {sources.length ? 'Las fuentes automáticas no respondieron en la última revisión.' : `Por ahora no hay una fuente oficial de ${SYS_NAME[line.system]} que se pueda revisar de forma automática.`}{' '}
            Antes de salir, consulta: {OFFICIAL[line.system].map((o, i) => <span key={o.url}>{i ? ' · ' : ''}<Ext href={o.url}>{o.name}</Ext></span>)}.
          </p>
        )}
        {alerts.map((a) => <AlertCard key={a.id} a={a} />)}
        {expired.length > 0 && (
          <details>
            <summary>Avisos caducados ({expired.length}) — ya no están vigentes</summary>
            <div className="stack">{expired.map((a) => <AlertCard key={a.id} a={a} />)}</div>
          </details>
        )}
      </div>
    </section>
  );
}

// ---------- Reportes de usuarios ----------
const KINDS: { id: Report['kind']; label: string }[] = [
  { id: 'paso', label: 'Acaba de pasar' },
  { id: 'lleno', label: 'Muy lleno' },
  { id: 'afectacion', label: 'Hay afectación' },
  { id: 'sin-servicio', label: 'No hay servicio' },
  { id: 'otro', label: 'Otro' },
];
const KIND_LABEL = Object.fromEntries(KINDS.map((k) => [k.id, k.label]));

export function ReportsSection({ line, dir, stop, reports, error, submit }: {
  line: Line; dir: number; stop: Stop | null; reports: Report[]; error: string | null; submit: (r: Partial<Report>) => Promise<void>;
}) {
  const [kind, setKind] = useState<Report['kind'] | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!kind) return;
    setBusy(true); setMsg(null);
    try {
      await submit({ kind, dir, stopName: stop?.name ?? null, text: text.trim() || null });
      setKind(null); setText(''); setMsg('Gracias. Tu reporte se ve durante 60 minutos.');
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="section" aria-labelledby="rep-h">
      <h2 id="rep-h">Reportes de usuarios</h2>
      <div className="card stack">
        <p className="small muted">Reportes de otras personas. No están verificados y no cambian el estado oficial. Duran 60 minutos.</p>
        {DEMO && <p className="small">{DEMO_MSG}</p>}
        {!DEMO && reports.length === 0 && <p className="small">Sin reportes en la última hora.</p>}
        {reports.slice(0, 8).map((r) => (
          <div key={r.id} className="small">
            <strong>{KIND_LABEL[r.kind]}</strong>{r.stopName ? ` en ${r.stopName}` : ''}{r.dir != null ? ` (hacia ${line.directions.find((d) => d.dir === r.dir)?.to ?? '—'})` : ''} · <span className="muted">{ago(r.createdAt)}</span>
            {r.text && <div>{r.text}</div>}
          </div>
        ))}
        {error && <p className="small muted">No se pudieron cargar los reportes ({error}).</p>}
        {!DEMO && <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="small" style={{ marginBottom: 6 }}>Reportar {stop ? <>en <strong>{stop.name}</strong></> : 'en esta línea'}:</legend>
          <div className="report-kinds">
            {KINDS.map((k) => <button key={k.id} type="button" className="btn" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}
          </div>
        </fieldset>}
        {!DEMO && kind && (
          <>
            <label className="small" htmlFor="rep-text">Comentario (opcional)</label>
            <textarea id="rep-text" maxLength={280} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ej.: pasó hace 2 min, venía lleno" />
            <button type="button" className="btn primary" disabled={busy} onClick={send}>{busy ? 'Enviando…' : 'Enviar reporte'}</button>
          </>
        )}
        {msg && <p className="small" role="status">{msg}</p>}
      </div>
    </section>
  );
}

// ---------- Enlaces útiles ----------
const gmaps = (dest: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=transit`;
const placeQuery = (line: Line, st: Stop) => `${st.name}, ${SYS_NAME[line.system]} ${line.name}, Ciudad de México`;
const dest = (line: Line, st: Stop) => (st.lat != null && !st.approx ? `${st.lat},${st.lon}` : placeQuery(line, st));

export function LinksRow({ line, dir, stop }: { line: Line; dir: number; stop: Stop | null }) {
  const d = line.directions.find((x) => x.dir === dir);
  const terminal = d ? d.stops[d.stops.length - 1] : null;
  return (
    <div className="btn-row">
      {terminal && <a className="btn" href={gmaps(dest(line, terminal))} target="_blank" rel="noopener noreferrer">Ruta hacia {terminal.name} en Google Maps</a>}
      {stop && <a className="btn" href={gmaps(dest(line, stop))} target="_blank" rel="noopener noreferrer">Cómo llegar a mi parada</a>}
    </div>
  );
}
