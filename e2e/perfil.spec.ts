import { expect, test, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import { allSaved, closeDevices, count, Device, dump, enterAs, importRoutine, kill, startApi, startDay, tickNext, uploaded } from './apoyo'

/*
 * El perfil de punta a punta: una lesión que se responde al terminar, el peso corporal, un ejercicio marcado, un RM
 * solo de lastre que se revisa y los mismos kilos en el segundo dispositivo. Todos los datos son inventados.
 * Puertos propios (cómo se arma, en `apoyo.ts`).
 */
test.setTimeout(120_000)
test.describe.configure({ mode: 'default' })

const API_PORT = 8360
/** Un nombre largo y sin espacios, que no puede ensanchar ninguna pantalla. */
const INJURY = 'Muñecaizquierdaconnombrelarguisimoyxxxxx'
const API = `http://127.0.0.1:${API_PORT}`
const EXERCISE = 'Fondosenparalelasconlastreypausaextralarguisima'

const rutina = {
  name: 'dominadas.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(`dia,bloque,ejercicio,series,reps,carga\nLunes,Fuerza,Dominadas,3,5,85%\nLunes,Fuerza,${EXERCISE},3,8,70%\n`),
}

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

const card = (page: Page) => page.getByRole('article', { name: 'Dominadas' })

/** Guarda la hoja del RM; recién abierta ignora el botón. */
async function saveMax(page: Page): Promise<void> {
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await page.getByRole('button', { name: 'Guardar RM' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

/** Las capturas a 390 y 320 px, sin desplazamiento horizontal. */
async function shoot(page: Page, name: string): Promise<void> {
  const original = page.viewportSize()!
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: original.height })
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${name} a ${width}`).toBeLessThanOrEqual(width)
    await test.info().attach(`${name}-${width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
  }
  await page.setViewportSize(original)
}

test('lesión, peso, ejercicio marcado y RM revisado, iguales en el segundo dispositivo', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', 4361, API)
  await enterAs(page, 'ana')
  await importRoutine(page, rutina)

  // un RM cargado antes de marcar el ejercicio queda como solo de lastre
  await startDay(page, 'lunes')
  await card(page).getByRole('button', { name: 'Cargar RM' }).click()
  await page.getByLabel('RM (kg)').fill('30')
  await saveMax(page)

  await page.goto('/cuenta')
  await page.getByRole('button', { name: 'Perfil' }).click()
  await page.getByRole('button', { name: '+ Agregar lesión' }).click()
  await page.getByLabel('Nombre').fill(INJURY)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await page.getByRole('button', { name: INJURY }).click()
  await shoot(page, 'hoja-lesion')
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.getByLabel('Peso (kg)').fill('80')
  await page.getByRole('button', { name: 'Guardar peso' }).click()
  await expect.poll(() => count(page, 'bodyWeights')).toBe(1)

  await page.goto('/historial/dominadas')
  await page.getByRole('switch', { name: 'Con peso corporal' }).click()
  await expect.poll(() => count(page, 'bodyweightExercises')).toBe(1)
  await expect(page.getByText('Este RM es solo del lastre: no cuenta tu peso.')).toBeVisible()
  await shoot(page, 'ejercicio-sin-revisar')
  await page.getByRole('region', { name: 'Tu RM' }).getByRole('button', { name: 'Revisar' }).click()
  await shoot(page, 'hoja-revisar')
  await saveMax(page)
  await expect(page.getByText('RM: 110 kg en total. Hoy pesás 80 kg.')).toBeVisible()
  await shoot(page, 'ejercicio')

  await page.goto('/')
  await page.getByRole('button', { name: /^Seguir/ }).click()
  await expect(card(page).getByText('85% de tu RM: 110 kg en total. Hoy pesás 80 kg.')).toBeVisible()
  await expect(card(page).getByRole('button', { name: /la que sigue: 12,5 kg/ })).toBeVisible()
  await shoot(page, 'dia')
  await tickNext(page)
  for (const [route, ready] of [['/rutina', EXERCISE], ['/progreso', 'Progreso'], [`/historial/${EXERCISE.toLowerCase()}`, 'Con peso corporal']]) {
    await page.goto(route)
    await expect(page.getByText(ready).first()).toBeVisible()
    await shoot(page, `nombre-largo${route}`)
  }
  await page.goto('/')
  await page.getByRole('button', { name: /^Seguir/ }).click()

  await page.getByRole('link', { name: 'Terminar sesión' }).click()
  await page.getByRole('button', { name: `Subir dolor de ${INJURY.toLowerCase()}` }).click()
  await shoot(page, 'cierre')
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()

  await page.goto('/perfil')
  await shoot(page, 'perfil')
  await page.goto('/cuenta')
  await allSaved(page)
  await uploaded(page)

  const compu = await Device.open(browser, 'compu', 4362, API)
  await enterAs(compu.page, 'ana')
  expect(await dump(compu.page)).toEqual(await dump(page))
  await compu.page.goto('/historial/dominadas')
  await expect(compu.page.getByText('30 kg de lastre')).toBeVisible()
  await expect(compu.page.getByText('RM: 110 kg en total. Hoy pesás 80 kg.')).toBeVisible()
})
