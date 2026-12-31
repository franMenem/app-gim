import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { closeDevices, Device, enterAs, importRoutine, kill, startApi } from './support'

/*
 * Mis rutinas a tamaño iPhone: usar y borrar una guardada. Los toques dobles van por coordenadas, así caen en lo que
 * quedó debajo del dedo, como en el teléfono. Datos inventados.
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

/** El centro del elemento, en la pantalla. */
async function centre(target: Locator): Promise<{ x: number; y: number }> {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Desplaza la página hasta que el centro del elemento quede a la altura `y` de la pantalla. */
const placeAt = (target: Locator, y: number) =>
  target.evaluate((element, to) => {
    const box = element.getBoundingClientRect()
    window.scrollBy(0, box.top + box.height / 2 - to)
  }, y)

/** Dos toques seguidos en el mismo punto, con lo del primero ya dibujado cuando llega el segundo. */
async function doubleTap(page: Page, point: { x: number; y: number }) {
  await page.touchscreen.tap(point.x, point.y)
  await page.waitForTimeout(150)
  await page.touchscreen.tap(point.x, point.y)
}

/** Más que `DOUBLE_TAP_MS`. */
const pause = (page: Page) => page.waitForTimeout(800)

const card = (page: Page) => page.getByRole('region', { name: 'Rutina en uso' }).getByRole('heading', { level: 2 })
const saved = (page: Page) => page.getByRole('region', { name: 'Guardadas' }).getByRole('listitem')

test('usar desde abajo de la lista, borrar una guardada y ningún toque doble toca otra cosa', async ({ browser }) => {
  const { page } = await Device.open(browser, 'iphone', PORT, `http://127.0.0.1:${API_PORT}`)
  await enterAs(page, 'ana')
  for (let i = 1; i <= 9; i++) await importRoutine(page, routine(`Inventada ${i}`))
  await page.goto('/rutinas')
  await expect(card(page)).toHaveText('Inventada 9')
  await expect(saved(page)).toHaveCount(8)

  // usar desde abajo de la lista: sube, avisa, y el segundo toque no toca lo que quedó debajo. El "Usar" se deja
  // donde va a quedar "Más opciones" de la tarjeta, que el aviso baja unos 69 px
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
  // el segundo toque cayó de verdad sobre "Más opciones", y no la abrió
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.ariaLabel, point)).toBe('Más opciones')
  await expect(more).toHaveAttribute('aria-expanded', 'false')

  // toque doble en el tachito, puesto arriba: el segundo cae en el fondo de la hoja y no la cierra
  const trash = page.getByRole('button', { name: 'Borrar Inventada 5' })
  await placeAt(trash, 120)
  await doubleTap(page, await centre(trash))
  const dialog = page.getByRole('dialog', { name: '¿Borrar "Inventada 5"?' })
  await expect(dialog).toBeVisible()
  expect((await dialog.boundingBox())!.y).toBeGreaterThan((await centre(trash)).y)
  await pause(page)
  await expect(dialog).toBeVisible()

  // toque doble en "Cancelar": el segundo caería en el menú de abajo
  await doubleTap(page, await centre(dialog.getByRole('button', { name: 'Cancelar' })))
  await expect(dialog).toHaveCount(0)
  await pause(page)
  await expect(page).toHaveURL(/\/rutinas$/)
  await expect(saved(page)).toHaveCount(8)

  // toque doble en "Sí, borrar", con el "Usar" de otra guardada justo debajo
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
