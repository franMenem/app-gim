import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { NAVIGATE_FALLBACK_DENYLIST } from './pwa-fallback'

const BACKGROUND = '#0E141A'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // La versión nueva espera: se aplica desde Inicio y solo si no hay una sesión abierta.
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png', 'icono.svg', 'ejemplo-rutina.csv'],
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
        // Todo se guarda al instalar: la app, las fuentes (solo woff2, que es lo que usa Safari) y el CSV de ejemplo.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,csv,webmanifest}'],
        // Cualquier ruta de la app abre sin conexión (también las que llevan un punto, como un ejercicio "press 30.5"); solo los archivos estáticos no caen en index.html.
        navigateFallback: 'index.html',
        navigateFallbackDenylist: NAVIGATE_FALLBACK_DENYLIST,
        cleanupOutdatedCaches: true,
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
