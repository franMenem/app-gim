import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test'
import type { ChildProcess } from 'node:child_process'
import { closeDevices, Device, enterAs, kill, noSideScroll, rows, sized, startApi } from './support'

/*
 * The label photo, with made-up data. The reading is fake (no test calls the model): since `page.route` does not work
 * with an active service worker (see `support.ts`), `fetch` is wrapped. The photo shrinking is the real one. They run
 * in series because they share ports.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(90_000)

const API_PORT = 8440
const APP_PORT = 4440
const USER = 'duenia'
const NAME = 'Galletitas de ejemplo'
const DONE = 'Leído de la foto. Comparalo con el paquete antes de guardar.'

let api: ChildProcess | undefined

test.beforeEach(async () => {
  api = await startApi(API_PORT)
})

test.afterEach(async () => {
  await closeDevices()
  await kill(api)
})

async function atForm(browser: Browser, options?: BrowserContextOptions): Promise<Page> {
  const device = await Device.open(browser, 'iphone', APP_PORT, `http://127.0.0.1:${API_PORT}`, undefined, options)
  await device.page.context().addInitScript((name) => {
    const real = window.fetch.bind(window)
    const sent = window as unknown as { photos: string[] }
    sent.photos = []
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.includes('/api/food-ai/label')) return real(input, init)
      sent.photos.push((JSON.parse(String(init?.body)) as { image: string }).image)
      return Promise.resolve(new Response(JSON.stringify({
        name, basis: 'portion', measure: 'g', portion: 30, kcal: 135, protein: 2, mismatch: false,
      })))
    }
  }, NAME)
  await enterAs(device.page, USER)
  await device.page.goto(`/comida`)
  await device.page.getByRole('link', { name: 'Agregar a cena' }).click()
  await device.page.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' }).click()
  await expect(device.page.getByRole('heading', { name: 'Alimento nuevo' })).toBeVisible()
  return device.page
}

/** An image drawn on the page, with something in it so it is not a flat color. */
async function drawn(page: Page, width: number, height: number, type: 'image/png' | 'image/jpeg'): Promise<Buffer> {
  const url = await page.evaluate(([w, h, kind]) => {
    const canvas = document.createElement('canvas')
    canvas.width = w as number
    canvas.height = h as number
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#000'
    for (let y = 40; y < canvas.height; y += 80) context.fillRect(40, y, canvas.width - 80, 24)
    return canvas.toDataURL(kind as string, 0.9)
  }, [width, height, type] as const)
  return Buffer.from(url.split(',')[1], 'base64')
}

/** Chooses the photo and returns the JPEG that went out to the server. */
async function takePhoto(page: Page, name: string, mimeType: string, buffer: Buffer): Promise<Buffer> {
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType, buffer })
  await expect(page.getByText(DONE)).toBeVisible({ timeout: 20_000 })
  const sent = await page.evaluate(() => (window as unknown as { photos: string[] }).photos)
  expect(sent).toHaveLength(1)
  return Buffer.from(sent[0], 'base64')
}

/** Width and height of a JPEG, read from its header, as the server does. */
function jpegSize(data: Buffer): [number, number] {
  expect([...data.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  let at = 2
  while (at + 9 <= data.length) {
    const marker = data[at + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)]
    at += 2 + data.readUInt16BE(at + 2)
  }
  throw new Error('no dimensions')
}

test('at 320 px: photo, review and save', async ({ browser }) => {
  const page = await atForm(browser, sized(320, 568))
  const png = await drawn(page, 4000, 3000, 'image/png')
  await noSideScroll(page, 'with the button')

  // the fake reading answers instantly: the reading screen is looked at by slowing down the shrinking
  await page.evaluate(() => {
    const real = HTMLImageElement.prototype.decode
    HTMLImageElement.prototype.decode = function () {
      return new Promise((done) => setTimeout(done, 1500)).then(() => real.call(this))
    }
  })
  await page.locator('input[type="file"]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByText('Leyendo la etiqueta…')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Nombre' })).toBeHidden()
  await noSideScroll(page, 'while reading')

  await expect(page.getByText(DONE)).toBeVisible({ timeout: 20_000 })
  await noSideScroll(page, 'with the result')
  await page.getByRole('button', { name: 'Agrandar la foto' }).click()
  await noSideScroll(page, 'with the photo enlarged')
  const sent = await page.evaluate(() => (window as unknown as { photos: string[] }).photos)
  expect(sent).toHaveLength(1)
  expect(jpegSize(Buffer.from(sent[0], 'base64'))).toEqual([1600, 1200])

  await expect(page.getByRole('textbox', { name: 'Calorías por porción' })).toHaveValue('135')
  expect(await rows(page, 'customFoods')).toEqual([])
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible()
  expect(await rows(page, 'customFoods')).toMatchObject([{ name: NAME, kcal: 135, portionGrams: 30 }])
})

/** The EXIF APP1 with a single entry: orientation 6 (rotate 90° to the right). */
const ROTATED = Buffer.from([
  0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
  0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
])

const ORIENTATION = 0x0112
const LOCATION = 0x8825

/** The tags of the first directory of each Exif block, which is where orientation and location go. */
function exifTags(data: Buffer): number[] {
  const tags: number[] = []
  for (let at = data.indexOf('Exif\0\0'); at >= 0; at = data.indexOf('Exif\0\0', at + 6)) {
    const tiff = data.subarray(at + 6)
    const big = tiff.toString('latin1', 0, 2) === 'MM'
    const short = (i: number) => (big ? tiff.readUInt16BE(i) : tiff.readUInt16LE(i))
    const start = big ? tiff.readUInt32BE(4) : tiff.readUInt32LE(4)
    for (let i = 0; i < short(start); i++) tags.push(short(start + 2 + i * 12))
  }
  return tags
}

test('a rotated photo arrives upright and without metadata', async ({ browser }) => {
  const page = await atForm(browser)
  const plain = await drawn(page, 800, 600, 'image/jpeg')
  const rotated = Buffer.concat([plain.subarray(0, 2), ROTATED, plain.subarray(2)])

  const sent = await takePhoto(page, 'rotated.jpg', 'image/jpeg', rotated)
  expect(jpegSize(sent)).toEqual([600, 800])
  // WebKit writes an Exif block of its own (color space and dimensions): it is not the photo's
  expect(sent.includes(ROTATED)).toBe(false)
  const tags = exifTags(sent)
  expect(tags).not.toContain(ORIENTATION)
  expect(tags).not.toContain(LOCATION)
})
