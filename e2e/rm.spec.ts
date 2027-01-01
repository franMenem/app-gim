import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import {
  activeDb, allSaved, closeDevices, count, Device, dump, enterAs, finishSession, importRoutine, kill, sections, sized, startApi,
  startDay, tickNext, uploaded,
} from './support'

/*
 * The 1RM end to end: the routine asks for percentages, the 1RM is entered, training is heavier, the closing screen
 * offers to raise it and the account's second device shows the same kilos. Also the routine's week, which moves those
 * percentages. Its own ports (the setup is in `support.ts`).
 */
test.setTimeout(120_000)
// they share the ports: one at a time
test.describe.configure({ mode: 'default' })

const API_PORT = 8310
const API = `http://127.0.0.1:${API_PORT}`

const routineFile = {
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
  // the sheet, just opened, ignores "Guardar RM": it would be the second tap of a double tap
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await sheet.getByRole('button', { name: 'Guardar RM' }).click()
  await expect(sheet).toHaveCount(0)
}

/** Logs the next set with another weight: pressing and holding it opens the editor. */
async function liftNext(page: Page, kg: string): Promise<void> {
  const before = await count(page, 'setLogs')
  await page.getByRole('button', { name: /la que sigue/ }).click({ delay: 700 })
  await page.getByLabel('Peso (kg)').fill(kg)
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect.poll(() => count(page, 'setLogs')).toBe(before + 1)
}

test('a double tap on "Cargar RM" does not save the estimate', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', 4311, API)
  await enterAs(page, 'ana')
  await importRoutine(page, routineFile)
  await startDay(page, 'lunes')
  await liftNext(page, '55')

  const button = card(page, 'Sentadilla').getByRole('button', { name: 'Cargar RM' })
  const sheet = page.getByRole('dialog', { name: 'Tu RM de Sentadilla' })
  const save = sheet.getByRole('button', { name: 'Guardar RM' })
  const center = async (locator: typeof button) => {
    const box = (await locator.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  // where "Guardar RM" ends up, to put "Cargar RM" right there
  await button.tap()
  const target = await center(save)
  await sheet.getByRole('button', { name: 'Cancelar' }).click()
  // with plenty of room to scroll the page in any direction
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

test("from the routine's percentage to kilos, and from the workout to the new 1RM on both devices", async ({ browser }) => {
  const iphone = await Device.open(browser, 'iphone', 4311, API)
  const page = iphone.page
  await enterAs(page, 'ana')

  await page.goto('/rutinas/agregar')
  const input = page.getByLabel('Archivo CSV de la rutina')
  await expect(input).toBeEnabled()
  await input.setInputFiles(routineFile)
  await page.getByLabel('Duración en semanas (opcional)').fill('4')
  await page.getByRole('button', { name: 'Guardar rutina' }).click()
  await expect(page.getByText('Rutina guardada. Ya está en uso.')).toBeVisible()

  await startDay(page, 'lunes')
  const squat = card(page, 'Sentadilla')
  await expect(squat.getByText('Falta tu RM para calcular los kilos')).toBeVisible()
  await loadMax(page, 'Sentadilla', '61')
  await expect(squat.getByText('75% de tu RM de 61 kg')).toBeVisible()
  await expect(squat.getByRole('button', { name: 'Serie 1, la que sigue: 45 kg por 5' })).toBeVisible()
  // by weeks: the first asks for 70%. The one that is not up next is collapsed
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
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByText('Te toca')).toBeVisible()

  await sections(page).getByRole('link', { name: 'Rutina', exact: true }).click()
  await expect(page.getByText('Con tu RM: 47,5 kg')).toBeVisible()
  await expect(page.getByText('Esta semana: 27,5 kg')).toBeVisible()

  await startDay(page, 'lunes')
  await expect(squat.getByText('75% de tu RM de 64 kg')).toBeVisible()
  // the kilos come from the 1RM, not from the 55 of the previous session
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

  const computer = await Device.open(browser, 'computer', 4312, API)
  await enterAs(computer.page, 'ana')
  expect((await dump(computer.page)).exerciseMaxes).toEqual((await dump(page)).exerciseMaxes)
  expect((await dump(computer.page)).exerciseMaxes).toHaveLength(3)
  await startDay(computer.page, 'lunes')
  await expect(card(computer.page, 'Sentadilla').getByText('75% de tu RM de 64 kg')).toBeVisible()
  await expect(card(computer.page, 'Sentadilla').getByRole('button', { name: 'Serie 1, la que sigue: 47,5 kg por 5' })).toBeVisible()
  await computer.page.getByRole('button', { name: /Press banca/ }).click()
  await expect(card(computer.page, 'Press banca').getByText('70% de tu RM de 40 kg')).toBeVisible()
})

const byWeeks = {
  name: 'semanas.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    'dia,bloque,ejercicio,series,reps,carga\n' +
    'Lunes,Fuerza,Sentadilla,3,5,Sem 1: 70% · Sem 2: 75% · Sem 3: 80%\n' +
    'Martes,Fuerza,Press banca,3,5,Sem 1-3: 60%\n',
  ),
}

/** Neither the page nor `box` overflows sideways, and nothing inside `box` is cut off. */
async function fits(page: Page, box: Locator): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  const cut = await box.evaluate((root) => {
    const edge = root.getBoundingClientRect()
    // a `<wbr>` has no box: its measurements are all 0 and it would look like it sticks out
    return [root, ...Array.from(root.querySelectorAll('*:not(wbr)'))]
      .filter((el) => {
        const { left, right } = el.getBoundingClientRect()
        return left < edge.left - 0.5 || right > edge.right + 0.5 || (el instanceof HTMLButtonElement && el.scrollWidth > el.clientWidth)
      })
      .map((el) => el.textContent)
  })
  expect(cut).toEqual([])
}

/** Leaves the routine as the update leaves it: with no week chosen. The app does not notice until reloading. */
async function forgetWeek(page: Page): Promise<void> {
  await page.evaluate(
    (dbName) =>
      new Promise<void>((done, reject) => {
        const open = indexedDB.open(dbName)
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('routines', 'readwrite')
          const all = tx.objectStore('routines').getAll()
          all.onsuccess = () => {
            for (const { currentWeek: _week, ...routine } of all.result) tx.objectStore('routines').put(routine)
          }
          tx.oncomplete = () => { db.close(); done() }
          tx.onerror = () => reject(tx.error)
        }
      }),
    await activeDb(page),
  )
  await page.reload()
}

/** The buttons in `box` are at least 44 px on each side. */
async function tappable(box: Locator): Promise<void> {
  for (const button of await box.getByRole('button').all()) {
    const { width, height } = (await button.boundingBox())!
    expect(Math.min(width, height), await button.textContent() ?? '').toBeGreaterThanOrEqual(44)
  }
}

test('the week is chosen in Routine, and on completing the days Today asks whether to move on to the next one', async ({ browser }) => {
  // the whole e2e test at 320 px from the beginning
  const { page } = await Device.open(browser, 'iphone', 4311, API, undefined, sized(320, 640))
  expect(await page.evaluate(() => window.innerWidth)).toBe(320)
  await enterAs(page, 'ana')
  await importRoutine(page, byWeeks)
  await startDay(page, 'lunes')
  await loadMax(page, 'Sentadilla', '100')
  await expect(card(page, 'Sentadilla').getByText('70% de tu RM de 100 kg')).toBeVisible()
  await page.getByRole('button', { name: 'Descartar sesión' }).click()
  await expect(page.getByText('Te toca')).toBeVisible()

  await sections(page).getByRole('link', { name: 'Rutina', exact: true }).click()
  const week = page.getByRole('group', { name: 'Semana' })
  const less = week.getByRole('button', { name: 'Una semana menos' })
  const more = week.getByRole('button', { name: 'Una semana más' })
  await expect(week).toContainText('1 de 3')
  await expect(less).toBeDisabled()
  await expect(page.getByText('Esta semana: 70 kg')).toBeVisible()
  await more.tap()
  await expect(week).toContainText('2 de 3')
  await expect(page.getByText('Esta semana: 75 kg')).toBeVisible()
  await less.tap()
  await expect(week).toContainText('1 de 3')
  await expect(page.getByText('Esta semana: 70 kg')).toBeVisible()

  await fits(page, page.locator('header'))
  for (const button of [less, more]) {
    const box = (await button.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }

  const question = page.getByRole('region', { name: 'Semana completa' })
  for (const day of ['lunes', 'martes'] as const) {
    await startDay(page, day)
    await tickNext(page)
    await expect(question).toHaveCount(0)
    await finishSession(page)
  }
  await expect(question).toContainText('Completaste los 2 días de la semana 1.')
  await fits(page, question)
  await tappable(question)
  // still there even if the app is closed
  await page.reload()
  await question.getByRole('button', { name: 'Pasar a la semana 2' }).tap()
  await expect(question).toHaveCount(0)
  await expect(page.getByText('Rutina activa · Semana 2 de 3')).toBeVisible()

  await startDay(page, 'lunes')
  await expect(card(page, 'Sentadilla').getByText('75% de tu RM de 100 kg')).toBeVisible()
  await expect(card(page, 'Sentadilla').getByRole('button', { name: 'Serie 1, la que sigue: 75 kg por 5' })).toBeVisible()
  await tickNext(page)
  await finishSession(page)
  // each workout kept the week it was done with
  const weeks = async (on: Page) => (await dump(on)).sessions.map((s) => s.week).sort()
  expect(await weeks(page)).toEqual([1, 1, 2])

  // with no week chosen, as on update: the question
  await forgetWeek(page)
  const which = page.getByRole('region', { name: 'Qué semana te toca' })
  await expect(which).toContainText('1 de 3')
  await fits(page, which)
  await tappable(which)
  await which.getByRole('button', { name: 'Una semana más' }).tap()
  await which.getByRole('button', { name: 'Una semana más' }).tap()
  await which.getByRole('button', { name: 'Listo' }).tap()
  await expect(page.getByText('Rutina activa · Semana 3 de 3')).toBeVisible()

  // on the last one, repeating the cycle asks for confirmation
  await sections(page).getByRole('link', { name: 'Rutina', exact: true }).click()
  const back = page.getByRole('button', { name: 'Volver a la semana 1' })
  const confirmation = page.getByRole('group', { name: 'Los días hechos dejan de contar.' })
  await fits(page, page.locator('main'))
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await back.tap()
  await fits(page, confirmation)
  await tappable(confirmation)
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await confirmation.getByRole('button', { name: 'Sí, volver a la 1' }).tap()
  await expect(week).toContainText('1 de 3')
  await expect(back).toHaveCount(0)

  // the account's other device receives the week, the cut and each workout's week
  await page.goto('/cuenta')
  await allSaved(page)
  const computer = await Device.open(browser, 'computer', 4312, API)
  await enterAs(computer.page, 'ana')
  const [routine] = (await dump(computer.page)).routines
  expect(routine).toEqual((await dump(page)).routines[0])
  expect(routine).toMatchObject({ currentWeek: 1 })
  expect(routine.weekCutAt).toEqual(expect.any(String))
  expect(await weeks(computer.page)).toEqual([1, 1, 2])
})

test('the menu holds five tabs at 320 px without cutting any off', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', 4311, API)
  await enterAs(page, 'ana')
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  const links = sections(page).getByRole('link')
  await expect(links).toHaveText(['Hoy', 'Rutina', 'Comida', 'Progreso', 'Mis rutinas'])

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

/**
 * No line of text inside `box` sticks out of `box` or of the screen. The text is measured, not the boxes: a
 * long word sticks out of its box without enlarging it.
 */
async function textFits(box: Locator): Promise<void> {
  const cut = await box.evaluate((root) => {
    const edge = root.getBoundingClientRect()
    const right = Math.min(edge.right, document.documentElement.clientWidth)
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const out: string[] = []
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(node)
      if (Array.from(range.getClientRects()).some((r) => r.left < edge.left - 0.5 || r.right > right + 0.5)) {
        out.push(node.parentElement!.textContent!)
      }
    }
    return out
  })
  // `soft`: if it is cut in more than one place, let them all show
  expect.soft(cut).toEqual([])
}

const LONG = '40/50/60/65/70/72,5/75/77,5/80/82,5/85/87,5%'

const bySet = {
  name: 'por-serie.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    'dia,bloque,ejercicio,series,reps,carga\n' +
    'Lunes,Fuerza,Sentadilla,3,5,70/75/80%\n' +
    `Lunes,Fuerza,Press banca,12,5,"${LONG}"\n`,
  ),
}

test('one percentage per set: each with its own kilos, also at 320 px', async ({ browser }, testInfo) => {
  const { page } = await Device.open(browser, 'iphone', 4311, API, undefined, sized(320, 640))
  await enterAs(page, 'ana')
  await importRoutine(page, bySet)
  await startDay(page, 'lunes')
  await loadMax(page, 'Sentadilla', '61')

  const squat = card(page, 'Sentadilla')
  await expect(squat.getByText('70/75/80% de tu RM de 61 kg')).toBeVisible()
  await expect(squat.getByText('42,5 · 45 · 50 kg')).toBeVisible()
  for (let set = 0; set < 3; set++) await tickNext(page)
  await expect.poll(async () => (await dump(page)).setLogs.map((l) => l.weightKg).sort()).toEqual([42.5, 45, 50])

  const bench = card(page, 'Press banca')
  // with no 1RM the written text is shown
  await expect(bench.getByText(`Objetivo ${LONG}`)).toBeVisible()
  await textFits(bench)
  await bench.getByRole('button', { name: 'Cargar RM' }).click()
  const sheet = page.getByRole('dialog', { name: 'Tu RM de Press banca' })
  await sheet.getByLabel('RM (kg)').fill('100')
  await expect(sheet.getByText(`Tu carga (${LONG}) va a ser de`, { exact: false })).toBeVisible()
  await textFits(sheet)
  await testInfo.attach('sheet-320', { body: await page.screenshot(), contentType: 'image/png' })
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await sheet.getByRole('button', { name: 'Guardar RM' }).click()
  await expect(sheet).toHaveCount(0)

  await expect(bench.getByText(`${LONG} de tu RM de 100 kg`)).toBeVisible()
  await fits(page, bench)
  await textFits(bench)
  await testInfo.attach('day-320', { body: await bench.screenshot(), contentType: 'image/png' })

  await page.getByRole('link', { name: 'Volver al inicio' }).click()
  await sections(page).getByRole('link', { name: 'Rutina', exact: true }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Press banca' })
  await expect(row.getByText(LONG, { exact: true })).toBeVisible()
  await expect(row.getByText('Con tu RM: 40 · 50 · 60', { exact: false })).toBeVisible()
  await fits(page, row)
  await textFits(row)
  await testInfo.attach('routine-320', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
})
