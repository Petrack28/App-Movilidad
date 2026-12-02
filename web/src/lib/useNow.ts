import { useEffect, useState } from 'react';

/** Reloj que avanza cada `ms` mientras el componente está montado. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}
