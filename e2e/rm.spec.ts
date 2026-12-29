import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { DOUBLE_TAP_MS } from '../src/lib/touch'
import {
  activeDb, allSaved, closeDevices, count, Device, dump, enterAs, finishSession, importRoutine, kill, sections, startApi, startDay,
  tickNext, uploaded,
} from './apoyo'

/*
 * El RM de punta a punta: la rutina pide porcentajes, se carga el RM, se entrena más pesado, el cierre propone subirlo
 * y el segundo dispositivo de la cuenta muestra los mismos kilos. También la semana de la rutina, que mueve esos
 * porcentajes. Puertos propios (cómo se arma, en `apoyo.ts`).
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

const porSemanas = {
  name: 'semanas.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    'dia,bloque,ejercicio,series,reps,carga\n' +
    'Lunes,Fuerza,Sentadilla,3,5,Sem 1: 70% · Sem 2: 75% · Sem 3: 80%\n' +
    'Martes,Fuerza,Press banca,3,5,Sem 1-3: 60%\n',
  ),
}

/** Ni la página ni `box` se desbordan de costado, y nada adentro de `box` queda cortado. */
async function fits(page: Page, box: Locator): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  const cut = await box.evaluate((root) => {
    const edge = root.getBoundingClientRect()
    // un `<wbr>` no tiene caja: sus medidas son todas 0 y parecería que se sale
    return [root, ...Array.from(root.querySelectorAll('*:not(wbr)'))]
      .filter((el) => {
        const { left, right } = el.getBoundingClientRect()
        return left < edge.left - 0.5 || right > edge.right + 0.5 || (el instanceof HTMLButtonElement && el.scrollWidth > el.clientWidth)
      })
      .map((el) => el.textContent)
  })
  expect(cut).toEqual([])
}

/** Deja la rutina como la deja la actualización: sin semana elegida. La app no lo nota hasta recargar. */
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

/** Los botones de `box` miden al menos 44 px de lado. */
async function tappable(box: Locator): Promise<void> {
  for (const button of await box.getByRole('button').all()) {
    const { width, height } = (await button.boundingBox())!
    expect(Math.min(width, height), await button.textContent() ?? '').toBeGreaterThanOrEqual(44)
  }
}

test('la semana se elige en Rutina, y al completar los días Hoy pregunta si pasa a la siguiente', async ({ browser }) => {
  // todo el recorrido a 320 px desde el principio: en Linux, achicar la ventana con la app abierta deja a WebKit
  // informando 475 de ancho, y recargar no lo arregla
  const small = { width: 320, height: 640 }
  const { page } = await Device.open(browser, 'iphone', 4311, API, undefined, { viewport: small, screen: small })
  expect(await page.evaluate(() => window.innerWidth)).toBe(320)
  await enterAs(page, 'ana')
  await importRoutine(page, porSemanas)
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
  // sigue ahí aunque se cierre la app
  await page.reload()
  await question.getByRole('button', { name: 'Pasar a la semana 2' }).tap()
  await expect(question).toHaveCount(0)
  await expect(page.getByText('Rutina activa · Semana 2 de 3')).toBeVisible()

  await startDay(page, 'lunes')
  await expect(card(page, 'Sentadilla').getByText('75% de tu RM de 100 kg')).toBeVisible()
  await expect(card(page, 'Sentadilla').getByRole('button', { name: 'Serie 1, la que sigue: 75 kg por 5' })).toBeVisible()
  await tickNext(page)
  await finishSession(page)
  // cada entrenamiento quedó con la semana con la que se hizo
  const weeks = async (on: Page) => (await dump(on)).sessions.map((s) => s.week).sort()
  expect(await weeks(page)).toEqual([1, 1, 2])

  // sin semana elegida, como al actualizar: la pregunta
  await forgetWeek(page)
  const which = page.getByRole('region', { name: 'Qué semana te toca' })
  await expect(which).toContainText('1 de 3')
  await fits(page, which)
  await tappable(which)
  await which.getByRole('button', { name: 'Una semana más' }).tap()
  await which.getByRole('button', { name: 'Una semana más' }).tap()
  await which.getByRole('button', { name: 'Listo' }).tap()
  await expect(page.getByText('Rutina activa · Semana 3 de 3')).toBeVisible()

  // en la última, repetir el ciclo pide confirmar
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

  // el otro dispositivo de la cuenta recibe la semana, el corte y la de cada entrenamiento
  await page.goto('/cuenta')
  await allSaved(page)
  const compu = await Device.open(browser, 'compu', 4312, API)
  await enterAs(compu.page, 'ana')
  const [routine] = (await dump(compu.page)).routines
  expect(routine).toEqual((await dump(page)).routines[0])
  expect(routine).toMatchObject({ currentWeek: 1 })
  expect(routine.weekCutAt).toEqual(expect.any(String))
  expect(await weeks(compu.page)).toEqual([1, 1, 2])
})

test('el menú aguanta cinco pestañas a 320 px sin cortar ninguna', async ({ browser }) => {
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
 * Ningún renglón de texto dentro de `box` se sale de `box` ni de la pantalla. Se mide el texto y no las cajas: una
 * palabra larga se sale de su caja sin agrandarla.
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
  // `soft`: si se corta en más de un lugar, que se vean todos
  expect.soft(cut).toEqual([])
}

const LARGA = '40/50/60/65/70/72,5/75/77,5/80/82,5/85/87,5%'

const porSerie = {
  name: 'por-serie.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    'dia,bloque,ejercicio,series,reps,carga\n' +
    'Lunes,Fuerza,Sentadilla,3,5,70/75/80%\n' +
    `Lunes,Fuerza,Press banca,12,5,"${LARGA}"\n`,
  ),
}

test('un porcentaje por serie: cada una con sus kilos, también a 320 px', async ({ browser }, testInfo) => {
  const small = { width: 320, height: 640 }
  const { page } = await Device.open(browser, 'iphone', 4311, API, undefined, { viewport: small, screen: small })
  await enterAs(page, 'ana')
  await importRoutine(page, porSerie)
  await startDay(page, 'lunes')
  await loadMax(page, 'Sentadilla', '61')

  const squat = card(page, 'Sentadilla')
  await expect(squat.getByText('70/75/80% de tu RM de 61 kg')).toBeVisible()
  await expect(squat.getByText('42,5 · 45 · 50 kg')).toBeVisible()
  for (let set = 0; set < 3; set++) await tickNext(page)
  await expect.poll(async () => (await dump(page)).setLogs.map((l) => l.weightKg).sort()).toEqual([42.5, 45, 50])

  const bench = card(page, 'Press banca')
  // sin RM se muestra el texto escrito
  await expect(bench.getByText(`Objetivo ${LARGA}`)).toBeVisible()
  await textFits(bench)
  await bench.getByRole('button', { name: 'Cargar RM' }).click()
  const sheet = page.getByRole('dialog', { name: 'Tu RM de Press banca' })
  await sheet.getByLabel('RM (kg)').fill('100')
  await expect(sheet.getByText(`Tu carga (${LARGA}) va a ser de`, { exact: false })).toBeVisible()
  await textFits(sheet)
  await testInfo.attach('hoja-320', { body: await page.screenshot(), contentType: 'image/png' })
  await page.waitForTimeout(DOUBLE_TAP_MS)
  await sheet.getByRole('button', { name: 'Guardar RM' }).click()
  await expect(sheet).toHaveCount(0)

  await expect(bench.getByText(`${LARGA} de tu RM de 100 kg`)).toBeVisible()
  await fits(page, bench)
  await textFits(bench)
  await testInfo.attach('dia-320', { body: await bench.screenshot(), contentType: 'image/png' })

  await page.getByRole('link', { name: 'Volver al inicio' }).click()
  await sections(page).getByRole('link', { name: 'Rutina', exact: true }).click()
  const row = page.getByRole('listitem').filter({ hasText: 'Press banca' })
  await expect(row.getByText(LARGA, { exact: true })).toBeVisible()
  await expect(row.getByText('Con tu RM: 40 · 50 · 60', { exact: false })).toBeVisible()
  await fits(page, row)
  await textFits(row)
  await testInfo.attach('rutina-320', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
})
