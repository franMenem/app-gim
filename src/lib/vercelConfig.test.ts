import { expect, test } from 'vitest'
import raw from '../../vercel.json?raw'

const config = JSON.parse(raw)

test('Vercel builds with Vite and sends /api to Python before falling back to the app', () => {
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
  '%s still opens the app', (path) => expect(toApp(path)).toBe(true))

test.each(['/assets/index-abc123.js', '/assets/barlow-latin-400-normal.woff2'])(
  '%s does not fall back to index.html', (path) => expect(toApp(path)).toBe(false))

const excluded = '{node_modules,dist,src,e2e,public,data,docs,scripts}/**'

test('the queue function lasts at most 60 s and is woken by the `avisos` queue, with no concurrency limit', () => {
  expect(config.functions['api/cola.py']).toEqual({
    maxDuration: 60,
    excludeFiles: excluded,
    experimentalTriggers: [{ type: 'queue/v2beta', topic: 'avisos' }],
  })
  expect(config.functions['api/index.py'].excludeFiles).toBe(excluded)
})

test('every 6 hours the schedule publishes to the same queue', () => {
  expect(config.schedules).toEqual({ 'avisos-plan': { schedule: '0 */6 * * *', topic: 'avisos' } })
})
