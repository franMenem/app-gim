import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { NAVIGATE_FALLBACK_DENYLIST } from './pwa-fallback'

const BACKGROUND = '#0E141A'
// The local API server. The browser tests and `npm run local-cloud` start their own on another port.
const API_TARGET = process.env.API_TARGET ?? 'http://localhost:8000'

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(new Date().toISOString()) },
  // Locally, /api goes to the Python server (`npm run api`). `vite preview` inherits this proxy.
  server: {
    proxy: { '/api': API_TARGET },
    watch: { ignored: ['**/.venv/**', '**/__pycache__/**', '**/.pytest_cache/**', '**/.nube-local/**', '**/.local-cloud/**'] },
  },
  plugins: [
    react(),
    VitePWA({
      // The new version waits: the app does not reload itself in the middle of a workout (see `lib/pwa.ts`).
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icono.svg'],
      manifest: {
        id: '/',
        name: 'Gimnasio',
        short_name: 'Gimnasio',
        description: 'Tu rutina de gimnasio, serie por serie, sin conexión.',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        background_color: BACKGROUND,
        theme_color: BACKGROUND,
        lang: 'es-AR',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Everything is cached on install: the app and the fonts (woff2 only, which is what Safari uses); the example
        // CSV travels inside the code. The wasm is the barcode reader.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webmanifest,wasm}'],
        // Except the PDF reader (pdf.js and its worker): it is heavy and is downloaded only when first used, while
        // online.
        globIgnores: ['**/node_modules/**/*', '**/assets/pdf-*.js', '**/assets/pdf.worker*'],
        // Any app route opens offline (also those with a dot, such as an exercise "press 30.5"); only static files do
        // not fall back to index.html.
        navigateFallback: 'index.html',
        navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
        cleanupOutdatedCaches: true,
        // Reminders: show the notification and open the app when it is tapped.
        importScripts: ['avisos-sw.js'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
