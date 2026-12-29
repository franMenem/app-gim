import { expect, test, type Browser, type Page, type ViewportSize } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { allSaved, closeDevices, count, Device, enterAs, finishSession, importRoutine, kill, startApi, startDay } from './apoyo'

/*
 * Las carreras de punta a punta (datos inventados). Cómo se arma, en `apoyo.ts`. Van en serie porque comparten puertos.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8350
const USER = 'duenia'

const routine = (running: string) => ({
  name: 'rondas.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(`dia,bloque,ejercicio,series,reps\nLunes,Principal,${running},8,400 m\nLunes,Fuerza,Remo,3,10\n`),
})
const ROUTINE = routine('Ronda lunar')
/** Un nombre largo ensancha el selector en WebKit. */
const LONG_NAME = 'Ronda lunar con cambios de ritmo en la pista del barrio norte'

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

async function connected(browser: Browser, kind: 'iphone' | 'compu', viewport?: ViewportSize): Promise<Device> {
  const port = kind === 'iphone' ? 4350 : 4351
  const device = await Device.open(browser, kind, port, `http://127.0.0.1:${API_PORT}`, undefined, viewport && { viewport })
  await enterAs(device.page, USER)
  return device
}

/** Seis pasadas de 400 m en 1:45 con 90 s de pausa, desde el formulario ya abierto. */
async function sixIntervals(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pasadas' }).click()
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Una pasada más' }).click()
  await page.getByRole('textbox', { name: 'Cada una (m)' }).fill('400')
  await page.getByRole('textbox', { name: 'Minutos' }).fill('1')
  await page.getByRole('textbox', { name: 'Segundos' }).fill('45')
  await page.getByRole('textbox', { name: 'Pausa (seg)' }).fill('90')
}

const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)

test('pasadas desde un día tildan el ejercicio; una suelta sin señal se ve en el otro dispositivo', async ({ browser }) => {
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

  const compu = await connected(browser, 'compu')
  await compu.page.goto('/correr')
  await expect(compu.page.getByText('6 × 400 m · 10:30 · 4:23 /km')).toBeVisible()
  await expect(compu.page.getByText('5 km · 31:20 · 6:16 /km')).toBeVisible()
})

test('con un ejercicio de nombre largo nada se desborda, a 320 ni a 390 px', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone', { width: 320, height: 640 })
  const page = iphone.page
  await importRoutine(page, routine(LONG_NAME))
  await startDay(page, 'lunes')
  await noOverflow(page)

  await page.getByRole('link', { name: 'Anotar carrera' }).click()
  const select = page.getByRole('combobox', { name: '¿Qué ejercicio era?' })
  await select.selectOption({ label: LONG_NAME })
  await sixIntervals(page)
  await noOverflow(page)
  await page.setViewportSize({ width: 390, height: 640 })
  await noOverflow(page)
  await page.setViewportSize({ width: 320, height: 640 })
  // el anillo de foco entra entero: nada de lo que envuelve al selector lo recorta
  await select.focus()
  expect(await select.evaluate((el) => {
    const clipped: string[] = []
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (getComputedStyle(node).overflowX !== 'visible') clipped.push(node.tagName)
    }
    return clipped
  })).toEqual([])
  await page.getByRole('button', { name: 'Cambiar una por una' }).click()
  await noOverflow(page)
  // en la fila angosta los números se siguen leyendo enteros
  for (const label of ['Metros', 'Minutos', 'Segundos']) {
    const box = page.getByRole('group', { name: 'Pasada 1' }).getByRole('textbox', { name: label })
    expect(await box.evaluate((el: HTMLInputElement) => el.scrollWidth - el.clientWidth), label).toBe(0)
  }
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page).toHaveURL(/\/dia\//)

  await page.goto('/correr')
  await expect(page.getByRole('list', { name: 'Salidas' })).toBeVisible()
  await noOverflow(page)
})
