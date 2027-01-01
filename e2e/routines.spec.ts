import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { closeDevices, Device, enterAs, importRoutine, kill, startApi } from './support'

/*
 * "Mis rutinas" at iPhone size: using and deleting a saved one. Double taps go by coordinates, so they land on whatever
 * ended up under the finger, as on the phone. Made-up data.
 */
test.setTimeout(120_000)

const PORT = 4420
const API_PORT = 8420

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

const routine = (name: string) => ({
  name: `${name}.csv`,
  mimeType: 'text/csv',
  buffer: Buffer.from('dia,bloque,ejercicio,series,reps\nLunes,Fuerza,Sentadilla,3,5\n'),
})

/** The centre of the element, on the screen. */
async function centre(target: Locator): Promise<{ x: number; y: number }> {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Scrolls the page until the centre of the element is at height `y` of the screen. */
const placeAt = (target: Locator, y: number) =>
  target.evaluate((element, to) => {
    const box = element.getBoundingClientRect()
    window.scrollBy(0, box.top + box.height / 2 - to)
  }, y)

/** Two taps in a row at the same point, with the effect of the first already drawn when the second arrives. */
async function doubleTap(page: Page, point: { x: number; y: number }) {
  await page.touchscreen.tap(point.x, point.y)
  await page.waitForTimeout(150)
  await page.touchscreen.tap(point.x, point.y)
}

/** More than `DOUBLE_TAP_MS`. */
const pause = (page: Page) => page.waitForTimeout(800)

const card = (page: Page) => page.getByRole('region', { name: 'Rutina en uso' }).getByRole('heading', { level: 2 })
const saved = (page: Page) => page.getByRole('region', { name: 'Guardadas' }).getByRole('listitem')

test('use from the bottom of the list, delete a saved one and no double tap touches anything else', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', PORT, `http://127.0.0.1:${API_PORT}`)
  await enterAs(page, 'ana')
  for (let i = 1; i <= 9; i++) await importRoutine(page, routine(`Inventada ${i}`))
  await page.goto('/rutinas')
  await expect(card(page)).toHaveText('Inventada 9')
  await expect(saved(page)).toHaveCount(8)

  // use from the bottom of the list: it moves up, shows a notice, and the second tap does not touch what ended up
  // underneath. The "Usar" is left where the card's "Más opciones" will be, which the notice pushes down about 69 px
  const more = page.getByRole('button', { name: 'Más opciones' })
  const spot = (await centre(more)).y + 69
  const use = page.getByRole('button', { name: 'Usar Inventada 3' })
  await placeAt(use, spot)
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  const point = await centre(use)
  expect(Math.abs(point.y - spot)).toBeLessThan(10)
  await doubleTap(page, point)
  await expect(page.getByText('Ahora usás Inventada 3.')).toBeInViewport()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await pause(page)
  await expect(page).toHaveURL(/\/rutinas$/)
  await expect(card(page)).toHaveText('Inventada 3')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // the second tap really landed on "Más opciones", and did not open it
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.ariaLabel, point)).toBe('Más opciones')
  await expect(more).toHaveAttribute('aria-expanded', 'false')

  // double tap on the trash button, placed at the top: the second lands on the sheet's backdrop and does not close it
  const trash = page.getByRole('button', { name: 'Borrar Inventada 5' })
  await placeAt(trash, 120)
  await doubleTap(page, await centre(trash))
  const dialog = page.getByRole('dialog', { name: '¿Borrar "Inventada 5"?' })
  await expect(dialog).toBeVisible()
  expect((await dialog.boundingBox())!.y).toBeGreaterThan((await centre(trash)).y)
  await pause(page)
  await expect(dialog).toBeVisible()

  // double tap on "Cancelar": the second would land on the bottom menu
  await doubleTap(page, await centre(dialog.getByRole('button', { name: 'Cancelar' })))
  await expect(dialog).toHaveCount(0)
  await pause(page)
  await expect(page).toHaveURL(/\/rutinas$/)
  await expect(saved(page)).toHaveCount(8)

  // double tap on "Sí, borrar", with the "Usar" of another saved one right underneath
  await trash.click()
  await expect(dialog).toBeVisible()
  await pause(page)
  const yes = await centre(dialog.getByRole('button', { name: 'Sí, borrar' }))
  const under = page.getByRole('button', { name: 'Usar Inventada 4' })
  await placeAt(under, yes.y)
  const target = await centre(under)
  expect(Math.abs(target.y - yes.y)).toBeLessThan(20)
  await doubleTap(page, { x: target.x, y: yes.y })
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Borraste Inventada 5' })).toHaveCount(1)
  await pause(page)
  await expect(saved(page)).toHaveCount(7)
  await expect(card(page)).toHaveText('Inventada 3')

  await page.reload()
  await expect(card(page)).toHaveText('Inventada 3')
  await expect(saved(page)).toHaveCount(7)
  await expect(page.getByRole('button', { name: 'Borrar Inventada 5' })).toHaveCount(0)
})
