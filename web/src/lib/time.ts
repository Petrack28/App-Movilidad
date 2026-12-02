export const TZ = 'America/Mexico_City';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
});

/** Día de la semana (0 = lunes) y segundos desde medianoche en la Ciudad de México. */
export function cdmxNow(date = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday),
    secs: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second),
  };
}

export const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** "05:00", "24:00" (fin de servicio GTFS puede pasar de medianoche) */
export function hhmm(secs: number) {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const timeFmt = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateTimeFmt = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateFmt = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' });

export const fmtTime = (iso: string | number | Date) => timeFmt.format(new Date(iso));
export const fmtDateTime = (iso: string | number | Date) => dateTimeFmt.format(new Date(iso));
export const fmtDate = (iso: string | number | Date) => dateFmt.format(new Date(iso));
export const fmtGtfsDate = (d: string) => fmtDate(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T12:00:00-06:00`);

export function ago(iso: string, now = Date.now()) {
  const m = Math.round((now - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'hace menos de 1 min';
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  return `hace ${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export function minutes(secs: number) {
  if (secs > 0 && secs < 30) return 'menos de 1 min';
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 60)} h`;
}
