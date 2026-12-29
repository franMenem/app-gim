import { expect, test } from 'vitest'
import raw from '../../vercel.json?raw'

const config = JSON.parse(raw)

test('Vercel construye con Vite y manda /api a Python antes de caer en la app', () => {
  // sin "framework", Vercel detecta FastAPI y le manda todos los pedidos a Python
  expect(config.framework).toBe('vite')
  expect(config.rewrites).toEqual([
    { source: '/api/(.*)', destination: '/api/index' },
    { source: '/((?!assets/).*)', destination: '/index.html' },
  ])
})

// un archivo que ya no está tiene que dar 404: con `index.html` el service worker guardaría la página en su lugar
const toApp = (path: string) => new RegExp(`^${config.rewrites[1].source}$`).test(path)

test.each(['/', '/rutina', '/rutinas/agregar', '/cuenta/link', '/historial/press%20inclinado%2030.5', '/assets', '/dia/assets/1'])(
  '%s sigue abriendo la app', (path) => expect(toApp(path)).toBe(true))

test.each(['/assets/index-abc123.js', '/assets/barlow-latin-400-normal.woff2'])(
  '%s no cae en index.html', (path) => expect(toApp(path)).toBe(false))
