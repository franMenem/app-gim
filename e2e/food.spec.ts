import { expect, test, type Browser, type Page, type ViewportSize } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import {
  allSaved, closeDevices, count, Device, dump, enterAs, kill, rows, startApi, uploaded, type Dump,
} from './support'

/*
 * Food end to end: production build, real server and two devices (the setup is in `support.ts`).
 * They run serially because they share ports. The expected calories are worked out by hand from the table values
 * (banana 89 kcal and 1.1 g of protein per 100 g, one weighs 120 g; cooked white rice 129 and 2.7).
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8330
const USER = 'duenia'

let api: ChildProcess | undefined
let timezoneId: string

/** A time zone where it is now about noon: the run never crosses midnight, whatever time it is. */
const noonZone = (now = new Date()): string => {
  const behind = now.getUTCHours() - 12
  return `Etc/GMT${behind < 0 ? behind : `+${behind}`}` // in `Etc`, the sign is reversed
}

test.beforeEach(async () => {
  timezoneId = noonZone()
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

/** A device already signed in to the account, looking at Food. */
async function connected(browser: Browser, kind: 'iphone' | 'computer', viewport?: ViewportSize): Promise<Device> {
  const port = kind === 'iphone' ? 4330 : 4331
  const device = await Device.open(browser, kind, port, `http://127.0.0.1:${API_PORT}`, undefined, { timezoneId, ...(viewport && { viewport }) })
  await enterAs(device.page, USER)
  await device.page.goto('/comida')
  return device
}

const meal = (page: Page, name: 'Desayuno' | 'Almuerzo' | 'Merienda' | 'Cena') => page.getByRole('region', { name })
const card = (page: Page) => page.locator('a[href="/comida/objetivo"]')
const amount = (page: Page) => page.getByRole('textbox', { name: 'Cantidad' })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

/** From the day: the meal's "+", search and tap the first one that starts like that. Ends up on the quantity. */
async function choose(page: Page, mealName: Parameters<typeof meal>[1], food: string): Promise<void> {
  await page.getByRole('link', { name: `Agregar a ${mealName.toLowerCase()}` }).click()
  await page.getByRole('searchbox', { name: 'Buscar alimento' }).fill(food)
  await page.getByRole('link', { name: new RegExp(`^${food}`, 'i') }).first().click()
}

/** Logs the quantity it opens with (1 unit) and waits to be back on the day. */
async function note(page: Page, mealName: Parameters<typeof meal>[1], food: string): Promise<void> {
  await choose(page, mealName, food)
  await press(page, 'Anotar')
  await expect(meal(page, mealName).getByRole('link', { name: new RegExp(food, 'i') })).toBeVisible()
}

async function removeEntry(page: Page, food: string): Promise<void> {
  await page.getByRole('link', { name: new RegExp(`^${food}`) }).click()
  await press(page, 'Borrar')
  await press(page, 'Tocá otra vez para borrar')
  await expect(page.getByRole('heading', { name: 'Comida' })).toBeVisible()
  await expect(page.getByRole('link', { name: new RegExp(`^${food}`) })).toHaveCount(0)
}

async function setGoal(page: Page, kcal: string): Promise<void> {
  await card(page).click()
  await page.getByRole('textbox', { name: 'kcal por día' }).fill(kcal)
  await press(page, 'Guardar')
  await expect(card(page)).toContainText(`de ${kcal}`)
}

/** Loads the app again, which syncs on startup, and waits for the response applied and nothing pending. */
async function reloadAndSync(page: Page): Promise<void> {
  const since = new Date().toISOString()
  await page.goto('/comida')
  await expect.poll(async () => String((await rows(page, 'meta')).find((m) => m.key === 'lastSyncAt')?.value) > since, {
    timeout: 20_000,
  }).toBe(true)
  await uploaded(page)
}

const names = async (page: Page) => (await rows(page, 'foodEntries')).map((e) => String(e.name)).sort()

test('on the iPhone: set a goal, log by unit, by grams and a custom food, edit and delete', async ({ browser }) => {
  const { page } = await connected(browser, 'iphone')
  await expect(card(page)).toContainText('Todavía sin objetivo')
  await setGoal(page, '2.200')
  await expect(card(page)).toContainText('2.200 kcal te faltan')

  // per unit: 2 bananas are 240 g, and 240 × 89 / 100 = 213.6
  await choose(page, 'Desayuno', 'Banana')
  await press(page, 'Más')
  await press(page, 'Más')
  await expect(amount(page)).toHaveValue('2')
  await press(page, 'Anotar')
  await expect(meal(page, 'Desayuno')).toContainText('214 kcal')

  // by grams: 250 × 129 / 100 = 322.5
  await choose(page, 'Almuerzo', 'Arroz blanco')
  await press(page, 'Gramos')
  await amount(page).fill('250')
  await press(page, 'Anotar')
  await expect(meal(page, 'Almuerzo')).toContainText('323 kcal')

  // custom, per serving: 1.5 servings of 30 g are 45 g; 132 × 1.5 = 198 kcal and 3 × 1.5 = 4.5 g of protein
  await page.getByRole('link', { name: 'Agregar a merienda' }).click()
  await page.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' }).click()
  await page.getByLabel('Nombre').fill('Galletitas de prueba')
  await page.getByLabel('Tamaño de la porción').fill('30')
  await page.getByLabel('Calorías por porción').fill('132')
  await page.getByLabel('Proteínas por porción (opcional)').fill('3')
  await press(page, 'Guardar')
  await expect(amount(page)).toHaveValue('1')
  await press(page, 'Más')
  await press(page, 'Anotar')
  await expect(meal(page, 'Merienda')).toContainText('198 kcal')

  // 214 + 323 + 198 = 735; protein 2.64 + 6.75 + 4.5 = 13.89
  await expect(card(page)).toContainText('1.465 kcal te faltan')
  await expect(card(page)).toContainText('Comiste 735 de 2.200')
  await expect(card(page)).toContainText('Proteínas: 14 g')

  // correcting: 200 × 129 / 100 = 258
  await page.getByRole('link', { name: /^Arroz blanco/ }).click()
  await amount(page).fill('200')
  await press(page, 'Guardar')
  await expect(meal(page, 'Almuerzo')).toContainText('258 kcal')

  await removeEntry(page, 'Banana')

  // 258 + 198 = 456; protein 5.4 + 4.5 = 9.9
  await expect(card(page)).toContainText('1.744 kcal te faltan')
  await expect(card(page)).toContainText('Comiste 456 de 2.200')
  await expect(card(page)).toContainText('Proteínas: 10 g')
  await expect(meal(page, 'Desayuno').getByRole('listitem')).toHaveCount(0)
  await uploaded(page)
  expect(await names(page)).toEqual(['Arroz blanco, cocido', 'Galletitas de prueba'])
})

// Lower is what is left with the keyboard open. Each size opens its own browser: shrinking one with this screen open
// leaves Linux WebKit zooming the page out endlessly (in iPhone Safari, rotating or opening the keyboard does not).
for (const size of [{ width: 390, height: 844 }, { width: 390, height: 500 }, { width: 320, height: 400 }]) {
  test(`searching scrolls the list and the rest stays put, at ${size.width}x${size.height}`, async ({ browser }) => {
    const { page } = await connected(browser, 'iphone', size)
    await page.getByRole('link', { name: 'Agregar a almuerzo' }).click()
    const search = page.getByRole('searchbox', { name: 'Buscar alimento' })
    const other = page.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' })
    const list = page.locator('ul[data-scroll]')
    await search.fill('c')
    await expect(list).toBeVisible()
    const before = [await search.boundingBox(), await other.boundingBox()]
    expect(before[1]!.y + before[1]!.height).toBeLessThanOrEqual(size.height)
    expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100)

    await list.evaluate((el) => { el.scrollTop = el.scrollHeight })
    await expect(list.getByRole('link').last()).toBeInViewport({ ratio: 0.9 })
    expect([await search.boundingBox(), await other.boundingBox()]).toEqual(before)
    // neither the page nor the screen scrolls
    expect(await page.evaluate(() => [document.documentElement, document.querySelector('main')!].map((el) => el.scrollHeight - el.clientHeight))).toEqual([0, 0])
  })
}

test('what was logged offline is still there after reloading and, once back online, shows up on the computer', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const computer = await connected(browser, 'computer')
  await note(iphone.page, 'Desayuno', 'Banana')
  await uploaded(iphone.page)

  await iphone.offline()
  await note(iphone.page, 'Cena', 'Huevo duro')
  await iphone.page.reload()
  await expect(meal(iphone.page, 'Desayuno')).toContainText('Banana')
  await expect(meal(iphone.page, 'Cena')).toContainText('Huevo duro')
  expect(await count(iphone.page, 'outbox')).toBe(1)
  await reloadAndSync(computer.page)
  expect(await names(computer.page)).toEqual(['Banana'])

  await iphone.online()
  await reloadAndSync(iphone.page)
  await reloadAndSync(computer.page)
  await expect(meal(computer.page, 'Cena')).toContainText('Huevo duro')
  const synced = await dump(computer.page)
  expect(synced).toEqual(await dump(iphone.page))
  expect(synced.foodEntries).toHaveLength(2)
})

test('what is deleted on one disappears on the other and, of the goal changed on both, the newer one stays', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const computer = await connected(browser, 'computer')
  await note(iphone.page, 'Desayuno', 'Banana')
  await note(iphone.page, 'Almuerzo', 'Huevo duro')
  await uploaded(iphone.page)
  await reloadAndSync(computer.page)
  await removeEntry(computer.page, 'Banana')
  await uploaded(computer.page)
  await reloadAndSync(iphone.page)
  await expect(meal(iphone.page, 'Almuerzo')).toContainText('Huevo duro')
  await expect(iphone.page.getByRole('link', { name: /^Banana/ })).toHaveCount(0)
  expect(await names(iphone.page)).toEqual(['Huevo duro'])

  // the iPhone's is earlier but uploads later: the computer's still wins
  await iphone.offline()
  await setGoal(iphone.page, '2.000')
  await setGoal(computer.page, '2.500')
  await uploaded(computer.page)
  await iphone.online()
  await reloadAndSync(iphone.page)
  await reloadAndSync(computer.page)

  for (const { page } of [iphone, computer]) await expect(card(page)).toContainText('de 2.500')
  const synced = await dump(computer.page)
  expect(synced).toEqual(await dump(iphone.page))
  expect(synced.calorieGoals).toEqual([expect.objectContaining({ kcal: 2500 })])
})

test('the browser\'s "back" does not return to the search or log twice', async ({ browser }) => {
  const { page } = await connected(browser, 'iphone')
  const sections = page.getByRole('navigation', { name: 'Secciones' })
  const tabs = async () => {
    await sections.getByRole('link', { name: 'Rutina', exact: true }).click()
    await sections.getByRole('link', { name: 'Comida', exact: true }).click()
  }
  /** "Back" has to land on what there was before Food, not on a screen in between. */
  const backLeavesFood = async (entries: number) => {
    await page.goBack()
    await expect(page).toHaveURL(/\/rutina$/)
    await expect(sections).toBeVisible()
    expect(await count(page, 'foodEntries')).toBe(entries)
  }

  await tabs()
  await note(page, 'Desayuno', 'Banana')
  await backLeavesFood(1)

  // the long way: new food, its quantity and log it
  await tabs()
  await page.getByRole('link', { name: 'Agregar a cena' }).click()
  await page.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' }).click()
  await page.getByLabel('Nombre').fill('Galletitas de prueba')
  await page.getByLabel('Tamaño de la porción').fill('30')
  await page.getByLabel('Calorías por porción').fill('132')
  await press(page, 'Guardar')
  await press(page, 'Anotar')
  await expect(meal(page, 'Cena')).toContainText('Galletitas de prueba')
  await backLeavesFood(2)

  // saving a change and deleting do not leave the screen of the logged entry behind either
  await tabs()
  await page.getByRole('link', { name: /^Banana/ }).click()
  await press(page, 'Más')
  await press(page, 'Guardar')
  await expect(meal(page, 'Desayuno')).toContainText('1,5 bananas')
  await backLeavesFood(2)

  await tabs()
  await removeEntry(page, 'Banana')
  await backLeavesFood(1)
})

test('the backup brings the food back to both, and one made before Food leaves it as it is', async ({ browser }) => {
  const iphone = await connected(browser, 'iphone')
  const computer = await connected(browser, 'computer')
  await setGoal(iphone.page, '2.200')
  await note(iphone.page, 'Desayuno', 'Banana')
  await note(iphone.page, 'Almuerzo', 'Huevo duro')
  await uploaded(iphone.page)

  await iphone.page.goto('/cuenta')
  const download = iphone.page.waitForEvent('download')
  await press(iphone.page, 'Hacer respaldo')
  const backup = await readFile(await (await download).path())

  await iphone.page.goto('/comida')
  await removeEntry(iphone.page, 'Banana')
  await uploaded(iphone.page)
  await reloadAndSync(computer.page)
  expect(await names(computer.page)).toEqual(['Huevo duro'])

  const restore = async (buffer: Buffer) => {
    await iphone.page.goto('/cuenta')
    await expect(iphone.page.getByLabel('Archivo de respaldo')).toBeEnabled()
    await iphone.page.getByLabel('Archivo de respaldo').setInputFiles({ name: 'respaldo.json', mimeType: 'application/json', buffer })
  }
  const restored = async () => {
    await expect(iphone.page.getByText('Listo: se restauraron tus datos.')).toBeVisible()
    await iphone.page.goto('/cuenta')
    await allSaved(iphone.page)
    await reloadAndSync(computer.page)
  }

  await restore(backup)
  await press(iphone.page, 'Reemplazar todos mis datos')
  await restored()
  expect(await names(iphone.page)).toEqual(['Banana', 'Huevo duro'])
  await expect(meal(computer.page, 'Desayuno')).toContainText('Banana')
  expect(await dump(computer.page)).toEqual(await dump(iphone.page))

  // a backup from before Food: the same keys as today, without the three food ones
  const { foodEntries, customFoods, calorieGoals, ...old } = JSON.parse(backup.toString('utf8')) as Dump
  expect(foodEntries).toHaveLength(2)
  await iphone.page.goto('/comida')
  await note(iphone.page, 'Cena', 'Empanada de carne, al horno')
  await uploaded(iphone.page)
  const before = await dump(iphone.page)

  await restore(Buffer.from(JSON.stringify(old)))
  await expect(iphone.page.getByText('Lo que anotaste en Comida queda como está.')).toBeVisible()
  await press(iphone.page, 'Reemplazar los demás datos')
  await restored()
  expect(await dump(iphone.page)).toEqual(before)
  expect(await dump(computer.page)).toEqual(before)
})
