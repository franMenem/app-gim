/*
 * Lámina para revisar a ojo los croquis: cada ejercicio en pose inicial, intermedia y final.
 *
 *   node scripts/lamina-croquis.mjs salida.png [texto|texto para filtrar por nombre] [columnas]
 *
 * Necesita Playwright (`@playwright/test` del proyecto). Se puede indicar otro navegador con CHROMIUM_PATH.
 */
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const [output = 'lamina-croquis.png', filter = '', columns = '2'] = process.argv.slice(2)

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
const load = (path) => vite.ssrLoadModule(path)
const { FIGURES } = await load('/src/domain/figures/catalog.ts')
const { frameBox, scene } = await load('/src/domain/figures/scene.ts')
const { frameAt, stillFrame } = await load('/src/domain/figures/timeline.ts')
await vite.close()

const COLORS = { body: '#E9EEF3', far: '#647484', gear: '#5B9BFF', care: '#F2A93B', floor: '#3A4858' }
const attrs = (s) => `stroke="${COLORS[s.tone]}" stroke-width="${s.width}"${s.dash ? ` stroke-dasharray="${s.dash}"` : ''}`
const draw = (s) =>
  s.type === 'line'
    ? `<polyline points="${s.points.map((p) => p.join(',')).join(' ')}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${attrs(s)}/>`
    : `<circle cx="${s.center[0]}" cy="${s.center[1]}" r="${s.r}" fill="${s.fill === 'surface' ? '#16202A' : s.fill ? COLORS[s.tone] : 'none'}" ${attrs(s)}/>`
const svg = (figure, frame) => {
  const box = frameBox(figure)
  return `<svg width="260" height="200" style="background:#121A22" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">${scene(figure, frame).map(draw).join('')}</svg>`
}

/** Inicio, mitad del primer tramo y la pose que se muestra quieta. */
function cells(figure) {
  const first = figure.phases.find((p) => p.to !== 0 && p.seconds > 0)
  const before = figure.phases.slice(0, figure.phases.indexOf(first)).reduce((sum, p) => sum + p.seconds, 0)
  const middle = first ? frameAt(figure, before + first.seconds / 2) : stillFrame(figure, 0)
  return [stillFrame(figure, 0), middle, stillFrame(figure, figure.still)].map((frame) => svg(figure, frame))
}

// El filtro es parte del nombre; con varios, separados por `|`.
const wanted = filter.toLowerCase().split('|')
const list = FIGURES.filter((f) => wanted.some((w) => f.name.toLowerCase().includes(w)))
const html = `<body style="margin:0;padding:12px;background:#0E141A;color:#E9EEF3;font:600 18px sans-serif;width:max-content">
<div style="display:grid;grid-template-columns:repeat(${columns},auto);gap:12px">${list
  .map((f) => `<section style="background:#16202A;border-radius:10px;padding:8px"><div>${f.name}</div><div style="display:flex;gap:4px">${cells(f).join('')}</div></section>`)
  .join('')}</div></body>`

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const page = await browser.newPage({ viewport: { width: 400, height: 300 } })
await page.setContent(html)
await page.screenshot({ path: output, fullPage: true })
await browser.close()
console.log(`${list.length} croquis en ${output}`)
