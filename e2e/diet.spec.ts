import { expect, test, type Browser, type Page, type ViewportSize } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { allSaved, closeDevices, count, Device, enterAs, kill, startApi } from './support'

/*
 * The diet end to end (made-up data). The setup is in `support.ts`. They run serially because they share ports.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8360
const USER = 'duenia'

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

async function connected(browser: Browser, kind: 'iphone' | 'computer', viewport?: ViewportSize): Promise<Device> {
  const port = kind === 'iphone' ? 4360 : 4361
  const device = await Device.open(browser, kind, port, `http://127.0.0.1:${API_PORT}`, undefined, viewport && { viewport })
  await enterAs(device.page, USER)
  await device.page.goto('/comida')
  return device
}

const breakfast = (page: Page) => page.getByRole('region', { name: 'Desayuno' })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

/** "Escribir" at breakfast (in the given option or in the only one there is). */
async function write(page: Page, lines: string, group?: string): Promise<void> {
  const where = group ? breakfast(page).getByRole('group', { name: group }) : breakfast(page)
  await where.getByRole('button', { name: 'Escribir', exact: true }).click()
  await page.getByRole('textbox', { name: 'Un alimento por renglón.' }).fill(lines)
  await press(page, 'Agregar')
}

test('escribir una dieta con dos opciones y pautas, anotar una, sin señal, y verla en otro dispositivo', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const page = iphone.page

  await page.getByRole('link', { name: 'Cargar tu dieta' }).click()
  await press(page, 'Escribir tu dieta')
  await write(page, 'Tostadas\nQueso blanco')
  await breakfast(page).getByRole('button', { name: 'Otra opción' }).click()
  await write(page, 'Avena\nLeche', 'Opción 2')

  await page.getByRole('link', { name: 'Pautas' }).click()
  await press(page, 'Editar')
  await page.getByRole('textbox', { name: 'Pautas' }).fill('De base: verduras.\nCada tanto: gaseosa.')
  await page.getByRole('link', { name: 'Volver' }).click()
  await page.getByRole('link', { name: 'Volver a Comida' }).click()

  await iphone.offline()
  await breakfast(page).getByRole('button', { name: 'Anotar opción' }).nth(1).click()
  await expect(page.getByText('2 anotados sin calorías')).toBeVisible()
  await expect(breakfast(page).getByText('Anotado', { exact: true })).toHaveCount(2)
  await expect.poll(() => count(page, 'foodMarks')).toBe(2)
  await iphone.online()
  await page.goto('/cuenta')
  await allSaved(page)

  const computer = await connected(browser, 'computer')
  await expect(computer.page.getByText('2 anotados sin calorías')).toBeVisible()
  await expect(breakfast(computer.page).getByRole('button', { name: 'De tu dieta' })).toHaveAttribute('aria-expanded', 'false')
  await computer.page.getByRole('link', { name: /Pautas de tu dieta/ }).click()
  await expect(computer.page.getByText('Cada tanto: gaseosa.')).toBeVisible()
})

test('anotar desde la guía no corre el botón, ni con la tarjeta que se achica ni en un día anterior vacío', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const page = iphone.page
  await page.locator('a[href="/comida/objetivo"]').click()
  await page.getByRole('textbox', { name: 'kcal por día' }).fill('2000')
  await press(page, 'Guardar')
  await page.getByRole('link', { name: 'Cargar tu dieta' }).click()
  await press(page, 'Escribir tu dieta')
  await write(page, 'Fruta\nYogur\nPan')
  await page.getByRole('link', { name: 'Volver a Comida' }).click()

  // today, at the very top and with a goal: logging without a quantity removes the bar and the button does not move
  const next = breakfast(page).getByRole('button', { name: 'Anotar Yogur' })
  const before = (await next.boundingBox())!.y
  await breakfast(page).getByRole('button', { name: 'Anotar Fruta' }).click()
  await expect(breakfast(page).getByText('Anotado', { exact: true })).toHaveCount(1)
  await expect.poll(async () => Math.abs((await next.boundingBox())!.y - before)).toBeLessThan(2)

  // a tap within 600 ms of the previous one is ignored (prevents the double tap), also when changing day
  await page.waitForTimeout(700)

  // an earlier empty day, scrolled: what was logged appears below and the tapped row stays where it was
  await press(page, 'Día anterior')
  const row = breakfast(page).getByRole('button', { name: 'Anotar Pan' })
  await row.scrollIntoViewIfNeeded()
  const top = (await row.boundingBox())!.y
  await breakfast(page).getByRole('button', { name: 'Anotar Yogur' }).click()
  await expect(breakfast(page).getByText('Anotado', { exact: true })).toHaveCount(1)
  await expect.poll(async () => Math.abs((await row.boundingBox())!.y - top)).toBeLessThan(2)
})

test('nombres largos a 390 y 320 px: nada se sale de la pantalla', async ({ browser }, info) => {
  const iphone = await connected(browser, 'iphone', { width: 390, height: 844 })
  const page = iphone.page
  await page.getByRole('link', { name: 'Cargar tu dieta' }).click()
  await press(page, 'Escribir tu dieta')
  await write(page, `Un alimento con un nombre muy largo que tiene que bajar de renglón sin empujar nada\n${'x'.repeat(90)}`)
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    for (const path of ['/comida/dieta', '/comida']) {
      await page.goto(path)
      await expect(breakfast(page)).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: info.outputPath(`${path.split('/').join('-')}-${width}.png`), fullPage: true })
    }
  }
})

test('a 320 px los días de una dieta y "Pautas" se pueden tocar: 44 px o más', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone', { width: 320, height: 700 })
  const page = iphone.page
  await page.getByRole('link', { name: 'Cargar tu dieta' }).click()
  await press(page, 'Escribir tu dieta')
  await write(page, 'Fruta')
  await expect.poll(async () => (await page.getByRole('link', { name: 'Pautas' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await press(page, 'Agregar otra dieta para ciertos días')
  const days = page.getByRole('group', { name: 'Días' }).getByRole('button')
  await expect(days).toHaveCount(7)
  for (const day of await days.all()) {
    const box = (await day.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})
