import { expect, test, type Browser, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { appendFile, cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  closeDevices, Device, enterAs, finishSession, importRoutine, kill, ROUTINE_CSV, sections, startApi, startDay, tickNext,
} from './support'

/*
 * The update notice, with a real service worker. Each test serves its own copy of `dist`: changing
 * one byte of `sw.js` is, for the browser, a newly deployed version.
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
  // signing in reloads the page: by this point the service worker serves it
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  return page
}

/** Another version is deployed and the app, which was in the background, becomes visible again. */
async function publishAndComeBack(page: Page): Promise<void> {
  await appendFile(join(site, 'sw.js'), '\n// otra versión\n')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

const banner = (page: Page) => page.getByText('Hay una versión nueva', { exact: true })
const waiting = (page: Page) =>
  page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting))

test('on coming back to the app the banner appears; tapping it reloads updated and still signed in', async ({ browser }) => {
  const page = await inside(browser)
  await page.goto('/')
  await expect(page.getByText('Te toca')).toBeVisible()
  await expect(banner(page)).toHaveCount(0)

  await publishAndComeBack(page)
  await expect(banner(page)).toBeVisible({ timeout: 30_000 })
  // it did not reload by itself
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

test('with a workout open it does not appear; on finishing it, it does', async ({ browser }) => {
  const page = await inside(browser)
  await startDay(page, 'lunes')
  await tickNext(page) // with no sets there is nothing to finish
  await page.goto('/')
  await expect(page.getByText('Sesión en curso', { exact: true })).toBeVisible()

  await publishAndComeBack(page)
  await expect.poll(() => waiting(page), { timeout: 30_000 }).toBe(true)
  await expect(banner(page)).toHaveCount(0)
  // without reloading: with a new load the browser could activate the waiting version
  await sections(page).getByRole('link', { name: 'Mis rutinas' }).click()
  await expect(page.getByRole('heading', { name: 'Mis rutinas' })).toBeVisible()
  await expect(banner(page)).toHaveCount(0)

  await sections(page).getByRole('link', { name: 'Hoy' }).click()
  await page.getByRole('button', { name: 'Seguir lunes' }).click()
  await finishSession(page)
  await expect(banner(page)).toBeVisible()
})
