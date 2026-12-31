import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { closeDevices, Device, enterAs, kill, noSideScroll, rows, sized, startApi } from './support'

/*
 * The barcode end to end, with made-up data. Open Food Facts is fake: `page.route` does not work with
 * an active service worker (see `support.ts`), so `fetch` is wrapped. They run serially because they share ports.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8400
const APP_PORT = 4400
const USER = 'duenia'
const NAME = 'Galletitas de ejemplo · Marca'

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

async function connected(browser: Browser, options?: BrowserContextOptions): Promise<Device> {
  const device = await Device.open(browser, 'iphone', APP_PORT, `http://127.0.0.1:${API_PORT}`, undefined, options)
  await device.page.context().addInitScript(() => {
    const real = window.fetch.bind(window)
    const counted = window as unknown as { lookups: number }
    counted.lookups = 0
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.includes('openfoodfacts.org')) return real(input, init)
      counted.lookups++
      return Promise.resolve(new Response(JSON.stringify({ product: {
        product_name_es: 'Galletitas de ejemplo', brands: 'Marca', serving_quantity: 30,
        nutriments: { 'energy-kcal_100g': 450, proteins_100g: 7 },
      } })))
    }
  })
  await enterAs(device.page, USER)
  await device.page.goto('/comida')
  return device
}

const asked = (page: Page) => page.evaluate(() => (window as unknown as { lookups: number }).lookups)

async function openScan(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Agregar a cena' }).click()
  await page.getByRole('link', { name: 'Escanear código de barras' }).click()
  await expect(page.getByRole('heading', { name: 'Escanear' })).toBeVisible()
}

async function searchNumber(page: Page, code: string): Promise<void> {
  await page.getByRole('textbox', { name: 'O escribí el número' }).fill(code)
  await page.getByRole('button', { name: 'Buscar', exact: true }).click()
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible()
}

test('number typed by hand at 320 px', async ({ browser }) => {
  const { page } = await connected(browser, sized(320, 568))
  await openScan(page)
  await noSideScroll(page, 'escanear')

  await searchNumber(page, '7790000000010')
  await noSideScroll(page, 'cantidad')
  await page.getByRole('button', { name: 'Anotar', exact: true }).click()

  const dinner = page.getByRole('region', { name: 'Cena' })
  await expect(dinner.getByRole('link', { name: new RegExp(NAME) })).toContainText('1 porción135')
  expect((await rows(page, 'foodEntries')).map((e) => e.foodId)).toEqual(['off:7790000000010'])
  expect(await asked(page)).toBe(1)

  // already eaten: the same number is not looked up again
  await openScan(page)
  await searchNumber(page, '7790000000010')
  expect(await asked(page)).toBe(1)
})

/** The PNG of an EAN-13, drawn in the page: bars and the white on the sides. */
async function barcodePng(page: Page, code: string): Promise<Buffer> {
  const url = await page.evaluate((digits) => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
    const R = L.map((bits) => [...bits].map((bit) => (bit === '1' ? '0' : '1')).join(''))
    const G = R.map((bits) => [...bits].reverse().join(''))
    const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
    const n = [...digits].map(Number)
    const left = n.slice(1, 7).map((digit, i) => (PARITY[n[0]][i] === 'L' ? L : G)[digit])
    const right = n.slice(7).map((digit) => R[digit])
    const bits = ['101', ...left, '01010', ...right, '101'].join('')
    const [unit, quiet] = [4, 12]
    const canvas = document.createElement('canvas')
    canvas.width = (bits.length + quiet * 2) * unit
    canvas.height = 240
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#000'
    for (let i = 0; i < bits.length; i++) if (bits[i] === '1') context.fillRect((quiet + i) * unit, 20, unit, 200)
    return canvas.toDataURL('image/png')
  }, code)
  return Buffer.from(url.split(',')[1], 'base64')
}

test('photo with no server, with the real reader', async ({ browser }) => {
  const device = await connected(browser)
  const { page } = device
  const png = await barcodePng(page, '7790000000027')
  const outside: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('http') && !url.startsWith(`${device.origin}/`)) outside.push(url)
  })

  await device.offline()
  await openScan(page)
  await page.locator('input[type="file"]').setInputFiles({ name: 'codigo.png', mimeType: 'image/png', buffer: png })

  await expect(page.getByRole('heading', { name: NAME })).toBeVisible({ timeout: 20_000 })
  await expect(page).toHaveURL(/alimento=off%3A7790000000027/)
  expect(await asked(page)).toBe(1)
  // neither the reader nor its `.wasm` comes from elsewhere: with no server, the service worker served them
  expect(outside).toEqual([])
  const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name))
  expect(loaded.filter((url) => url.startsWith('http') && !url.startsWith(`${device.origin}/`))).toEqual([])
})
