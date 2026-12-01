// Utilidades de hora en la zona de la Ciudad de México (sin horario de verano desde 2022).
export const TZ = 'America/Mexico_City';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short',
});

export function cdmxParts(date = new Date()) {
  const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    ymd: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second),
    weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday),
  };
}

// Instante (Date) de las 23:59:59 del día CDMX al que pertenece `date`.
export function endOfCdmxDay(date) {
  const p = cdmxParts(date);
  const secsLeft = 24 * 3600 - (p.hour * 3600 + p.minute * 60 + p.second) - 1;
  return new Date(date.getTime() + secsLeft * 1000);
}
