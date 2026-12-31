import { expect, test, type Browser, type Page, type ViewportSize } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import {
  allSaved, closeDevices, count, Device, dump, enterAs, kill, rows, startApi, uploaded, type Dump,
} from './support'

/*
 * Comida de punta a punta: build de producción, servidor de verdad y dos dispositivos (cómo se arma, en `support.ts`).
 * Van en serie porque comparten puertos. Las calorías esperadas están hechas a mano con los valores de la tabla
 * (banana 89 kcal y 1,1 g de proteína cada 100 g, una pesa 120 g; arroz blanco cocido 129 y 2,7).
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8330
const USER = 'duenia'

let api: ChildProcess | undefined
let timezoneId: string

/** Una zona donde ahora es cerca del mediodía: la corrida nunca cruza la medianoche, sea cual sea la hora. */
const noonZone = (now = new Date()): string => {
  const behind = now.getUTCHours() - 12
  return `Etc/GMT${behind < 0 ? behind : `+${behind}`}` // en `Etc`, el signo va al revés
}

test.beforeEach(async () => {
  timezoneId = noonZone()
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

/** Un dispositivo ya adentro de la cuenta, mirando Comida. */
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

/** Desde el día: "+" de la comida, buscar y tocar el primero que empiece así. Queda en la cantidad. */
async function choose(page: Page, mealName: Parameters<typeof meal>[1], food: string): Promise<void> {
  await page.getByRole('link', { name: `Agregar a ${mealName.toLowerCase()}` }).click()
  await page.getByRole('searchbox', { name: 'Buscar alimento' }).fill(food)
  await page.getByRole('link', { name: new RegExp(`^${food}`, 'i') }).first().click()
}

/** Anota la cantidad con la que se abre (1 unidad) y espera a estar de vuelta en el día. */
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

/** Carga la app de nuevo, que sincroniza al arrancar, y espera la respuesta aplicada y nada pendiente. */
async function reloadAndSync(page: Page): Promise<void> {
  const since = new Date().toISOString()
  await page.goto('/comida')
  await expect.poll(async () => String((await rows(page, 'meta')).find((m) => m.key === 'lastSyncAt')?.value) > since, {
    timeout: 20_000,
  }).toBe(true)
  await uploaded(page)
}

const names = async (page: Page) => (await rows(page, 'foodEntries')).map((e) => String(e.name)).sort()

test('en el iPhone: objetivo, anotar por unidad, por gramos y algo propio, corregir y borrar', async ({ browser }) => {
  const { page } = await connected(browser, 'iphone')
  await expect(card(page)).toContainText('Todavía sin objetivo')
  await setGoal(page, '2.200')
  await expect(card(page)).toContainText('2.200 kcal te faltan')

  // por unidad: 2 bananas son 240 g, y 240 × 89 / 100 = 213,6
  await choose(page, 'Desayuno', 'Banana')
  await press(page, 'Más')
  await press(page, 'Más')
  await expect(amount(page)).toHaveValue('2')
  await press(page, 'Anotar')
  await expect(meal(page, 'Desayuno')).toContainText('214 kcal')

  // por gramos: 250 × 129 / 100 = 322,5
  await choose(page, 'Almuerzo', 'Arroz blanco')
  await press(page, 'Gramos')
  await amount(page).fill('250')
  await press(page, 'Anotar')
  await expect(meal(page, 'Almuerzo')).toContainText('323 kcal')

  // propio, por porción: 1,5 porciones de 30 g son 45 g; 132 × 1,5 = 198 kcal y 3 × 1,5 = 4,5 g de proteína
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

  // 214 + 323 + 198 = 735; proteínas 2,64 + 6,75 + 4,5 = 13,89
  await expect(card(page)).toContainText('1.465 kcal te faltan')
  await expect(card(page)).toContainText('Comiste 735 de 2.200')
  await expect(card(page)).toContainText('Proteínas: 14 g')

  // corregir: 200 × 129 / 100 = 258
  await page.getByRole('link', { name: /^Arroz blanco/ }).click()
  await amount(page).fill('200')
  await press(page, 'Guardar')
  await expect(meal(page, 'Almuerzo')).toContainText('258 kcal')

  await removeEntry(page, 'Banana')

  // 258 + 198 = 456; proteínas 5,4 + 4,5 = 9,9
  await expect(card(page)).toContainText('1.744 kcal te faltan')
  await expect(card(page)).toContainText('Comiste 456 de 2.200')
  await expect(card(page)).toContainText('Proteínas: 10 g')
  await expect(meal(page, 'Desayuno').getByRole('listitem')).toHaveCount(0)
  await uploaded(page)
  expect(await names(page)).toEqual(['Arroz blanco, cocido', 'Galletitas de prueba'])
})

// Más bajo es lo que queda con el teclado abierto. Cada tamaño abre su navegador: achicar uno con esta pantalla abierta
// deja a WebKit de Linux alejando la página sin parar (en Safari de iPhone, girarlo o abrir el teclado no lo hace).
for (const size of [{ width: 390, height: 844 }, { width: 390, height: 500 }, { width: 320, height: 400 }]) {
  test(`al buscar se desplaza la lista y lo demás queda quieto, a ${size.width}x${size.height}`, async ({ browser }) => {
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
    // ni la página ni la pantalla se desplazan
    expect(await page.evaluate(() => [document.documentElement, document.querySelector('main')!].map((el) => el.scrollHeight - el.clientHeight))).toEqual([0, 0])
  })
}

test('lo anotado sin señal sigue al recargar y, cuando vuelve, se ve en la compu', async ({ browser }) => {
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

test('lo borrado en uno desaparece en el otro y, del objetivo cambiado en los dos, queda el más nuevo', async ({ browser }) => {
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

  // el del iPhone es anterior pero sube después: igual gana el de la compu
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

test('con "atrás" del navegador no se vuelve a la búsqueda ni se anota dos veces', async ({ browser }) => {
  const { page } = await connected(browser, 'iphone')
  const sections = page.getByRole('navigation', { name: 'Secciones' })
  const tabs = async () => {
    await sections.getByRole('link', { name: 'Rutina', exact: true }).click()
    await sections.getByRole('link', { name: 'Comida', exact: true }).click()
  }
  /** "Atrás" tiene que caer en lo que había antes de Comida, no en una pantalla del medio. */
  const backLeavesFood = async (entries: number) => {
    await page.goBack()
    await expect(page).toHaveURL(/\/rutina$/)
    await expect(sections).toBeVisible()
    expect(await count(page, 'foodEntries')).toBe(entries)
  }

  await tabs()
  await note(page, 'Desayuno', 'Banana')
  await backLeavesFood(1)

  // por el camino largo: alimento nuevo, su cantidad y anotar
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

  // guardar un cambio y borrar tampoco dejan la pantalla de lo anotado atrás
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

test('el respaldo trae la comida a los dos, y uno de antes de Comida la deja como está', async ({ browser }) => {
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

  // un respaldo de antes de Comida: las mismas claves que hoy, sin las tres de la comida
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
