import { expect, test, type Browser, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { appendFile, cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  closeDevices, Device, enterAs, finishSession, importRoutine, kill, ROUTINE_CSV, sections, startApi, startDay, tickNext,
} from './support'

/*
 * El cartel para actualizar, con un service worker de verdad. Cada prueba sirve su propia copia de `dist`: cambiarle
 * un byte a `sw.js` es, para el navegador, una versión nueva publicada.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const PORT = 4188
const API_PORT = 8794

let api: ChildProcess | undefined
let site: string

test.beforeEach(async () => {
  api = await startApi(API_PORT)
  site = await mkdtemp(join(tmpdir(), 'app-gimnasio-dist-'))
  await cp(resolve('dist'), site, { recursive: true })
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
  await rm(site, { recursive: true, force: true })
})

async function inside(browser: Browser): Promise<Page> {
  const { page } = await Device.open(browser, 'iphone', PORT, `http://127.0.0.1:${API_PORT}`, site)
  await enterAs(page, 'ana')
  await importRoutine(page, ROUTINE_CSV)
  // entrar recarga la página: a esta altura la atiende el service worker
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  return page
}

/** Se publica otra versión y la app, que estaba de fondo, vuelve a verse. */
async function publishAndComeBack(page: Page): Promise<void> {
  await appendFile(join(site, 'sw.js'), '\n// otra versión\n')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

const banner = (page: Page) => page.getByText('Hay una versión nueva', { exact: true })
const waiting = (page: Page) =>
  page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))

test('al volver a la app aparece el cartel; al tocarlo se recarga actualizada y con la cuenta abierta', async ({ browser }) => {
  const page = await inside(browser)
  await page.goto('/')
  await expect(page.getByText('Te toca')).toBeVisible()
  await expect(banner(page)).toHaveCount(0)

  await publishAndComeBack(page)
  await expect(banner(page)).toBeVisible({ timeout: 30_000 })
  // no se recargó sola
  await page.evaluate(() => Object.assign(window, { notReloaded: true }))
  await page.waitForTimeout(1_000)
  expect(await page.evaluate(() => 'notReloaded' in window)).toBe(true)
  expect(await waiting(page)).toBe(true)

  await page.getByRole('button', { name: 'Actualizar' }).click()
  await page.waitForFunction(() => !('notReloaded' in window), undefined, { timeout: 30_000 })

  await expect(page.getByText('Te toca')).toBeVisible()
  await expect(banner(page)).toHaveCount(0)
  expect(await waiting(page)).toBe(false)
  await sections(page).getByRole('link', { name: 'Mis rutinas' }).click()
  await page.getByRole('link', { name: 'Tu cuenta' }).click()
  await expect(page.getByText('ana', { exact: true })).toBeVisible()
})

test('con un entrenamiento abierto no aparece; al terminarlo, sí', async ({ browser }) => {
  const page = await inside(browser)
  await startDay(page, 'lunes')
  await tickNext(page) // sin ninguna serie no hay nada que terminar
  await page.goto('/')
  await expect(page.getByText('Sesión en curso', { exact: true })).toBeVisible()

  await publishAndComeBack(page)
  await expect.poll(() => waiting(page), { timeout: 30_000 }).toBe(true)
  await expect(banner(page)).toHaveCount(0)
  // sin recargar: con una carga nueva el navegador podría activar la versión en espera
  await sections(page).getByRole('link', { name: 'Mis rutinas' }).click()
  await expect(page.getByRole('heading', { name: 'Mis rutinas' })).toBeVisible()
  await expect(banner(page)).toHaveCount(0)

  await sections(page).getByRole('link', { name: 'Hoy' }).click()
  await page.getByRole('button', { name: 'Seguir lunes' }).click()
  await finishSession(page)
  await expect(banner(page)).toBeVisible()
})
