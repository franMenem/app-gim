import { expect, test } from 'vitest'
import raw from '../../vercel.json?raw'

const config = JSON.parse(raw)

test('Vercel construye con Vite y manda /api a Python antes de caer en la app', () => {
  // without "framework", Vercel detects FastAPI and sends every request to Python
  expect(config.framework).toBe('vite')
  expect(config.rewrites).toEqual([
    { source: '/api/(.*)', destination: '/api/index' },
    { source: '/((?!assets/).*)', destination: '/index.html' },
  ])
})

// a file that is no longer there has to give 404: with `index.html` the service worker would store the page in its
// place
const toApp = (path: string) => new RegExp(`^${config.rewrites[1].source}$`).test(path)

test.each(['/', '/rutina', '/rutinas/agregar', '/cuenta/link', '/historial/press%20inclinado%2030.5', '/assets', '/dia/assets/1'])(
  '%s sigue abriendo la app', (path) => expect(toApp(path)).toBe(true))

test.each(['/assets/index-abc123.js', '/assets/barlow-latin-400-normal.woff2'])(
  '%s no cae en index.html', (path) => expect(toApp(path)).toBe(false))

const excluded = '{node_modules,dist,src,e2e,public,data,docs,scripts}/**'

test('la función de la cola dura como mucho 60 s y la despierta la cola `avisos`, sin tope de simultáneos', () => {
  expect(config.functions['api/cola.py']).toEqual({
    maxDuration: 60,
    excludeFiles: excluded,
    experimentalTriggers: [{ type: 'queue/v2beta', topic: 'avisos' }],
  })
  expect(config.functions['api/index.py'].excludeFiles).toBe(excluded)
})

test('cada 6 horas el horario publica en la misma cola', () => {
  expect(config.schedules).toEqual({ 'avisos-plan': { schedule: '0 */6 * * *', topic: 'avisos' } })
})
