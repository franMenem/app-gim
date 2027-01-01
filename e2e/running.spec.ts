import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { allSaved, closeDevices, count, Device, enterAs, finishSession, importRoutine, kill, noSideScroll, sized, startApi, startDay } from './support'

/*
 * Runs end to end (made-up data). The setup is in `support.ts`. They run serially because they share ports.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8370
const USER = 'duenia'

const routine = (running: string) => ({
  name: 'rondas.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(`dia,bloque,ejercicio,series,reps\nLunes,Principal,${running},8,400 m\nLunes,Fuerza,Remo,3,10\n`),
})
const ROUTINE = routine('Ronda lunar')
/** A long name widens the selector in WebKit. */
const LONG_NAME = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

async function connected(browser: Browser, kind: 'iphone' | 'computer', options?: BrowserContextOptions): Promise<Device> {
  const port = kind === 'iphone' ? 4370 : 4371
  const device = await Device.open(browser, kind, port, `http://127.0.0.1:${API_PORT}`, undefined, options)
  await enterAs(device.page, USER)
  return device
}

/** Six intervals of 400 m in 1:45 with 90 s of rest, from the form already open. */
async function sixIntervals(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pasadas' }).click()
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Una pasada más' }).click()
  await page.getByRole('textbox', { name: 'Cada una (m)' }).fill('400')
  await page.getByRole('textbox', { name: 'Minutos' }).fill('1')
  await page.getByRole('textbox', { name: 'Segundos' }).fill('45')
  await page.getByRole('textbox', { name: 'Pausa (seg)' }).fill('90')
}

test('intervals from a day tick the exercise; a standalone one logged offline shows up on the other device', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const page = iphone.page
  await importRoutine(page, ROUTINE)
  await startDay(page, 'lunes')

  await page.getByRole('link', { name: 'Anotar carrera' }).click()
  await page.getByRole('combobox', { name: '¿Qué ejercicio era?' }).selectOption({ label: 'Ronda lunar' })
  await expect(page.getByText('Se van a marcar 8 series')).toBeVisible()
  await sixIntervals(page)
  await expect(page.getByText('Total: 2,4 km en 10:30 · 4:23 /km (sin pausas)')).toBeVisible()
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page).toHaveURL(/\/dia\//)
  await expect.poll(() => count(page, 'setLogs')).toBe(8)
  await expect(page.getByText('1 de 2 ejercicios', { exact: false })).toBeVisible()
  await finishSession(page)

  await iphone.offline()
  await page.getByRole('link', { name: 'Anotar carrera' }).click()
  await page.getByRole('textbox', { name: 'Nombre' }).fill('Rodaje')
  await page.getByRole('textbox', { name: 'Distancia (km)' }).fill('5')
  await page.getByRole('textbox', { name: 'Minutos' }).fill('31')
  await page.getByRole('textbox', { name: 'Segundos' }).fill('20')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect.poll(() => count(page, 'runs')).toBe(2)
  await iphone.online()
  await page.goto('/cuenta')
  await allSaved(page)

  const computer = await connected(browser, 'computer')
  await computer.page.goto('/correr')
  await expect(computer.page.getByText('6 × 400 m · 10:30 · 4:23 /km')).toBeVisible()
  await expect(computer.page.getByText('5 km · 31:20 · 6:16 /km')).toBeVisible()
})

for (const width of [390, 320]) {
  test(`with a long-named exercise nothing overflows, at ${width} px`, async ({ browser }) => {
    const iphone = await connected(browser, 'iphone', sized(width, 640))
    const page = iphone.page
    await importRoutine(page, routine(LONG_NAME))
    await startDay(page, 'lunes')
    await noSideScroll(page)

    await page.getByRole('link', { name: 'Anotar carrera' }).click()
    const select = page.getByRole('combobox', { name: '¿Qué ejercicio era?' })
    await select.selectOption({ label: 'Ronda lunar con…el barrio norte' })
    await expect(page.getByText(LONG_NAME, { exact: true })).toBeVisible()
    await sixIntervals(page)
    await noSideScroll(page)
    // the focus ring fits whole: nothing wrapping the selector clips it. It is checked without focusing it: in
    // Linux WebKit, after `focus()` the clicks further down land outside the window
    expect(await select.evaluate((el) => {
      const clipped: string[] = []
      for (let node = el.parentElement; node; node = node.parentElement) {
        if (getComputedStyle(node).overflowX !== 'visible') clipped.push(node.tagName)
      }
      return clipped
    })).toEqual([])
    await page.getByRole('button', { name: 'Cambiar una por una' }).click()
    await noSideScroll(page)
    // in the narrow row the numbers can still be read whole
    for (const label of ['Metros', 'Minutos', 'Segundos']) {
      const box = page.getByRole('group', { name: 'Pasada 1' }).getByRole('textbox', { name: label })
      expect(await box.evaluate((el: HTMLInputElement) => el.scrollWidth - el.clientWidth), label).toBe(0)
    }
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page).toHaveURL(/\/dia\//)

    await page.goto('/correr')
    await expect(page.getByRole('list', { name: 'Salidas' })).toBeVisible()
    await noSideScroll(page)
  })
}
