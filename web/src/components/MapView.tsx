import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Line, Vehicle } from '../lib/types';
import { loadShape } from '../lib/api';
import { fmtTime, minutes } from '../lib/time';
import { DEMO } from '../lib/router';
import { isStale, type Fix } from '../lib/geo';
import { useNow } from '../lib/useNow';
import { Icon } from './ui';

// Margen para que la ventana emergente no quede bajo los botones de zoom (arriba a la izquierda)
const POPUP_OPTS: L.PopupOptions = { closeButton: true, autoPanPaddingTopLeft: L.point(64, 24), autoPanPaddingBottomRight: L.point(16, 24) };

interface Props {
  line: Line;
  dir: number;
  myStopId: string | null;
  onPickStop: (stopId: string) => void;
  vehicles?: Vehicle[] | null;
  small?: boolean;
  /** Ubicación del dispositivo (puede estar desactualizada; se muestra en gris). */
  me?: Fix | null;
  /** La preferencia "mostrar mi ubicación" está encendida. */
  locating?: boolean;
  /** La persona tocó el botón de ubicación con la ubicación apagada. */
  onLocate?: () => void;
  /** Paradas ya registradas en el recorrido en curso (se marcan en el mapa). */
  passedStopIds?: string[];
}

// Mapa interactivo: trazo del GTFS por sentido, todas las paradas tocables, terminales
// destacadas, y unidades de Metrobús solo cuando el feed GPS oficial está en vivo.
export default function MapView({ line, dir, myStopId, onPickStop, vehicles, small, me, locating, onLocate, passedStopIds }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  const vehLayer = useRef<L.LayerGroup | null>(null);
  const meLayer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPickStop);
  // Encuadre automático solo al cambiar de línea, sentido o trazo (o de mi parada en el mapa chico):
  // elegir una parada o registrar un paso no debe mover el mapa que la persona acercó.
  const lastFit = useRef<string | null>(null);
  pick.current = onPickStop;
  const [shapes, setShapes] = useState<{ dir: number; path: [number, number][] | null }[] | null>(null);
  const [shapeError, setShapeError] = useState(false);
  // Seguir mi ubicación (como Google Maps): se activa con el botón y se suelta al arrastrar el mapa.
  const [follow, setFollow] = useState(false);
  const meMarker = useRef<L.Marker | null>(null);
  const meCircle = useRef<L.Circle | null>(null);
  const centeredOnce = useRef(false);
  const now = useNow(5000);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false, tapTolerance: 20 });
    m.attributionControl.setPrefix(false);
    // En la demo publicada no se pueden cargar imágenes de otros sitios: sin mapa base de calles.
    if (!DEMO) L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(m);
    layers.current = L.layerGroup().addTo(m);
    vehLayer.current = L.layerGroup().addTo(m);
    meLayer.current = L.layerGroup().addTo(m);
    m.on('dragstart', () => setFollow(false)); // la persona movió el mapa: dejar de seguir
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    let alive = true;
    setShapes(null); setShapeError(false);
    loadShape(line).then((s) => alive && setShapes(s), () => alive && (setShapes([]), setShapeError(true)));
    return () => { alive = false; };
  }, [line]);

  useEffect(() => {
    const m = map.current, g = layers.current;
    if (!m || !g || shapes === null) return;
    g.clearLayers();
    const color = `#${line.color}`;
    const d = line.directions.find((x) => x.dir === dir) || line.directions[0];
    const bounds: L.LatLngExpression[] = [];

    for (const s of shapes) {
      if (!s.path || s.dir === dir) continue;
      L.polyline(s.path, { color: '#7a8494', weight: 3, opacity: 0.7, dashArray: '6 6', interactive: false }).addTo(g);
    }
    const mine = shapes.find((s) => s.dir === dir && s.path);
    if (mine?.path) {
      L.polyline(mine.path, { color: '#ffffff', weight: 9, opacity: 0.9, interactive: false }).addTo(g);
      L.polyline(mine.path, { color, weight: 5, opacity: 1, interactive: false }).addTo(g);
      bounds.push(...mine.path);
    }

    const passed = new Set(passedStopIds || []);
    d?.stops.forEach((st, i) => {
      if (st.lat == null || st.lon == null) return;
      const isTerminal = i === 0 || i === d.stops.length - 1;
      const isMine = st.id === myStopId;
      const pending = st.status === 'pending';
      const ll: L.LatLngExpression = [st.lat, st.lon];
      bounds.push(ll);
      const visual = L.circleMarker(ll, {
        radius: isTerminal ? 9 : isMine ? 8 : 6,
        color: isMine ? '#0f1b2d' : pending ? '#7a8494' : color,
        weight: isMine ? 4 : 3,
        fillColor: isTerminal || passed.has(st.id) ? color : '#ffffff',
        fillOpacity: 1,
        dashArray: st.approx || pending ? '3 3' : undefined,
        interactive: false,
      }).addTo(g);
      if (isTerminal) visual.bindTooltip(Object.assign(document.createElement('span'), { textContent: st.name }), { permanent: !small, direction: 'top', offset: [0, -8], className: 'terminal-tip' });

      // Zona táctil amplia (invisible) para tocar con el dedo
      const hit = L.circleMarker(ll, { radius: 16, stroke: false, fillOpacity: 0, bubblingMouseEvents: false }).addTo(g);
      const box = document.createElement('div');
      const title = document.createElement('strong'); title.textContent = st.name; box.appendChild(title);
      const meta = document.createElement('div'); meta.className = 'small muted';
      meta.textContent = [
        pending ? 'Aún no abre' : null,
        st.t != null && i > 0 ? `${minutes(st.t)} desde ${d.from} (programado)` : null,
        st.approx ? 'Ubicación aproximada (fuente no oficial)' : null,
      ].filter(Boolean).join(' · ');
      if (meta.textContent) box.appendChild(meta);
      if (!pending) {
        const b = document.createElement('button');
        b.className = 'btn primary'; b.type = 'button';
        b.textContent = isMine ? 'Es mi parada' : 'Elegir como mi parada';
        b.onclick = () => { pick.current(st.id); m.closePopup(); };
        box.appendChild(b);
      }
      hit.bindPopup(box, POPUP_OPTS);
    });

    const myStop = d?.stops.find((s) => s.id === myStopId && s.lat != null);
    const fitKey = `${line.id}|${dir}|${shapes.length}|${small && myStop ? myStop.id : ''}`;
    if (fitKey !== lastFit.current) {
      lastFit.current = fitKey;
      if (small && myStop) m.setView([myStop.lat!, myStop.lon!], 14); // inicio: centrado en mi parada
      else if (bounds.length) m.fitBounds(L.latLngBounds(bounds), { padding: [24, 24], maxZoom: 16 });
      else m.setView([19.4326, -99.1332], 11);
    }
  }, [shapes, line, dir, myStopId, small, (passedStopIds || []).join('|')]);

  // Mi ubicación: punto azul con halo de precisión y flecha de rumbo; se mueve sin recrearse.
  const stale = isStale(me ?? null, now);
  const moving = me?.heading != null && (me.speed ?? 0) > 0.7;
  useEffect(() => {
    const g = meLayer.current;
    if (!g) return;
    if (!me) { g.clearLayers(); meMarker.current = null; meCircle.current = null; centeredOnce.current = false; return; }
    const ll: L.LatLngExpression = [me.lat, me.lon];
    const html = `<div class="me-dot${stale ? ' stale' : ''}">${moving ? `<div class="me-cone" style="transform:rotate(${Math.round(me.heading!)}deg)"></div>` : ''}<span></span></div>`;
    const icon = L.divIcon({ className: 'me-marker', html, iconSize: [24, 24], iconAnchor: [12, 12] });
    if (!meMarker.current) {
      meCircle.current = L.circle(ll, { radius: Math.min(me.acc, 2000), color: '#1a73e8', weight: 1, fillColor: '#1a73e8', fillOpacity: 0.12, interactive: false }).addTo(g);
      meMarker.current = L.marker(ll, { icon, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(g);
    } else {
      meCircle.current!.setLatLng(ll).setRadius(Math.min(me.acc, 2000));
      meMarker.current.setLatLng(ll).setIcon(icon);
    }
  }, [me?.lat, me?.lon, me?.acc, me?.heading, moving, stale]);

  // Seguir: al activar, centra con zoom de calle; luego acompaña cada lectura nueva.
  useEffect(() => {
    const m = map.current;
    if (!m || !me || !follow) return;
    if (!centeredOnce.current) {
      centeredOnce.current = true;
      const z = m.getZoom();
      m.setView([me.lat, me.lon], Number.isFinite(z) ? Math.min(Math.max(z, 15), 17) : 16);
    } else m.panTo([me.lat, me.lon], { animate: true, duration: 0.5 });
  }, [follow, me?.lat, me?.lon]);

  useEffect(() => { if (!locating) setFollow(false); }, [locating]);

  const locateClick = () => {
    if (!locating) { onLocate?.(); setFollow(true); centeredOnce.current = false; return; }
    centeredOnce.current = false;
    setFollow(true);
  };
  const locLabel = !locating ? 'Mostrar mi ubicación' : follow ? 'Siguiendo tu ubicación' : 'Centrar en mi ubicación';

  useEffect(() => {
    const g = vehLayer.current;
    if (!g) return;
    g.clearLayers();
    for (const v of vehicles || []) {
      const icon = L.divIcon({ className: 'veh', html: `<span style="display:block;width:22px;height:22px;border-radius:6px;background:#${/^[0-9A-Fa-f]{6}$/.test(line.color) ? line.color : '0F1B2D'};border:2px solid #fff;box-shadow:0 0 0 1px #0f1b2d"></span>`, iconSize: [22, 22] });
      // Texto del feed insertado como texto (nunca como HTML) para evitar inyección.
      const box = document.createElement('div');
      const t = document.createElement('strong'); t.textContent = `Unidad ${v.label || v.id}`; box.appendChild(t);
      const meta = document.createElement('div'); meta.className = 'small';
      meta.textContent = `GPS oficial de Metrobús${v.timestamp ? ` · reportó a las ${fmtTime(v.timestamp * 1000)}` : ''}`;
      box.appendChild(meta);
      L.marker([v.lat, v.lon], { icon, keyboard: false, title: `Unidad ${v.label || v.id}` }).bindPopup(box, POPUP_OPTS).addTo(g);
    }
  }, [vehicles, line]);

  const hasCoords = line.directions.some((d) => d.stops.some((s) => s.lat != null));
  return (
    <div>
      <div className="map-wrap">
        <div ref={el} className={`map${small ? ' small' : ''}`} role="region" aria-label={`Mapa de ${line.name}. La lista de paradas de abajo tiene la misma información.`} />
        {onLocate && (
          <button type="button" className={`locate-btn${locating && follow ? ' following' : ''}`} onClick={locateClick} aria-label={locLabel} aria-pressed={Boolean(locating && follow)} title={locLabel}>
            <Icon name="locate" size={24} />
          </button>
        )}
      </div>
      <div className="map-legend">
        <span className="chip est">Mapa del recorrido programado · no muestra unidades en vivo{vehicles?.length ? ' (excepto GPS Metrobús)' : ''}</span>
        {DEMO && <span>En la demo no se muestra el mapa de calles: solo el trazo y las paradas.</span>}
        {me && <span>{stale ? 'Punto gris: tu última ubicación conocida (sin señal reciente).' : `Punto azul: tu ubicación (±${Math.round(me.acc)} m)${follow ? ', el mapa te sigue' : ''}.`}</span>}
        {shapeError && <span>No se pudo cargar el trazo; se muestran solo las paradas.</span>}
        {shapes && !shapes.some((s) => s.path) && hasCoords && <span>Sin trazo publicado: se muestran solo las paradas.</span>}
        {line.directions.some((d) => d.stops.some((s) => s.approx)) && <span>Ubicaciones con borde punteado: aproximadas.</span>}
      </div>
    </div>
  );
}
