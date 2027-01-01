import { describe, expect, test } from 'vitest'
import { NAVIGATE_FALLBACK_DENYLIST } from '../../pwa-fallback'

const denied = (path: string) => NAVIGATE_FALLBACK_DENYLIST.some((pattern) => pattern.test(path))

describe('offline fallback (index.html)', () => {
  test.each([
    '/', '/rutina', '/rutinas', '/cierre', '/descanso', '/dia/3f2a9c1e-7b1d-4e0a-9d52-0f6c9d7e1a11',
    '/editar/3f2a9c1e-7b1d-4e0a-9d52-0f6c9d7e1a11', '/editar/nuevo',
    '/historial/press%20banca',
    // an exercise with a dot in its name is not a file: it has to open offline
    '/historial/press%20inclinado%2030.5', '/historial/remo%20en%20t.2', '/historial/curl%20a%201.5%20manos',
  ])('%s opens index.html', (path) => expect(denied(path)).toBe(false))

  test.each([
    '/ejemplo-rutina.csv', '/icono.svg', '/pwa-192x192.png', '/favicon.ico', '/manifest.webmanifest', '/sw.js',
    '/assets/index-abc123.js', '/assets/index-abc123.css', '/assets/barlow-latin-400-normal.woff2', '/assets/zxing_reader-abc123.wasm', '/datos.json', '/LEEME.TXT',
  ])('%s is a file: it does not fall back to index.html', (path) => expect(denied(path)).toBe(true))

  // /api belongs to the server: with no signal it has to fail, never answer with the app
  test.each(['/api/health', '/api/login', '/api/sync', '/api/figures/usage'])(
    '%s belongs to the server: it does not fall back to index.html', (path) => expect(denied(path)).toBe(true))

  test('an app route that only starts similarly still opens the app', () => expect(denied('/apis')).toBe(false))
})
