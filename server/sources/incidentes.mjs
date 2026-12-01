// Página oficial de estado del servicio de la CDMX (Metro, Metrobús, Cablebús, STE):
//   https://incidentesmovilidad.cdmx.gob.mx/public/bandejaEstadoServicio.xhtml?idMedioTransporte=stc
// No pide clave, pero solo responde desde México y no pudimos ver su estructura desde el
// entorno de desarrollo. Para no inventar un parser, esta fuente está APAGADA por defecto:
//   1) Desde una conexión mexicana: `npm run probe:incidentes` guarda copias reales en data/state/incidentes/.
//   2) Con esas copias se escribe y prueba parseIncidentes().
//   3) Se activa con INCIDENTES_ENABLED=1.
export const INCIDENTES_URL = 'https://incidentesmovilidad.cdmx.gob.mx/public/bandejaEstadoServicio.xhtml';
// Valores de idMedioTransporte confirmados en una fuente: solo "stc" (Metro). Los demás se
// descubren con el sondeo, no se suponen.
export const KNOWN_MEDIOS = { stc: 'metro' };

export function isEnabled(env = process.env) {
  return env.INCIDENTES_ENABLED === '1';
}

export function parseIncidentes() {
  throw new Error('Parser de incidentesmovilidad pendiente: falta validar con una copia real de la página tomada desde México.');
}
