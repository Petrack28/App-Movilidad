import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { DEMO } from './lib/router';
import App from './App';
import './styles.css';

let applyUpdate: (() => void) | null = null;
const updateListeners = new Set<(v: boolean) => void>();

if (!DEMO && 'serviceWorker' in navigator) {
  const update = registerSW({
    immediate: true,
    onNeedRefresh() { updateListeners.forEach((l) => l(true)); },
  });
  applyUpdate = () => update(true);
}

function Root() {
  const [needRefresh, setNeedRefresh] = useState(false);
  useEffect(() => { updateListeners.add(setNeedRefresh); return () => { updateListeners.delete(setNeedRefresh); }; }, []);
  return <App updateSW={{ needRefresh, apply: () => applyUpdate?.() }} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
