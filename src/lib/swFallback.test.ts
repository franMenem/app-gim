import { describe, expect, test } from 'vitest'
import { NAVIGATE_FALLBACK_DENYLIST } from '../../pwa-fallback'

const denied = (path: string) => NAVIGATE_FALLBACK_DENYLIST.some((pattern) => pattern.test(path))

describe('fallback sin conexión (index.html)', () => {
  test.each([
    '/', '/rutina', '/rutinas', '/cierre', '/descanso', '/dia/3f2a9c1e-7b1d-4e0a-9d52-0f6c9d7e1a11',
    '/editar/3f2a9c1e-7b1d-4e0a-9d52-0f6c9d7e1a11', '/editar/nuevo',
    '/historial/press%20banca',
    // un ejercicio con punto en el nombre no es un archivo: tiene que abrir sin conexión
    '/historial/press%20inclinado%2030.5', '/historial/remo%20en%20t.2', '/historial/curl%20a%201.5%20manos',
  ])('%s abre index.html', (path) => expect(denied(path)).toBe(false))

  test.each([
    '/ejemplo-rutina.csv', '/icono.svg', '/pwa-192x192.png', '/favicon.ico', '/manifest.webmanifest', '/sw.js',
    '/assets/index-abc123.js', '/assets/index-abc123.css', '/assets/barlow-latin-400-normal.woff2', '/assets/zxing_reader-abc123.wasm', '/datos.json', '/LEEME.TXT',
  ])('%s es un archivo: no cae en index.html', (path) => expect(denied(path)).toBe(true))

  // /api es del servidor: sin señal tiene que fallar, nunca responder con la app
  test.each(['/api/health', '/api/login', '/api/sync', '/api/figures/usage'])(
    '%s es del servidor: no cae en index.html', (path) => expect(denied(path)).toBe(true))

  test('una ruta de la app que solo empieza parecido sigue abriendo la app', () => expect(denied('/apis')).toBe(false))
})
