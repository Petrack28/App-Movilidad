// Versión demo para publicar como página estática (sin servidor ni service worker).
// Un solo archivo JS y rutas relativas; la arma scripts/build-demo.mjs.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const root = path.resolve(__dirname);

export default defineConfig({
  root,
  base: './',
  mode: 'demo',
  publicDir: false,
  resolve: { alias: { 'virtual:pwa-register': path.join(root, 'demo/pwa-register-stub.ts') } },
  build: {
    outDir: path.join(root, 'dist-demo'),
    emptyOutDir: true,
    target: 'es2020',
    assetsInlineLimit: 100000,
    cssCodeSplit: false,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  plugins: [react()],
});
