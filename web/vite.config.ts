import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';

const root = path.resolve(__dirname);

export default defineConfig({
  root,
  publicDir: path.join(root, 'public'),
  build: { outDir: path.join(root, 'dist'), emptyOutDir: true, target: 'es2020' },
  server: { proxy: { '/api': 'http://localhost:8080' } },
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}', 'data/catalog.json'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      manifest: {
        id: '/',
        name: 'Monitoreo CDMX',
        short_name: 'Monitoreo CDMX',
        description: 'Estado de Trolebús, Metrobús y Metro de la Ciudad de México: avisos con fuente, estimación por horario y GPS de Metrobús.',
        lang: 'es-MX',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0F1B2D',
        theme_color: '#0F1B2D',
        categories: ['travel', 'navigation', 'utilities'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Trolebús Línea 1', url: '/linea/trolebus-1', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'Todas las líneas', url: '/lineas', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
    }),
  ],
});
