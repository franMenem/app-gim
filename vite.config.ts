import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { NAVIGATE_FALLBACK_DENYLIST } from './pwa-fallback'

const BACKGROUND = '#0E141A'
// El servidor de la API en local. Las pruebas del navegador y `npm run local-cloud` levantan el suyo en otro puerto.
const API_TARGET = process.env.API_TARGET ?? 'http://localhost:8000'

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(new Date().toISOString()) },
  // En local, /api va al servidor en Python (`npm run api`). `vite preview` hereda este proxy.
  server: {
    proxy: { '/api': API_TARGET },
    watch: { ignored: ['**/.venv/**', '**/__pycache__/**', '**/.pytest_cache/**', '**/.local-cloud/**'] },
  },
  plugins: [
    react(),
    VitePWA({
      // La versión nueva espera: la app no se recarga sola con un entrenamiento de por medio (ver `lib/pwa.ts`).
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
        // Todo se guarda al instalar: la app y las fuentes (solo woff2, que es lo que usa Safari); el CSV de ejemplo viaja dentro del código. El wasm es el lector de códigos de barras.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,webmanifest,wasm}'],
        // Menos el lector de PDF (pdf.js y su worker): pesa mucho y se baja recién al usarlo, con señal.
        globIgnores: ['**/node_modules/**/*', '**/assets/pdf-*.js', '**/assets/pdf.worker*'],
        // Cualquier ruta de la app abre sin conexión (también las que llevan un punto, como un ejercicio "press 30.5"); solo los archivos estáticos no caen en index.html.
        navigateFallback: 'index.html',
        navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
        cleanupOutdatedCaches: true,
        // Los avisos: mostrar la notificación y abrir la app al tocarla.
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
