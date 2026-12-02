import { useEffect, useMemo, useState } from 'react';
import type { Catalog } from '../lib/types';
import { activeTrip, BANDS, computeStats, deleteTrip, toCSV, useTrips, WEEKDAYS, type Agg, type RouteStats, type Trip } from '../lib/trips';
import { syncMode } from '../lib/tripsSync';
import { DEMO, linkProps } from '../lib/router';
import { fmtDateTime, minutes } from '../lib/time';
import { LineBadge, SYS_NAME } from '../components/ui';

const DAY_FULL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const fmtMin = (m: number | null) => (m == null ? '—' : `${Math.round(m)} min`);
/** Duración como min:s (misma unidad en toda la tabla). */
const fmtSec = (s: number | null) => { if (s == null) return '—'; const t = Math.round(Math.abs(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** Barras horizontales de una sola serie (minutos promedio a bordo). Cada fila lleva su valor escrito. */
function BarList({ title, labels, longLabels, data }: { title: string; labels: string[]; longLabels: string[]; data: Agg[] }) {
  const max = Math.max(...data.map((d) => d.avg ?? 0), 1);
  const withData = data.filter((d) => d.n > 0);
  const slowest = withData.length >= 2 ? data.indexOf(withData.reduce((a, b) => ((b.avg ?? 0) > (a.avg ?? 0) ? b : a))) : -1;
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="small" style={{ fontWeight: 700, marginBottom: 6 }}>{title}</figcaption>
      <div className="bar-list" role="table" aria-label={title}>
        {data.map((d, i) => (
          <div key={labels[i]} role="row" className={`bar-row${d.n ? '' : ' empty'}`}
            title={d.n ? `${longLabels[i]}: promedio ${fmtMin(d.avg)} a bordo en ${d.n} recorrido${d.n > 1 ? 's' : ''} (mín ${fmtMin(d.min)}, máx ${fmtMin(d.max)})` : `${longLabels[i]}: sin recorridos`}>
            <span role="rowheader" className="lbl">{labels[i]}{i === slowest ? ' · más lento' : ''}</span>
            <span className="track" aria-hidden="true">{d.n > 0 && <span className="fill" style={{ display: 'block', width: `${((d.avg ?? 0) / max) * 100}%` }} />}</span>
            <span role="cell" className="val">{d.n ? `${fmtMin(d.avg)} · ${d.n}` : 'sin datos'}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

function RouteCard({ r, catalog }: { r: RouteStats; catalog: Catalog }) {
  const line = catalog.lines.find((l) => l.id === r.lineId);
  const slow = r.segments.filter((s) => s.excess != null).slice(0, 5);
  return (
    <article className="card stack">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {line && <LineBadge line={line} />}
        <div className="grow">
          <div className="sys-label">{line ? `${SYS_NAME[line.system]} ${line.name}` : r.lineId}</div>
          <h3>{r.originName} → {r.destName}</h3>
          <p className="small muted">Hacia {r.toward}</p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi"><div className="v">{r.ride.n}</div><div className="k">recorridos</div></div>
        <div className="kpi"><div className="v">{fmtMin(r.ride.avg)}</div><div className="k">a bordo (promedio)</div></div>
        <div className="kpi"><div className="v">{fmtMin(r.wait.avg)}</div><div className="k">espera ({r.wait.n})</div></div>
      </div>
      <BarList title="Minutos a bordo por día de la semana · recorridos" labels={WEEKDAYS} longLabels={DAY_FULL} data={r.byWeekday} />
      <BarList title="Minutos a bordo por franja horaria (inicio) · recorridos" labels={BANDS.map((b) => b.label.replace(/ \(.*\)/, ''))} longLabels={BANDS.map((b) => b.label)} data={r.byBand} />
      {slow.length > 0 && (
        <div>
          <p className="small" style={{ fontWeight: 700, marginBottom: 6 }}>Tramos con más retraso frente a lo programado <span className="muted" style={{ fontWeight: 400 }}>(min:s promedio)</span></p>
          <div className="table-wrap">
            <table className="seg-table">
              <thead><tr><th>Tramo</th><th className="num">Real</th><th className="num">Prog.</th><th className="num">Dif.</th></tr></thead>
              <tbody>
                {slow.map((s) => (
                  <tr key={`${s.fromId}>${s.toId}`}>
                    <td>{s.fromName} → {s.toName}{s.observed.n > 1 ? <span className="muted"> ({s.observed.n})</span> : null}</td>
                    <td className="num">{fmtSec(s.observed.avg)}</td>
                    <td className="num">{fmtSec(s.programmed)}</td>
                    <td className="num">{s.excess! >= 0 ? '+' : '−'}{fmtSec(s.excess!)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {r.ride.n < 5 && <p className="small muted">Con menos de 5 recorridos los promedios cambian mucho. Entre más registres, más confiables.</p>}
    </article>
  );
}

function TripRow({ t, catalog }: { t: Trip; catalog: Catalog }) {
  const [confirm, setConfirm] = useState(false);
  const line = catalog.lines.find((l) => l.id === t.lineId);
  const ride = t.boardedAt && t.endedAt ? (new Date(t.endedAt).getTime() - new Date(t.boardedAt).getTime()) / 1000 : null;
  const wait = t.boardedAt && t.startedAt !== t.boardedAt ? (new Date(t.boardedAt).getTime() - new Date(t.startedAt).getTime()) / 1000 : null;
  return (
    <li className="line-item" style={{ display: 'block' }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {line && <LineBadge line={line} size="sm" />}
        <div className="grow">
          <div className="title">{t.originName} → {t.events.at(-1)?.stopName}</div>
          <div className="desc">{fmtDateTime(t.startedAt)} · {DAY_FULL[t.weekday]}{line ? ` · ${SYS_NAME[line.system]} ${line.name}` : ''}</div>
          <div className="desc">{wait != null ? `Espera ${minutes(wait)} · ` : ''}A bordo {ride != null ? minutes(ride) : '—'} · {t.events.length} paradas registradas{t.events.some((e) => e.source === 'gps') ? ' (con ubicación)' : ''}</div>
        </div>
      </div>
      {!confirm
        ? <button type="button" className="btn ghost" style={{ marginTop: 6 }} onClick={() => setConfirm(true)}>Borrar</button>
        : <div className="row wrap" style={{ marginTop: 6 }}><span className="small grow">¿Borrar este recorrido?</span><button type="button" className="btn" onClick={() => deleteTrip(t.id)}>Sí, borrar</button><button type="button" className="btn" onClick={() => setConfirm(false)}>No</button></div>}
    </li>
  );
}

export default function Trips({ catalog }: { catalog: Catalog }) {
  const list = useTrips();
  const done = useMemo(() => list.filter((t) => t.status === 'done').sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [list]);
  const stats = useMemo(() => computeStats(list, catalog), [list, catalog]);
  const active = activeTrip(list);
  const [msg, setMsg] = useState<string | null>(null);
  const [shown, setShown] = useState(20);
  useEffect(() => { document.title = 'Mis recorridos · Monitoreo CDMX'; }, []);

  const exportCsv = async () => {
    const csv = toCSV(list, catalog);
    const filename = `recorridos-monitoreo-cdmx-${new Date().toISOString().slice(0, 10)}.csv`;
    if (DEMO) {
      const claude = (window as unknown as { claude?: { use: (n: string) => Promise<any> } }).claude;
      const downloads = await claude?.use('downloads').catch(() => null);
      if (downloads) {
        try { await downloads.save({ filename, data: csv }); setMsg('Archivo CSV guardado.'); return; }
        catch (e) { if ((e as { code?: string }).code === 'declined') { setMsg('Descarga cancelada.'); return; } }
      }
      try { await navigator.clipboard.writeText(csv); setMsg('No se pudo descargar aquí; el CSV se copió al portapapeles. Pégalo en una hoja de cálculo.'); }
      catch { setMsg('No se pudo descargar ni copiar el CSV en esta vista.'); }
      return;
    }
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg('Archivo CSV descargado.');
  };

  const where = { server: 'en este teléfono y en el servidor de Monitoreo CDMX', 'page-db': 'en este dispositivo y en la base de datos privada de esta página', local: 'solo en este dispositivo' }[syncMode()];

  return (
    <>
      <h1 style={{ margin: '16px 0 6px' }}>Mis recorridos</h1>
      <p className="small muted">Tus recorridos se guardan {where}. No incluyen tu ruta GPS, solo la hora a la que pasaste por cada parada.</p>

      {active && (
        <a className="trip-banner" {...linkProps(`/linea/${active.lineId}`)}>
          <span className="grow"><strong>Recorrido en curso</strong>{active.status === 'waiting' ? `Esperando en ${active.originName}` : `A bordo hacia ${active.toward}`}</span>
          <span aria-hidden="true">›</span>
        </a>
      )}

      {done.length === 0 && (
        <div className="card stack section">
          <h2>Aún no hay recorridos</h2>
          <p className="small">1. Abre tu línea y elige tu parada.<br />2. Toca <strong>Estoy esperando</strong> al llegar a la parada, y <strong>Ya subí</strong> al subir.<br />3. Marca cada parada con <strong>Pasé por…</strong>, o deja que se marquen con tu ubicación.<br />4. Al bajar, toca <strong>Me bajé</strong>.</p>
          <p className="small muted">Aquí verás cuánto tardas cada día de la semana y a cada hora, y qué tramos se atrasan más.</p>
        </div>
      )}

      {stats.length > 0 && (
        <section className="section stack" aria-labelledby="stats-h">
          <h2 id="stats-h">Análisis por trayecto</h2>
          {stats.map((r) => <RouteCard key={r.key} r={r} catalog={catalog} />)}
        </section>
      )}

      {done.length > 0 && (
        <section className="section" aria-labelledby="hist-h">
          <div className="row wrap" style={{ marginBottom: 8 }}>
            <h2 id="hist-h" className="grow">Historial ({done.length})</h2>
            <button type="button" className="btn" onClick={exportCsv}>Exportar CSV</button>
          </div>
          {msg && <p className="small" role="status" style={{ marginBottom: 8 }}>{msg}</p>}
          <ul className="line-list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {done.slice(0, shown).map((t) => <TripRow key={t.id} t={t} catalog={catalog} />)}
          </ul>
          {done.length > shown && <button type="button" className="btn" style={{ marginTop: 8, width: '100%' }} onClick={() => setShown((n) => n + 20)}>Ver más</button>}
        </section>
      )}
    </>
  );
}
