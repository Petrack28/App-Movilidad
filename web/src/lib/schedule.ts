// Estimación por horario GTFS: nunca da una hora exacta inventada. Devuelve el intervalo
// programado (rango si hay varios servicios), la franja horaria y la fuente.
import type { Line, Stop } from './types';
import { cdmxNow, DAY_NAMES } from './time';

export type Estimate =
  | { kind: 'no-data'; reason: string }
  | { kind: 'in-service'; minH: number; maxH: number; window: [number, number]; day: string; travel: number | null }
  | { kind: 'out-of-service'; nextStart: number | null; firstLast: [number, number] | null; day: string; travel: number | null };

export function estimate(line: Line, dir: number, stop: Stop | null, date = new Date()): Estimate {
  if (!Object.keys(line.schedule).length) return { kind: 'no-data', reason: 'Esta línea no tiene horarios ni frecuencias publicados en el GTFS.' };
  const { weekday, secs } = cdmxNow(date);
  const travel = stop?.t ?? null;
  const today = line.schedule[`${dir}:${weekday}`] || [];
  const yesterday = line.schedule[`${dir}:${(weekday + 6) % 7}`] || [];

  // Hora a la que tendría que haber salido de la terminal una unidad que llega ahora a la parada.
  const origin = secs - (travel ?? 0);
  const candidates: [number, number, number][] = [
    ...today.map(([s, e, h]) => [s, e, h] as [number, number, number]),
    // Servicios del día anterior que terminan después de medianoche (horas > 24:00 en GTFS)
    ...yesterday.filter(([, e]) => e > 86400).map(([s, e, h]) => [s - 86400, e - 86400, h] as [number, number, number]),
  ];
  const matching = candidates.filter(([s, e]) => origin >= s && origin <= e);
  const day = DAY_NAMES[weekday];

  if (!today.length && !matching.length) {
    return { kind: 'out-of-service', nextStart: null, firstLast: null, day, travel };
  }
  if (matching.length) {
    const hs = matching.map((m) => m[2]);
    const window: [number, number] = [Math.min(...matching.map((m) => m[0])), Math.max(...matching.map((m) => m[1]))];
    return { kind: 'in-service', minH: Math.min(...hs), maxH: Math.max(...hs), window, day, travel };
  }
  const next = today.filter(([s]) => s > origin).map(([s]) => s + (travel ?? 0)).sort((a, b) => a - b)[0] ?? null;
  const firstLast: [number, number] = [Math.min(...today.map((t) => t[0])), Math.max(...today.map((t) => t[1]))];
  return { kind: 'out-of-service', nextStart: next, firstLast, day, travel };
}

export const fmtHeadway = (minH: number, maxH: number) => {
  const a = Math.round(minH / 60), b = Math.round(maxH / 60);
  return a === b ? `cada ~${a} min` : `cada ${a}–${b} min`;
};
