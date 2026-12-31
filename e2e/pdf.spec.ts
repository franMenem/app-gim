import { expect, test, type Browser, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { appendFile, cp, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import { closeDevices, Device, enterAs, kill, noSideScroll, rows, sized, startApi, uploaded } from './apoyo'
import { inventedReport } from './informeInventado'
import { pdfFrom } from './pdfInventado'

/*
 * Un análisis desde un PDF inventado, con el lector de verdad. Puertos propios; en serie porque los comparten.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const API_PORT = 8430
const APP_PORT = 4430
const API = `http://127.0.0.1:${API_PORT}`
const REFERENCE = 'Referencia del laboratorio (copiala tal cual)'

let api: ChildProcess | undefined
let site: string | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
  if (site) await rm(site, { recursive: true, force: true })
  site = undefined
})

async function atList(browser: Browser, outDir?: string): Promise<Device> {
  const iphone = await Device.open(browser, 'iphone', APP_PORT, API, outDir, sized(390, 664))
  await enterAs(iphone.page, 'duenia')
  await openList(iphone.page)
  return iphone
}

async function openList(page: Page) {
  await page.goto('/cuenta')
  await page.getByRole('button', { name: 'Análisis', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Cargar desde un PDF' })).toBeVisible()
}

/** Toca el botón y elige el archivo en el selector que abre ese toque. */
async function pick(page: Page, buffer: Buffer, button = 'Cargar desde un PDF') {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: button }).click()
  await (await chooser).setFiles({ name: 'inventado.pdf', mimeType: 'application/pdf', buffer })
}

/** Los botones a la vista que miden menos de 44 px de alto. */
const smallButtons = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll('button, a')).filter((element) => {
    const { height } = element.getBoundingClientRect()
    return height > 0 && height < 44
  }).map((element) => element.textContent))

async function fits(page: Page, where: string) {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 664 })
    await noSideScroll(page, `${where} a ${width}`)
  }
  expect(await smallButtons(page), where).toEqual([])
}

test('desde elegir el PDF hasta guardarlo y verlo', async ({ browser }, info) => {
  const iphone = await atList(browser)
  const { page } = iphone
  await pick(page, pdfFrom(inventedReport(102)))

  await expect(page.getByText('¿Con cuáles comparo?')).toBeVisible({ timeout: 40_000 })
  await fits(page, 'sexo')
  await page.getByRole('button', { name: 'Hombres' }).click()
  await expect(page.getByText('Leí 102 resultados. Compará con el PDF antes de guardar.')).toBeFocused()
  const card = page.getByRole('group', { name: 'Lectura del PDF' })
  for (const text of [
    'Elegí qué rango usar. Si no, no se compara.', 'El informe agrega: «Matinal».', 'Aparece dos veces con datos distintos.',
    'El laboratorio indica muestra del 09/12/2026.',
  ]) await expect(card.getByText(text).first()).toBeVisible()
  await expect(card.getByText('Junté 1 renglón repetido e idéntico: Hierro.')).toBeVisible()
  await expect(page.getByLabel('Fecha de extracción')).toHaveValue('2026-12-15')
  await expect(page.getByRole('button', { name: /GPT \(ALT\).*hasta 57 · Hombres/ })).toBeVisible()
  await fits(page, 'carga')

  await card.getByRole('button', { name: /Triglicéridos/ }).click()
  await page.getByRole('group', { name: '¿Con qué rango comparo?' }).getByRole('button', { name: 'Matinal: Hasta 163' }).click()
  await expect(page.getByLabel(REFERENCE)).toHaveValue('Hasta 163')
  await fits(page, 'hoja')
  const began = Date.now()
  const typed = ' de ejemplo'
  await page.getByLabel('Nombre', { exact: true }).press('End')
  await page.getByLabel('Nombre', { exact: true }).pressSequentially(typed)
  const perKey = (Date.now() - began) / typed.length
  info.annotations.push({ type: 'ms por tecla con 102 renglones', description: perKey.toFixed(0) })
  console.log(`ms por tecla con 102 renglones: ${perKey.toFixed(0)}`)
  expect(perKey).toBeLessThan(150)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await page.waitForTimeout(DOUBLE_TAP_MS)

  // cerrada a la mitad, la tarjeta vuelve igual
  const context = page.context()
  await page.close()
  iphone.page = await context.newPage()
  await openList(iphone.page)
  await iphone.page.getByRole('button', { name: 'Seguir' }).click()
  await expect(iphone.page.getByText(/^Leí 102 resultados/)).toBeVisible()
  await iphone.page.getByLabel('Laboratorio', { exact: true }).fill('Laboratorio Ejemplo Norte')
  await iphone.page.getByRole('button', { name: 'Revisar y guardar' }).click()
  const anyway = iphone.page.getByRole('button', { name: 'Guardar igual' })
  const saved = iphone.page.getByRole('heading', { name: 'Análisis del 15/12/2026' })
  await expect(anyway.or(saved)).toBeVisible()
  if (await anyway.isVisible()) {
    await iphone.page.waitForTimeout(DOUBLE_TAP_MS)
    await anyway.click()
  }
  await expect(saved).toBeVisible()
  await expect(iphone.page.getByText(/^102 resultados/)).toBeVisible()
  await uploaded(iphone.page)

  const [report] = await rows(iphone.page, 'labReports')
  expect(report).toMatchObject({ day: '2026-12-15', source: 'pdf', lab: 'Laboratorio Ejemplo Norte' })
  const results = report.results as Array<Record<string, unknown>>
  expect(results).toHaveLength(102)
  expect([...new Set(results.flatMap(Object.keys))].sort()).toEqual(['id', 'name', 'refText', 'sample', 'unit', 'valueText'])
  expect(await rows(iphone.page, 'meta')).not.toContainEqual(expect.objectContaining({ key: 'labDraft' }))
})

test('un PDF con otro formato no carga nada', async ({ browser }) => {
  const { page } = await atList(browser)
  await pick(page, pdfFrom([[{ str: 'Un documento cualquiera', x: 40, y: 100, size: 10, width: 120 }]]))
  await expect(page.getByRole('alert')).toHaveText(
    'No reconozco este informe, así que no cargué nada. Podés cargarlo a mano.', { timeout: 40_000 })
  await expect(page.getByRole('alert')).toBeFocused()
  await fits(page, 'no reconocido')
  expect(await rows(page, 'meta')).not.toContainEqual(expect.objectContaining({ key: 'labDraft' }))
  await page.getByRole('button', { name: 'Cargar a mano' }).click()
  await expect(page.getByRole('button', { name: 'Agregar resultado' })).toBeVisible()
})

test('si no se baja el lector, al volver la señal se puede reintentar', async ({ browser }) => {
  const iphone = await atList(browser)
  const { page } = iphone
  const pdf = pdfFrom(inventedReport(14))
  await iphone.offline()
  await pick(page, pdf)
  await expect(page.getByRole('alert')).toHaveText('No se pudo bajar el lector. Probá de nuevo.', { timeout: 40_000 })
  await fits(page, 'sin lector')

  await iphone.online()
  await pick(page, pdf, 'Elegir otro')
  const question = page.getByText('¿Con cuáles comparo?')
  const reload = page.getByRole('button', { name: 'Recargar la app' })
  await expect(question.or(reload)).toBeVisible({ timeout: 40_000 })
  // hay navegadores que recuerdan la bajada fallida: ahí se sale recargando
  if (await reload.isVisible()) {
    console.log('el reintento necesitó recargar la app')
    await reload.click()
    await pick(page, pdf, 'Elegir el PDF')
  }
  await page.getByRole('button', { name: 'Hombres' }).click()
  await expect(page.getByText(/^Leí 14 resultados/)).toBeVisible()
})

test('con una versión nueva publicada, pide actualizar y después lee', async ({ browser }) => {
  site = await mkdtemp(join(tmpdir(), 'app-gimnasio-pdf-'))
  await cp(resolve('dist'), site, { recursive: true })
  const iphone = await atList(browser, site)
  const { page } = iphone
  // entrar recarga la página: a esta altura la atiende el service worker
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)

  // como al publicar: otra versión, y los archivos del lector de la anterior ya no están
  await appendFile(join(site, 'sw.js'), '\n// otra versión\n')
  const reader = (await readdir(join(site, 'assets'))).filter((name) => name.startsWith('pdf'))
  expect(reader).toHaveLength(2)
  await Promise.all(reader.map((name) => rm(join(site!, 'assets', name))))

  await pick(page, pdfFrom(inventedReport(14)))
  await expect(page.getByRole('alert')).toHaveText('Hay una versión nueva. Actualizá la app para leer el PDF.', { timeout: 40_000 })
  await fits(page, 'versión nueva')
  await cp(resolve('dist', 'assets'), join(site, 'assets'), { recursive: true })
  await page.evaluate(() => Object.assign(window, { sinRecargar: true }))
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await page.waitForFunction(() => !('sinRecargar' in window), undefined, { timeout: 30_000 })
  await pick(page, pdfFrom(inventedReport(14)), 'Elegir el PDF')
  await expect(page.getByText('¿Con cuáles comparo?')).toBeVisible({ timeout: 40_000 })
})
