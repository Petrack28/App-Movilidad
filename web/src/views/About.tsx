import { useEffect, useState } from 'react';
import type { Catalog } from '../lib/types';
import type { StatusState } from '../lib/api';
import { enablePush, disablePush, testPush, pushSupported } from '../lib/api';
import { usePrefs } from '../lib/storage';
import { fmtDate, fmtDateTime, fmtGtfsDate } from '../lib/time';
import { Ext, SYS_NAME } from '../components/ui';
import { OFFICIAL } from '../components/LineParts';
import { pushLines } from './LineDetail';
import { DEMO } from '../lib/router';
import { GEO_DEMO_MSG, geoSupported, setLocationEnabled, useGeolocation } from '../lib/geo';

export default function About({ catalog, status }: { catalog: Catalog; status: StatusState }) {
  const [prefs, setPrefs] = usePrefs();
  const geo = useGeolocation();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const standalone = typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
  useEffect(() => { document.title = 'Acerca y ajustes · Monitoreo CDMX'; }, []);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg(ok); } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const followed = pushLines().map((id) => catalog.lines.find((l) => l.id === id)).filter(Boolean);
  const g = catalog.sources.gtfs;

  return (
    <>
      <h1 style={{ margin: '16px 0 10px' }}>Acerca y ajustes</h1>

      <section className="card stack" aria-labelledby="no-oficial-h">
        <h2 id="no-oficial-h">Esta app no es oficial</h2>
        <p>Monitoreo CDMX reúne datos públicos para ayudarte a decidir antes de salir. No pertenece a STE, Metrobús, Metro ni al Gobierno de la Ciudad de México. Para decisiones importantes, consulta los canales oficiales:</p>
        <ul>
          {(['trolebus', 'metrobus', 'metro'] as const).map((s) => (
            <li key={s}>{SYS_NAME[s]}: {OFFICIAL[s].map((o, i) => <span key={o.url}>{i ? ' · ' : ''}<Ext href={o.url}>{o.name}</Ext></span>)}</li>
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="notif-h">
        <h2 id="notif-h">Notificaciones</h2>
        <div className="card stack">
          <p className="small">Te avisamos cuando cambia el estado de tu línea o de tus favoritas, por ejemplo cuando aparece un aviso de corte. Las alertas salen de las fuentes revisadas por el servidor.</p>
          <p className="small muted">Líneas que sigues: {followed.map((l) => `${SYS_NAME[l!.system]} ${l!.name}`).join(', ')}.</p>
          {DEMO && <p className="small"><strong>En la versión demo no hay notificaciones:</strong> necesitan el servidor y la app instalada.</p>}
          {!DEMO && !pushSupported() && <p className="small">Este navegador no permite notificaciones. {standalone ? '' : 'En Android, instala la app desde el menú del navegador (Agregar a pantalla de inicio) y vuelve a intentar.'}</p>}
          {!DEMO && <div className="btn-row">
            {!prefs.notify ? (
              <button type="button" className="btn primary" disabled={busy || !pushSupported()} onClick={() => run(async () => { await enablePush(pushLines()); setPrefs((p) => ({ ...p, notify: true })); }, 'Notificaciones activadas.')}>Activar notificaciones</button>
            ) : (
              <>
                <button type="button" className="btn" disabled={busy} onClick={() => run(testPush, 'Se envió una notificación de prueba.')}>Enviar prueba</button>
                <button type="button" className="btn" disabled={busy} onClick={() => run(async () => { await disablePush(); setPrefs((p) => ({ ...p, notify: false })); }, 'Notificaciones desactivadas.')}>Desactivar</button>
              </>
            )}
          </div>}
          {msg && <p className="small" role="status">{msg}</p>}
        </div>
      </section>

      <section className="section" aria-labelledby="ubic-h">
        <h2 id="ubic-h">Mi ubicación</h2>
        <div className="card stack">
          <label className="switch" htmlFor="loc-always">
            <input id="loc-always" type="checkbox" checked={geo.enabled} disabled={!geoSupported()} onChange={(e) => setLocationEnabled(e.target.checked)} />
            <span>Mostrar siempre mi ubicación en los mapas</span>
          </label>
          {!geoSupported() && <p className="small">{GEO_DEMO_MSG}</p>}
          {geo.message && geoSupported() && <p className="small" role="status">{geo.message}</p>}
          <p className="small muted">Se actualiza en tiempo real mientras la app está abierta y se pausa en segundo plano para ahorrar batería. Tu ubicación no sale del teléfono: no se envía al servidor ni se guarda en tus recorridos (solo la hora de paso por cada parada).</p>
        </div>
      </section>

      <section className="section" aria-labelledby="rt-h">
        <h2 id="rt-h">¿Qué es en vivo y qué es estimado?</h2>
        <div className="card stack small">
          <p><strong>Metrobús:</strong> publica un feed GPS oficial (GTFS-RT). Cuando el servidor lo tiene conectado, el mapa muestra las unidades y la etiqueta dice "GPS oficial Metrobús en vivo". Estado actual: {status.data?.metrobusLive.live ? 'conectado' : status.data?.metrobusLive.configured ? 'configurado, sin datos recientes' : 'aún no conectado'}.</p>
          <p><strong>Trolebús y Metro:</strong> no publican posiciones GPS. Aquí solo hay estimación por horario GTFS, avisos con fuente y reportes de usuarios. Nunca se muestran como "en vivo".</p>
          <p><strong>Frecuencias:</strong> no hay frecuencias oficiales publicadas por línea. Se muestran los intervalos programados del GTFS como rango, con su franja horaria y su fuente.</p>
          <p><strong>"Sin avisos localizados"</strong> significa que no se encontraron avisos en las fuentes revisadas a esa hora. No significa que todo esté normal.</p>
        </div>
      </section>

      <section className="section" aria-labelledby="fuentes-h">
        <h2 id="fuentes-h">Fuentes de datos</h2>
        <div className="card stack small">
          <p><strong>{g.name}</strong> (oficial). Rutas, paradas, orden, trazos y horarios programados. Archivos del {g.filesDated ? fmtGtfsDate(g.filesDated.replace(/-/g, '')) : '—'}; copia archivada el {g.archivedAt ? fmtDate(g.archivedAt) : '—'} por <Ext href="https://mobilitydatabase.org/feeds/gtfs/mdb-1830">Mobility Database</Ext>. Origen: <Ext href={g.url!}>Datos Abiertos CDMX</Ext>. {g.note}</p>
          <p>El calendario de servicio de este GTFS declara vigencia hasta el 31 de diciembre de 2025. Es la programación publicada más reciente que pudimos obtener; se usa como referencia y así se indica en cada estimación.</p>
          {Object.entries(catalog.sources).filter(([id]) => id !== 'gtfs').map(([id, s]) => (
            <p key={id}>{s.url ? <Ext href={s.url}>{s.name}</Ext> : s.name}{s.revision ? ` (revisión del ${fmtDate(s.revision + 'T12:00:00-06:00')})` : ''} · {s.official ? 'oficial' : 'no oficial'}.</p>
          ))}
          <p>Fuentes que revisa el servidor:{DEMO ? ' en la versión demo no hay servidor, así que no se revisa ninguna.' : ''}</p>
          <ul>
            {(status.data?.sources ?? []).map((s) => (
              <li key={s.id}>{s.name}: {s.enabled ? (s.lastOkAt ? `última revisión correcta ${fmtDateTime(s.lastOkAt)}` : 'activa, sin revisión correcta aún') : 'no activa'}{s.lastError ? ` · último error: ${s.lastError}` : ''}</li>
            ))}
          </ul>
          <p>No oficiales: Transit, Moovit y ComoVa son servicios independientes. Si alguna vez se citan, se indican como lo que son, nunca como estatus oficial.</p>
        </div>
      </section>

      <section className="section" aria-labelledby="nombres-h">
        <h2 id="nombres-h">Nombres de las líneas</h2>
        <div className="card small stack">
          <p>Se usa un solo nombre por línea: sistema + número (por ejemplo, Trolebús Línea 1). STE también llama a algunas líneas por su corredor, como "Corredor Cero Emisiones Eje Central" para la Línea 1; ese nombre aparece como subtítulo.</p>
        </div>
      </section>

      <section className="section" aria-labelledby="offline-h">
        <h2 id="offline-h">Sin conexión</h2>
        <div className="card small stack">
          <p>El catálogo de las 32 líneas queda guardado en el teléfono. Sin conexión verás las líneas, paradas, estimación por horario y la última consulta de avisos con su hora. El mapa base solo aparece en zonas que ya habías visto.</p>
          <p className="muted">Catálogo generado el {fmtDateTime(catalog.generatedAt)}. {standalone ? 'App instalada.' : 'Para instalarla: menú del navegador → Instalar app / Agregar a pantalla de inicio.'}</p>
        </div>
      </section>
    </>
  );
}
