import { expect, test, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import {
  allSaved, closeDevices, count, Device, dump, enterAs, importRoutine, kill, sections, startApi, startDay, uploaded,
} from './apoyo'

/*
 * El RM de punta a punta: la rutina pide porcentajes, se carga el RM, se entrena más pesado, el cierre propone subirlo
 * y el segundo dispositivo de la cuenta muestra los mismos kilos. Puertos propios (cómo se arma, en `apoyo.ts`).
 */
test.setTimeout(120_000)
// comparten los puertos: de a uno
test.describe.configure({ mode: 'default' })

const API_PORT = 8310
const API = `http://127.0.0.1:${API_PORT}`

const rutina = {
  name: 'porcentajes.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    'dia,bloque,ejercicio,series,reps,carga\n' +
    'Lunes,Fuerza,Sentadilla,3,5,75%\n' +
    'Lunes,Fuerza,Press banca,3,5,Sem 1-2: 70% · Sem 3-4: 75%\n',
  ),
}

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

const card = (page: Page, name: string) => page.getByRole('article', { name })

async function loadMax(page: Page, exercise: string, kg: string): Promise<void> {
  await card(page, exercise).getByRole('button', { name: 'Cargar RM' }).click()
  const sheet = page.getByRole('dialog', { name: `Tu RM de ${exercise}` })
  await sheet.getByLabel('RM (kg)').fill(kg)
  // recién abierta la hoja ignora "Guardar RM": sería el segundo toque de un toque doble
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await sheet.getByRole('button', { name: 'Guardar RM' }).click()
  await expect(sheet).toHaveCount(0)
}

/** Registra la serie que sigue con otro peso: mantenerla presionada abre el editor. */
async function liftNext(page: Page, kg: string): Promise<void> {
  const before = await count(page, 'setLogs')
  await page.getByRole('button', { name: /la que sigue/ }).click({ delay: 700 })
  await page.getByLabel('Peso (kg)').fill(kg)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect.poll(() => count(page, 'setLogs')).toBe(before + 1)
}

test('un toque doble sobre "Cargar RM" no guarda el estimado', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', 4311, API)
  await enterAs(page, 'ana')
  await importRoutine(page, rutina)
  await startDay(page, 'lunes')
  await liftNext(page, '55')

  const button = card(page, 'Sentadilla').getByRole('button', { name: 'Cargar RM' })
  const sheet = page.getByRole('dialog', { name: 'Tu RM de Sentadilla' })
  const save = sheet.getByRole('button', { name: 'Guardar RM' })
  const center = async (locator: typeof button) => {
    const box = (await locator.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  // dónde queda "Guardar RM", para poner "Cargar RM" justo ahí
  await button.tap()
  const target = await center(save)
  await sheet.getByRole('button', { name: 'Cancelar' }).click()
  // con lugar de sobra para desplazar la página en cualquier sentido
  await page.evaluate(() => { document.querySelector('main')!.style.paddingBlock = '100vh' })
  const from = await center(button)
  await page.evaluate((dy) => window.scrollBy(0, dy), from.y - target.y)
  const spot = await center(button)

  await page.touchscreen.tap(spot.x, spot.y)
  await expect(save).toBeVisible()
  const second = (await save.boundingBox())!
  expect(spot.y).toBeGreaterThan(second.y)
  expect(spot.y).toBeLessThan(second.y + second.height)
  await page.touchscreen.tap(spot.x, spot.y)

  await page.waitForTimeout(DOUBLE_TAP_MS)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByLabel('RM (kg)')).not.toHaveValue('')
  expect(await count(page, 'exerciseMaxes')).toBe(0)
})

test('del porcentaje de la rutina a los kilos, y del entrenamiento al RM nuevo en los dos dispositivos', async ({ browser }) => {
  const iphone = await Device.open(browser, 'iphone', 4311, API)
  const page = iphone.page
  await enterAs(page, 'ana')

  await page.goto('/rutinas/agregar')
  const input = page.getByLabel('Archivo CSV de la rutina')
  await expect(input).toBeEnabled()
  await input.setInputFiles(rutina)
  await page.getByLabel('Duración en semanas (opcional)').fill('4')
  await page.getByRole('button', { name: 'Guardar rutina' }).click()
  await expect(page.getByText('Rutina guardada. Ya está en uso.')).toBeVisible()

  await startDay(page, 'lunes')
  const squat = card(page, 'Sentadilla')
  await expect(squat.getByText('Falta tu RM para calcular los kilos')).toBeVisible()
  await loadMax(page, 'Sentadilla', '61')
  await expect(squat.getByText('75% de tu RM de 61 kg')).toBeVisible()
  await expect(squat.getByRole('button', { name: 'Serie 1, la que sigue: 45 kg por 5' })).toBeVisible()
  // por semanas: la primera pide 70%. El que no sigue está plegado
  await page.getByRole('button', { name: /Press banca/ }).click()
  await loadMax(page, 'Press banca', '40')
  await expect(card(page, 'Press banca').getByText('70% de tu RM de 40 kg')).toBeVisible()
  await expect(card(page, 'Press banca').getByRole('button', { name: 'Serie 1: 27,5 kg por 5' })).toBeVisible()

  for (let i = 0; i < 3; i++) await liftNext(page, '55')

  await page.getByRole('link', { name: 'Terminar sesión' }).click()
  const proposals = page.getByRole('region', { name: '¿Actualizás tu RM?' })
  const proposal = proposals.getByRole('listitem', { name: 'Sentadilla' })
  await expect(proposal.getByText('61 → 64 kg')).toBeVisible()
  await expect(proposal.getByText('Tu carga (75%) pasa de 45 a 47,5 kg.')).toBeVisible()
  await expect(proposals.getByRole('listitem')).toHaveCount(1)
  await proposal.getByRole('button', { name: 'Actualizar' }).click()
  await expect(proposal.getByText('RM actualizado a 64 kg')).toBeVisible()
  await page.getByRole('button', { name: 'Terminar sin responder' }).click()
  await expect(page.getByText('Te toca')).toBeVisible()

  await sections(page).getByRole('link', { name: 'Rutina', exact: true }).click()
  await expect(page.getByText('Con tu RM: 47,5 kg')).toBeVisible()
  await expect(page.getByText('Esta semana: 27,5 kg')).toBeVisible()

  await startDay(page, 'lunes')
  await expect(squat.getByText('75% de tu RM de 64 kg')).toBeVisible()
  // los kilos salen del RM, no de los 55 de la sesión anterior
  await expect(squat.getByRole('button', { name: 'Serie 1, la que sigue: 47,5 kg por 5' })).toBeVisible()
  await page.getByRole('button', { name: 'Descartar sesión' }).click()

  await sections(page).getByRole('link', { name: 'Progreso' }).click()
  const row = page.getByRole('link', { name: /Sentadilla/ })
  await expect(row).toContainText('55 kg × 5')
  await expect(row).toContainText('RM 64 kg')
  await row.click()
  const max = page.getByRole('region', { name: 'Tu RM' })
  await expect(max.getByText('64 kg', { exact: true })).toBeVisible()
  await expect(max.getByText(/· estimado$/)).toBeVisible()
  await page.getByRole('button', { name: 'RM estimado' }).click()
  await expect(page.getByRole('img', { name: /^RM estimado por sesión: .*64 kg.*Tu RM: 64 kg$/ })).toBeVisible()

  await page.goto('/cuenta')
  await allSaved(page)
  await uploaded(page)

  const compu = await Device.open(browser, 'compu', 4312, API)
  await enterAs(compu.page, 'ana')
  expect((await dump(compu.page)).exerciseMaxes).toEqual((await dump(page)).exerciseMaxes)
  expect((await dump(compu.page)).exerciseMaxes).toHaveLength(3)
  await startDay(compu.page, 'lunes')
  await expect(card(compu.page, 'Sentadilla').getByText('75% de tu RM de 64 kg')).toBeVisible()
  await expect(card(compu.page, 'Sentadilla').getByRole('button', { name: 'Serie 1, la que sigue: 47,5 kg por 5' })).toBeVisible()
  await compu.page.getByRole('button', { name: /Press banca/ }).click()
  await expect(card(compu.page, 'Press banca').getByText('70% de tu RM de 40 kg')).toBeVisible()
})

// FUN-5 va a sumar "Comida": la quinta se clona acá para saber hoy que entra
test('el menú aguanta cinco pestañas a 320 px sin cortar ninguna', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', 4311, API)
  await enterAs(page, 'ana')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  const links = sections(page).getByRole('link')
  await expect(links).toHaveCount(4)
  await sections(page).evaluate((nav) => {
    const fifth = nav.lastElementChild!.cloneNode(true) as HTMLElement
    fifth.querySelector('span')!.textContent = 'Comida'
    nav.append(fifth)
  })
  await expect(links).toHaveCount(5)

  const cut = await links.evaluateAll((all) => all.filter((a) => a.scrollWidth > a.clientWidth).map((a) => a.textContent))
  expect(cut).toEqual([])
  expect(await sections(page).evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true)
  const lines = await sections(page).getByText('Mis rutinas', { exact: true }).first().evaluate((span) => {
    const range = document.createRange()
    range.selectNodeContents(span)
    return range.getClientRects().length
  })
  expect(lines).toBe(1)
})
