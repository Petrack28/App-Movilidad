// Registro de recorridos: cuánto se espera en la parada, cuánto se tarda a bordo y
// cuánto entre cada par de paradas, para comparar días y horas después.
// Se guarda primero en el dispositivo; luego se copia al servidor (app instalada) o a
// la base de datos privada de la página (demo en claude.ai).
import { useSyncExternalStore } from 'react';
import type { Catalog, Line, Stop } from './types';
import { cdmxNow, TZ } from './time';

export interface TripEvent { stopId: string; stopName: string; seq: number; at: string; source: 'gps' | 'manual' }
export type TripStatus = 'waiting' | 'riding' | 'done' | 'cancelled';
export interface Trip {
  id: string;
  v: 1;
  lineId: string;
  dir: number;
  toward: string;
  originStopId: string;
  originName: string;
  originSeq: number;         // posición de la parada de origen en el sentido
  startedAt: string;          // llegó a la parada (o subió, si no esperó)
  boardedAt: string | null;   // subió
  endedAt: string | null;     // bajó
  events: TripEvent[];        // paso por paradas, en orden; el primero es la de origen
  status: TripStatus;
  weekday: number;            // 0 = lunes, hora CDMX al iniciar
  hour: number;
  updatedAt: string;
}

const KEY = 'monitoreo-cdmx:trips:v1';
const MAX_TRIPS = 1000;

let trips: Trip[] = load();
const listeners = new Set<() => void>();
type Syncer = { save: (t: Trip) => Promise<void>; remove: (id: string) => Promise<void> };
let syncer: Syncer | null = null;
export let syncError: string | null = null;

// Declarada como función (no const) para que exista cuando load() corre al importar el módulo.
function ISO(x: unknown) { return typeof x === 'string' && !Number.isNaN(Date.parse(x)); }
/** Valida un recorrido leído del dispositivo o del respaldo; los dañados se descartan. */
export function validTrip(t: unknown): t is Trip {
  const o = t as Trip;
  return !!o && typeof o === 'object' && o.v === 1 && typeof o.id === 'string' && typeof o.lineId === 'string'
    && Number.isInteger(o.dir) && typeof o.originStopId === 'string' && typeof o.originName === 'string'
    && ['waiting', 'riding', 'done'].includes(o.status) && ISO(o.startedAt) && ISO(o.updatedAt)
    && (o.boardedAt == null || ISO(o.boardedAt)) && (o.endedAt == null || ISO(o.endedAt))
    && Array.isArray(o.events) && o.events.every((e) => e && typeof e.stopId === 'string' && typeof e.stopName === 'string' && Number.isInteger(e.seq) && ISO(e.at))
    && (o.status !== 'done' || (o.events.length > 0 && ISO(o.boardedAt) && ISO(o.endedAt)))
    && Number.isInteger(o.weekday) && Number.isInteger(o.hour) && (Number.isInteger(o.originSeq) || o.originSeq === undefined);
}

function load(): Trip[] {
  try {
    const r = localStorage.getItem(KEY); const v = r ? JSON.parse(r) : [];
    return Array.isArray(v) ? v.filter(validTrip).map((t) => ({ ...t, originSeq: Number.isInteger(t.originSeq) ? t.originSeq : -1 })) : [];
  } catch { return []; }
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(trips)); } catch { /* sin almacenamiento: queda en memoria */ }
  listeners.forEach((l) => l());
}
function put(t: Trip, sync = true) {
  const i = trips.findIndex((x) => x.id === t.id);
  if (i >= 0) trips = [...trips.slice(0, i), t, ...trips.slice(i + 1)];
  else trips = [...trips, t].slice(-MAX_TRIPS);
  persist();
  if (sync && syncer) syncer.save(t).then(() => { syncError = null; }, (e) => { syncError = (e as Error).message; listeners.forEach((l) => l()); });
}

export function setSyncer(s: Syncer | null) { syncer = s; trips = [...trips]; listeners.forEach((l) => l()); /* refresca dónde se guardan */ }
/** Une recorridos guardados en otro lado (servidor o base de datos de la página) con los locales. */
export function mergeRemote(remote: Trip[]) {
  let changed = false;
  for (const r of remote) {
    if (!validTrip(r)) continue;
    const local = trips.find((t) => t.id === r.id);
    if (!local || local.updatedAt < r.updatedAt) { trips = [...trips.filter((t) => t.id !== r.id), r]; changed = true; }
  }
  if (changed) { trips.sort((a, b) => a.startedAt.localeCompare(b.startedAt)); persist(); }
}

export function useTrips() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => trips);
}
export const getTrips = () => trips;
export const activeTrip = (list = trips) => list.find((t) => t.status === 'waiting' || t.status === 'riding') ?? null;

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const iso = (d = new Date()) => d.toISOString();
const seqOf = (line: Line, dir: number, stopId: string) => line.directions.find((d) => d.dir === dir)?.stops.findIndex((s) => s.id === stopId) ?? -1;

export function startTrip(line: Line, dir: number, stop: Stop, opts: { boarded: boolean }, now = new Date()) {
  if (activeTrip()) throw new Error('Ya tienes un recorrido en curso. Termínalo o cancélalo antes de iniciar otro.');
  const d = line.directions.find((x) => x.dir === dir);
  if (!d) throw new Error('Sentido inválido');
  const { weekday, secs } = cdmxNow(now);
  const t: Trip = {
    id: newId(), v: 1, lineId: line.id, dir, toward: d.to,
    originStopId: stop.id, originName: stop.name, originSeq: seqOf(line, dir, stop.id),
    startedAt: iso(now), boardedAt: opts.boarded ? iso(now) : null, endedAt: null,
    events: opts.boarded ? [{ stopId: stop.id, stopName: stop.name, seq: seqOf(line, dir, stop.id), at: iso(now), source: 'manual' }] : [],
    status: opts.boarded ? 'riding' : 'waiting',
    weekday, hour: Math.floor(secs / 3600), updatedAt: iso(now),
  };
  put(t);
  return t;
}

export function boardTrip(now = new Date()) {
  const t = activeTrip();
  if (!t || t.status !== 'waiting') return null;
  const n: Trip = { ...t, status: 'riding', boardedAt: iso(now), updatedAt: iso(now),
    events: [{ stopId: t.originStopId, stopName: t.originName, seq: t.originSeq, at: iso(now), source: 'manual' }] };
  put(n);
  return n;
}

/** Registra el paso por una parada posterior a la última marcada. Devuelve false si no aplica. */
export function markStop(line: Line, stop: Stop, source: 'gps' | 'manual', now = new Date()) {
  const t = activeTrip();
  if (!t || t.status !== 'riding' || t.lineId !== line.id) return false;
  const seq = seqOf(line, t.dir, stop.id);
  const last = t.events.at(-1);
  const lastSeq = last ? last.seq : t.originSeq;
  if (seq < 0 || seq <= lastSeq) return false;
  put({ ...t, updatedAt: iso(now), events: [...t.events, { stopId: stop.id, stopName: stop.name, seq, at: iso(now), source }] });
  return true;
}

/** Momento de la última acción registrada en el recorrido. */
export const lastActivity = (t: Trip) => Math.max(...[t.startedAt, t.boardedAt, t.events.at(-1)?.at].filter(Boolean).map((x) => Date.parse(x as string)));
/** Recorrido abierto sin actividad por más de 3 h: probablemente se olvidó tocar "Me bajé". */
export const FORGOTTEN_MS = 3 * 3600 * 1000;
export const isForgotten = (t: Trip | null, now = Date.now()) => !!t && now - lastActivity(t) > FORGOTTEN_MS;

/** Termina el recorrido. Con `atLastStop`, la hora de bajada es la de la última parada registrada. */
export function finishTrip(now = new Date(), opts: { atLastStop?: boolean } = {}) {
  const t = activeTrip();
  if (!t) return null;
  if (t.status === 'waiting') { cancelTrip(); return null; }
  const end = opts.atLastStop && t.events.length ? t.events.at(-1)!.at : iso(now);
  const done: Trip = { ...t, status: 'done', endedAt: end, updatedAt: iso(now) };
  put(done);
  return done;
}

export function cancelTrip() {
  const t = activeTrip();
  if (!t) return;
  trips = trips.filter((x) => x.id !== t.id);
  persist();
  syncer?.remove(t.id).catch(() => {});
}

export function deleteTrip(id: string) {
  trips = trips.filter((x) => x.id !== id);
  persist();
  syncer?.remove(id).catch(() => {});
}

// ---------- Análisis ----------
const secsBetween = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 1000;
export const BANDS = [
  { id: 'madrugada', label: 'Madrugada (0–6 h)', from: 0, to: 6 },
  { id: 'manana', label: 'Mañana (6–10 h)', from: 6, to: 10 },
  { id: 'mediodia', label: 'Mediodía (10–16 h)', from: 10, to: 16 },
  { id: 'tarde', label: 'Tarde (16–20 h)', from: 16, to: 20 },
  { id: 'noche', label: 'Noche (20–24 h)', from: 20, to: 24 },
] as const;
export const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export interface Agg { n: number; avg: number | null; min: number | null; max: number | null }
const agg = (xs: number[]): Agg => (xs.length ? { n: xs.length, avg: xs.reduce((a, b) => a + b, 0) / xs.length, min: Math.min(...xs), max: Math.max(...xs) } : { n: 0, avg: null, min: null, max: null });

export interface SegmentStat { fromId: string; fromName: string; toId: string; toName: string; observed: Agg; programmed: number | null; excess: number | null }
export interface RouteStats {
  key: string; lineId: string; dir: number; toward: string; originName: string; destName: string;
  ride: Agg; wait: Agg;
  byWeekday: Agg[]; byBand: Agg[];
  segments: SegmentStat[];
}

/** Tiempos a bordo, espera, por día de la semana, por franja y por tramo, de recorridos terminados. */
export function computeStats(list: Trip[], catalog: Pick<Catalog, 'lines'>): RouteStats[] {
  const done = list.filter((t) => t.status === 'done' && t.boardedAt && t.endedAt && t.events.length >= 1);
  const groups = new Map<string, Trip[]>();
  for (const t of done) {
    const dest = t.events.at(-1)!;
    const key = `${t.lineId}|${t.dir}|${t.originStopId}|${dest.stopId}`;
    groups.set(key, [...(groups.get(key) || []), t]);
  }
  const out: RouteStats[] = [];
  for (const [key, ts] of groups) {
    const line = catalog.lines.find((l) => l.id === ts[0].lineId);
    const stops = line?.directions.find((d) => d.dir === ts[0].dir)?.stops ?? [];
    const prog = (id: string) => stops.find((s) => s.id === id)?.t ?? null;
    const ride = (t: Trip) => secsBetween(t.boardedAt!, t.endedAt!) / 60;
    const segs = new Map<string, { fromId: string; fromName: string; toId: string; toName: string; xs: number[] }>();
    for (const t of ts) for (let i = 1; i < t.events.length; i++) {
      const a = t.events[i - 1], b = t.events[i];
      const k = `${a.stopId}>${b.stopId}`;
      const s = segs.get(k) || { fromId: a.stopId, fromName: a.stopName, toId: b.stopId, toName: b.stopName, xs: [] };
      s.xs.push(secsBetween(a.at, b.at)); segs.set(k, s);
    }
    const segments: SegmentStat[] = [...segs.values()].map((s) => {
      const pa = prog(s.fromId), pb = prog(s.toId);
      const programmed = pa != null && pb != null && pb >= pa ? pb - pa : null;
      const observed = agg(s.xs);
      return { fromId: s.fromId, fromName: s.fromName, toId: s.toId, toName: s.toName, observed, programmed, excess: programmed != null && observed.avg != null ? observed.avg - programmed : null };
    });
    segments.sort((x, y) => (y.excess ?? -Infinity) - (x.excess ?? -Infinity));
    out.push({
      key, lineId: ts[0].lineId, dir: ts[0].dir, toward: ts[0].toward, originName: ts[0].originName, destName: ts[0].events.at(-1)!.stopName,
      ride: agg(ts.map(ride)),
      wait: agg(ts.filter((t) => t.startedAt !== t.boardedAt).map((t) => secsBetween(t.startedAt, t.boardedAt!) / 60)),
      byWeekday: WEEKDAYS.map((_, d) => agg(ts.filter((t) => t.weekday === d).map(ride))),
      byBand: BANDS.map((b) => agg(ts.filter((t) => t.hour >= b.from && t.hour < b.to).map(ride))),
      segments,
    });
  }
  return out.sort((a, b) => b.ride.n - a.ride.n);
}

// ---------- Exportación ----------
const csvCell = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const localTime = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/** Una fila por tramo entre paradas (y una fila de espera), lista para Excel o Python. */
export function toCSV(list: Trip[], catalog: Pick<Catalog, 'lines'>) {
  const head = ['recorrido_id', 'linea_id', 'sentido_hacia', 'dia_semana', 'fecha_inicio_cdmx', 'tipo', 'desde', 'hasta', 'inicio_cdmx', 'fin_cdmx', 'segundos', 'programado_segundos', 'fuente_marca'];
  const rows = [head.join(',')];
  for (const t of list.filter((x) => x.status === 'done')) {
    const stops = catalog.lines.find((l) => l.id === t.lineId)?.directions.find((d) => d.dir === t.dir)?.stops ?? [];
    const prog = (id: string) => stops.find((s) => s.id === id)?.t ?? null;
    const base = [t.id, t.lineId, t.toward, WEEKDAYS[t.weekday], localTime(t.startedAt)];
    if (t.boardedAt && t.startedAt !== t.boardedAt) rows.push([...base, 'espera', t.originName, t.originName, localTime(t.startedAt), localTime(t.boardedAt), Math.round(secsBetween(t.startedAt, t.boardedAt)), '', 'manual'].map(csvCell).join(','));
    for (let i = 1; i < t.events.length; i++) {
      const a = t.events[i - 1], b = t.events[i];
      const pa = prog(a.stopId), pb = prog(b.stopId);
      rows.push([...base, 'tramo', a.stopName, b.stopName, localTime(a.at), localTime(b.at), Math.round(secsBetween(a.at, b.at)), pa != null && pb != null ? pb - pa : '', b.source].map(csvCell).join(','));
    }
  }
  return rows.join('\n') + '\n';
}

/** Solo para pruebas. */
export function __reset(list: Trip[] = []) { trips = list; listeners.forEach((l) => l()); }
