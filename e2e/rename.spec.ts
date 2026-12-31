import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import {
  allSaved, closeDevices, Device, dump, enterAs, finishSession, importRoutine, kill, noSideScroll, sections, sized,
  startApi, startDay, tickNext, uploaded,
} from './support'

/*
 * Renaming an exercise end to end: it is logged, the 1RM is entered, the name is corrected, the history and the kilos
 * stay, the second device sees the same and "Separar" undoes it. The sheets, at 390 and 320 px. Its own ports.
 */
test.setTimeout(120_000)
test.describe.configure({ mode: 'default' })

const API_PORT = 8340
const API = `http://127.0.0.1:${API_PORT}`

const routineFile = {
  name: 'nombres.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    'dia,bloque,ejercicio,series,reps,carga\n' +
    'Lunes,Fuerza,Sentadila,3,5,75%\n' +
    'Martes,Fuerza,Sentadila,3,5,70%\n' +
    'Martes,Fuerza,Press banca,3,5,60%\n',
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

async function fits(page: Page, box: Locator): Promise<void> {
  await noSideScroll(page)
  const cut = await box.evaluate((root) => {
    const edge = root.getBoundingClientRect()
    return [root, ...Array.from(root.querySelectorAll('*'))]
      .filter((el) => {
        const { left, right, width } = el.getBoundingClientRect()
        if (width === 0) return false
        // a text that does not break does not enlarge its box: it shows in that its content does not fit
        return left < edge.left - 0.5 || right > edge.right + 0.5 || (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
      })
      .map((el) => `${el.tagName} ${el.textContent}`)
  })
  expect(cut).toEqual([])
}

/** From "Rutina": opens the editor of the first exercise with that name and saves the new one. */
async function rename(page: Page, from: string, to: string): Promise<void> {
  await page.goto('/rutina')
  await page.getByRole('button', { name: 'Editar', exact: true }).click()
  await page.getByRole('link', { name: `Editar ${from}` }).first().click()
  await page.getByLabel('Nombre').fill(to)
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
}

/** The sheet, just opened, ignores the answer: it would be the second tap of a double tap. */
async function answer(page: Page, sheet: Locator, name: RegExp | string): Promise<void> {
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await sheet.getByRole('button', { name }).click()
  await expect(sheet).toHaveCount(0)
}

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`correcting a name keeps history, 1RM and kilos on both devices, and it can be split off, at ${width} px`, async ({ browser }, info) => {
    const { page } = await Device.open(browser, 'iphone', 4340, API, undefined, sized(width, height))
    await enterAs(page, 'ana')
    await importRoutine(page, routineFile)
    await startDay(page, 'lunes')
    await page.getByRole('article', { name: 'Sentadila' }).getByRole('button', { name: 'Cargar RM' }).click()
    const max = page.getByRole('dialog', { name: 'Tu RM de Sentadila' })
    await max.getByLabel('RM (kg)').fill('80')
    await answer(page, max, 'Guardar RM')
    await tickNext(page)
    await finishSession(page)

    await rename(page, 'Sentadila', 'Sentadilla')
    const sheet = page.getByRole('dialog', { name: 'Cambiaste el nombre' })
    await expect(sheet.getByText('Tiene 1 sesión y un RM de 80 kg.')).toBeVisible()
    await expect(sheet.getByText('Se cambia en 2 lugares: Lunes y Martes.')).toBeVisible()
    await fits(page, sheet)
    await page.screenshot({ path: info.outputPath('hoja.png') })
    await answer(page, sheet, /Sí, solo cambia el nombre/)

    await expect(page.getByText('Con tu RM: 60 kg')).toBeVisible()
    await sections(page).getByRole('link', { name: 'Progreso' }).click()
    const row = page.getByRole('link', { name: /Sentadilla/ })
    await expect(row).toContainText('RM 80 kg')
    await row.click()
    await expect(page.getByText('Historial · 1 sesión')).toBeVisible()

    await page.goto('/cuenta')
    await allSaved(page)
    await uploaded(page)
    const computer = await Device.open(browser, 'computer', 4341, API)
    await enterAs(computer.page, 'ana')
    expect((await dump(computer.page)).exerciseAliases).toEqual((await dump(page)).exerciseAliases)
    await computer.page.goto('/progreso')
    await computer.page.getByRole('link', { name: /Sentadilla/ }).click()
    await expect(computer.page.getByText('Historial · 1 sesión')).toBeVisible()

    const former = computer.page.getByRole('region', { name: 'Nombres anteriores' })
    await former.getByRole('button', { name: 'Separar Sentadila' }).click()
    await computer.page.setViewportSize({ width: 320, height: 568 })
    await fits(computer.page, former)
    await computer.page.screenshot({ path: info.outputPath('separar-320.png'), fullPage: true })
    await former.getByRole('button', { name: 'Separar', exact: true }).click()
    await expect(former).toHaveCount(0)
    await expect(computer.page.getByText('Historial · 0 sesiones')).toBeVisible()
    await uploaded(computer.page)

    await page.goto('/cuenta')
    await allSaved(page)
    await expect.poll(async () => (await dump(page)).exerciseAliases).toEqual([])
  })
}

test('a name that already has history warns before merging', async ({ browser }, info) => {
  const { page } = await Device.open(browser, 'iphone', 4340, API, undefined, sized(320, 568))
  await enterAs(page, 'ana')
  await importRoutine(page, routineFile)
  await startDay(page, 'lunes')
  await tickNext(page)
  await finishSession(page)

  await rename(page, 'Press banca', 'Sentadila')
  const sheet = page.getByRole('dialog', { name: 'Ya tenés "Sentadila"' })
  await expect(sheet.getByText('"Press banca" no tiene nada anotado en este teléfono.')).toBeVisible()
  await fits(page, sheet)
  await page.screenshot({ path: info.outputPath('juntar-320.png') })
})

test('with long names without spaces, nothing sticks out at 320 px and the warning can be seen whole', async ({ browser }, info) => {
  const long = 'Sentadillabulgaraconmancuernasydeficitenescalon'
  const { page } = await Device.open(browser, 'iphone', 4340, API, undefined, sized(320, 568))
  await enterAs(page, 'ana')
  await importRoutine(page, routineFile)
  await startDay(page, 'lunes')
  await tickNext(page)
  await finishSession(page)

  await rename(page, 'Sentadila', long)
  const sheet = page.getByRole('dialog', { name: 'Cambiaste el nombre' })
  await fits(page, sheet)
  await answer(page, sheet, /Sí, solo cambia el nombre/)
  await page.goto('/progreso')
  await page.getByRole('link', { name: new RegExp(long) }).click()
  await page.getByRole('button', { name: 'Separar Sentadila' }).click()
  const former = page.getByRole('region', { name: 'Nombres anteriores' })
  await fits(page, former)

  // the long case: merging with a name that already has history
  await rename(page, 'Press banca', long)
  const join = page.getByRole('dialog', { name: `Ya tenés "${long}"` })
  await fits(page, join)
  const warning = join.getByText(/^Si los juntás/)
  await warning.scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('juntar-largo-320.png') })
  // the title scrolls with the rest: if it stayed fixed, on this screen there would be no room left to read
  // WebKit 27 clips the scrolling box at whole pixels and leaves fractions of a pixel outside: 0.99 of the warning's
  // height is less than the half pixel that the check below already allows
  await expect(warning).toBeInViewport({ ratio: 0.99 })
  const shown = await warning.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const scroller = el.parentElement!.getBoundingClientRect()
    return box.top >= scroller.top - 0.5 && box.bottom <= scroller.bottom + 0.5 && scroller.height >= 150
  })
  expect(shown).toBe(true)
})
