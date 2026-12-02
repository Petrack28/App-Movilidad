#!/usr/bin/env node
// Arma la demo publicable: un HTML con el JS y el CSS en línea, más data/ (catálogo y trazos)
// como archivos junto a la página. Salida: web/dist-demo/page.html + web/dist-demo/data/
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'web/dist-demo');
execSync('npx vite build --config web/vite.demo.config.ts --mode demo', { cwd: ROOT, stdio: 'inherit' });

const assets = path.join(OUT, 'assets');
const files = fs.readdirSync(assets);
const js = files.filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(assets, f), 'utf8'));
const css = files.filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(assets, f), 'utf8'));
if (js.length !== 1) throw new Error(`Se esperaba un solo JS, hay ${js.length}`);
const safe = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1');

// Ajustes para el marco de claude.ai: tema explícito, márgenes seguros laterales y barra fija.
const frameCss = `
:root[data-theme='dark'] {
  color-scheme: dark;
  --bg: #0a111d; --surface: #121c2c; --surface-2: #1a2639; --text: #e9eef6; --text-2: #aab6c8;
  --border: #2a3a54; --accent: #8db4ff; --accent-text: #0a111d; --focus: #8db4ff; --shadow: none;
  --st-suspension-bg: #3d1416; --st-suspension-fg: #ffc9c9; --st-suspension-dot: #ff6b6b;
  --st-avisos-bg: #3a2a08; --st-avisos-fg: #ffe1a3; --st-avisos-dot: #ffb020;
  --st-sin-avisos-bg: #14294a; --st-sin-avisos-fg: #c4dafc; --st-sin-avisos-dot: #6d9be0;
  --st-sin-revision-bg: #232b38; --st-sin-revision-fg: #cdd4df; --st-sin-revision-dot: #8c97a8;
  --live-bg: #10331f; --live-fg: #b5ecc9; --chart-bar: #5b8def;
}
:root[data-theme='dark'] .sys-text { color: var(--text); }
.app { padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.topbar { top: env(safe-area-inset-top, 0px); padding-top: 8px;
  margin-left: calc(-1 * max(16px, env(safe-area-inset-left, 0px))); margin-right: calc(-1 * max(16px, env(safe-area-inset-right, 0px)));
  padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
body::before { content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px); z-index: 1001; background: var(--bg); }
.bottom-nav { padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.map { background: var(--surface-2); }
`;

const page = `<title>Monitoreo CDMX</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="description" content="Trolebús, Metrobús y Metro de la Ciudad de México: líneas, paradas, sentidos y estimación por horario. Versión demo.">
<style>
${safe(css.join('\n'))}
${frameCss}
</style>
<div id="root"><p style="padding:24px 16px;font-family:system-ui,sans-serif">Cargando Monitoreo CDMX…</p></div>
<script type="module">
${safe(js[0])}
</script>
`;
fs.writeFileSync(path.join(OUT, 'page.html'), page);

// Datos junto a la página
fs.cpSync(path.join(ROOT, 'web/public/data'), path.join(OUT, 'data'), { recursive: true });
fs.rmSync(path.join(OUT, 'index.html'), { force: true });
fs.rmSync(assets, { recursive: true, force: true });
const size = (p) => (fs.statSync(p).size / 1024).toFixed(0) + ' KB';
console.log('page.html', size(path.join(OUT, 'page.html')), '| data/', fs.readdirSync(path.join(OUT, 'data/shapes')).length, 'trazos');
