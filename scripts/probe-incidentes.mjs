#!/usr/bin/env node
// Ejecutar desde una conexión en México para guardar copias reales de la página oficial de
// estado del servicio. Con ellas se escribe el parser (server/sources/incidentes.mjs).
// Uso: npm run probe:incidentes
import fs from 'node:fs';
import path from 'node:path';
import { INCIDENTES_URL } from '../server/sources/incidentes.mjs';

const out = path.resolve('data/state/incidentes');
fs.mkdirSync(out, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

for (const medio of ['stc', ...process.argv.slice(2)]) {
  const url = `${INCIDENTES_URL}?idMedioTransporte=${encodeURIComponent(medio)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'Mozilla/5.0 (monitoreo-cdmx)' } });
    const html = await res.text();
    const file = path.join(out, `${stamp}-${medio}.html`);
    fs.writeFileSync(file, html);
    console.log(`${medio}: HTTP ${res.status}, ${html.length} bytes → ${file}`);
    const opts = [...html.matchAll(/idMedioTransporte=([a-z0-9_]+)/gi)].map((m) => m[1]);
    if (opts.length) console.log('  otros medios enlazados en la página:', [...new Set(opts)].join(', '));
  } catch (e) {
    console.log(`${medio}: no respondió (${e.message}). Esta página solo responde desde México.`);
  }
}
