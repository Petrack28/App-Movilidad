import { useEffect, useState } from 'react';
import { useCatalog, useStatus } from './lib/api';
import { DEMO, goBack, linkProps, usePath } from './lib/router';
import { fmtTime } from './lib/time';
import { Icon } from './components/ui';
import Home from './views/Home';
import Lines from './views/Lines';
import LineDetail from './views/LineDetail';
import About from './views/About';
import Trips from './views/Trips';
import ErrorBoundary from './components/ErrorBoundary';
import { activeTrip, getTrips, isForgotten, lastActivity, useTrips } from './lib/trips';
import { minutes } from './lib/time';
import { initTripSync } from './lib/tripsSync';


export default function App({ updateSW }: { updateSW?: { needRefresh: boolean; apply: () => void } }) {
  const path = usePath();
  const { catalog, error, retry } = useCatalog();
  const status = useStatus();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => { initTripSync(getTrips); }, []);
  const tripList = useTrips();
  const trip = activeTrip(tripList);
  const tripLine = trip && catalog ? catalog.lines.find((l) => l.id === trip.lineId) : null;

  const lineMatch = path.match(/^\/linea\/([\w-]+)/);
  const line = lineMatch && catalog ? catalog.lines.find((l) => l.id === lineMatch[1]) : null;
  const tab = path === '/' ? 'home' : path.startsWith('/linea') ? 'lines' : path.startsWith('/acerca') ? 'about' : path.startsWith('/recorridos') ? 'trips' : 'home';

  let view: React.ReactNode;
  if (error) view = <div className="card stack section"><p>No se pudo cargar el catálogo de líneas ({error}).</p><button className="btn primary" onClick={retry}>Reintentar</button></div>;
  else if (!catalog) view = <div className="stack section" aria-busy="true"><div className="skeleton" /><div className="skeleton" /><span className="visually-hidden">Cargando…</span></div>;
  else if (path === '/') view = <Home catalog={catalog} status={status} />;
  else if (path === '/lineas') view = <Lines catalog={catalog} status={status} />;
  else if (lineMatch) view = line ? <LineDetail key={line.id} catalog={catalog} line={line} status={status} /> : <div className="card section">Esa línea no existe. <a {...linkProps('/lineas')}>Ver todas las líneas</a></div>;
  else if (path === '/acerca') view = <About catalog={catalog} status={status} />;
  else if (path === '/recorridos') view = <Trips catalog={catalog} />;
  else view = <div className="card section">Página no encontrada. <a {...linkProps('/')}>Ir al inicio</a></div>;

  return (
    <div className="app">
      <header className="topbar">
        {path !== '/' && (
          <button type="button" className="btn icon ghost" aria-label="Atrás" onClick={goBack}><Icon name="back" /></button>
        )}
        <h1>
          Monitoreo CDMX
          <span className="sub">
            {DEMO ? 'Versión demo · sin servidor' : status.fetchedAt ? `Avisos consultados ${fmtTime(status.fetchedAt)}` : 'Consultando avisos…'}
            {!online || status.offline ? ' · sin conexión' : ''}
          </span>
        </h1>
        {!DEMO && <button type="button" className="btn icon ghost" aria-label="Actualizar avisos" onClick={status.refresh} disabled={status.loading}><Icon name="refresh" /></button>}
      </header>

      <aside aria-label="Avisos de la app">
      <p className="notice" role="note">
        <span>App no oficial. Para decisiones importantes consulta STE, Metrobús y Metro. <a {...linkProps('/acerca')}>Fuentes y canales oficiales</a></span>
      </p>
      {DEMO && (
        <p className="notice warn" role="note">
          <span><strong>Versión demo.</strong> Funcionan las 32 líneas, paradas, sentidos, mi parada, estimación por horario, mapa y favoritas. Avisos, reportes, notificaciones y GPS de Metrobús necesitan el servidor y no están activos aquí.</span>
        </p>
      )}
      {updateSW?.needRefresh && (
        <p className="notice warn" role="status"><span className="grow">Hay una versión nueva de la app.</span> <button className="btn" onClick={updateSW.apply}>Actualizar</button></p>
      )}

      {trip && tripLine && path !== `/linea/${trip.lineId}` && (
        <a className="trip-banner" {...linkProps(`/linea/${trip.lineId}`)}>
          <span className="grow"><strong>{isForgotten(trip) ? `Recorrido abierto desde hace ${minutes((Date.now() - lastActivity(trip)) / 1000)} · ¿ya terminaste?` : `Recorrido en curso · ${tripLine.name}`}</strong>{trip.status === 'waiting' ? `Esperando en ${trip.originName}` : `A bordo hacia ${trip.toward}`}</span>
          <span aria-hidden="true">›</span>
        </a>
      )}

      </aside>

      <main id="main"><ErrorBoundary key={path}>{view}</ErrorBoundary></main>

      <nav className="bottom-nav" aria-label="Principal">
        <ul>
          <li><a {...linkProps('/')} aria-current={tab === 'home' ? 'page' : undefined}><Icon name="home" />Inicio</a></li>
          <li><a {...linkProps('/lineas')} aria-current={tab === 'lines' || path === '/lineas' ? 'page' : undefined}><Icon name="list" />Líneas</a></li>
          <li><a {...linkProps('/recorridos')} aria-current={tab === 'trips' ? 'page' : undefined}><Icon name="route" />Recorridos</a></li>
          <li><a {...linkProps('/acerca')} aria-current={tab === 'about' ? 'page' : undefined}><Icon name="info" />Acerca</a></li>
        </ul>
      </nav>
    </div>
  );
}
