import { useState } from 'react';
import { GEO_DEMO_MSG, geoSupported, isStale, setLocationEnabled, useGeolocation } from '../lib/geo';
import { useNow } from '../lib/useNow';
import { ago } from '../lib/time';

/** Estado de "mi ubicación" debajo de un mapa, con opción de apagarla. */
export function useLocate() {
  const geo = useGeolocation();
  const [note, setNote] = useState<string | null>(null);
  const onLocate = () => {
    if (!geoSupported()) { setNote(GEO_DEMO_MSG); return; }
    setNote(null);
    setLocationEnabled(true);
  };
  return { geo, onLocate, note, me: geo.fix };
}

export function LocationStatus({ geo, note }: { geo: ReturnType<typeof useGeolocation>; note: string | null }) {
  const now = useNow(5000);
  const stale = isStale(geo.fix, now);
  const msg = note
    ?? (geo.enabled && geo.status === 'waiting' ? 'Buscando tu ubicación…' : null)
    ?? (geo.message && geo.status !== 'unsupported' ? geo.message : null);
  if (!msg && !geo.enabled) return null;
  return (
    <p className="small loc-status" role="status">
      {msg ?? (geo.fix
        ? stale ? `Sin señal de ubicación desde ${ago(new Date(geo.fix.at).toISOString(), now)}. Se muestra la última conocida.`
          : `Tu ubicación está activa (±${Math.round(geo.fix.acc)} m).`
        : null)}
      {geo.enabled && <> <button type="button" className="btn ghost inline" onClick={() => setLocationEnabled(false)}>Apagar ubicación</button></>}
    </p>
  );
}
