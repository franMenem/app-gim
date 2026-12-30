import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fitWithin, LABEL_MAX_BYTES, LABEL_MAX_SIDE, PhotoError, prepareLabelPhoto, toBase64 } from './labelPhoto'

/* jsdom no decodifica ni dibuja: la imagen y el canvas son de mentira. */

const photo = { width: 4032, height: 3024, decodes: true }
const revoked = vi.fn()
const drawn = vi.fn()
const asked: Array<{ quality: number; type: string; width: number; height: number }> = []
let sizes: Array<number | null> = []
let canvas: HTMLCanvasElement | undefined

class FakeImage {
  src = ''
  imageSmoothingQuality = ''
  get naturalWidth() { return photo.width }
  get naturalHeight() { return photo.height }
  async decode() {
    if (!photo.decodes) throw new Error('no se puede')
  }
}

/** Un blob de ese tamaño, sin reservar los bytes de verdad. */
const blobOf = (size: number) => Object.defineProperty(new Blob([], { type: 'image/jpeg' }), 'size', { value: size })

beforeEach(() => {
  Object.assign(photo, { width: 4032, height: 3024, decodes: true })
  revoked.mockReset()
  drawn.mockReset()
  asked.length = 0
  sizes = [1000]
  canvas = undefined
  vi.stubGlobal('Image', FakeImage)
  URL.createObjectURL = () => 'blob:foto'
  URL.revokeObjectURL = revoked
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ fillRect: () => {}, drawImage: drawn }) as never,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done, type, quality) {
    canvas = this
    asked.push({ quality: quality as number, type: type!, width: this.width, height: this.height })
    const size = sizes[Math.min(asked.length, sizes.length) - 1]
    done(size === null ? null : blobOf(size))
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const file = new Blob(['x'], { type: 'image/heic' })

test.each([
  [4032, 3024, 1600, 1200],
  [3024, 4032, 1200, 1600],
  [800, 600, 800, 600],
  [5000, 1, 1600, 1],
])('fitWithin: %i x %i', (width, height, toWidth, toHeight) => {
  expect(fitWithin(width, height, LABEL_MAX_SIDE)).toEqual({ width: toWidth, height: toHeight })
})

describe('prepareLabelPhoto', () => {
  test('sale en JPEG con el tamaño achicado', async () => {
    const result = await prepareLabelPhoto(file)
    expect(result.size).toBe(1000)
    expect(asked).toEqual([{ quality: 0.85, type: 'image/jpeg', width: 1600, height: 1200 }])
    expect(drawn).toHaveBeenCalledWith(expect.any(FakeImage), 0, 0, 1600, 1200)
  })

  test('no agranda una foto chica', async () => {
    Object.assign(photo, { width: 800, height: 600 })
    await prepareLabelPhoto(file)
    expect(asked[0]).toMatchObject({ width: 800, height: 600 })
  })

  test('baja la calidad hasta que entra', async () => {
    sizes = [2_000_000, 1_000_000]
    expect((await prepareLabelPhoto(file)).size).toBe(1_000_000)
    expect(asked.map((call) => call.quality)).toEqual([0.85, 0.7])
  })

  test('si ni con la menor entra, PhotoError', async () => {
    sizes = [LABEL_MAX_BYTES + 1]
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
    expect(asked.map((call) => call.quality)).toEqual([0.85, 0.7, 0.55])
  })

  test('si decode falla o toBlob da null, PhotoError', async () => {
    photo.decodes = false
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
    photo.decodes = true
    sizes = [null]
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
  })

  test('libera la dirección y el canvas, también al fallar', async () => {
    await prepareLabelPhoto(file)
    expect(revoked).toHaveBeenCalledWith('blob:foto')
    expect([canvas!.width, canvas!.height]).toEqual([0, 0])

    revoked.mockReset()
    sizes = [null]
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
    expect(revoked).toHaveBeenCalledWith('blob:foto')
    expect([canvas!.width, canvas!.height]).toEqual([0, 0])
  })
})

test('toBase64 sin el prefijo', async () => {
  expect(await toBase64(new Blob(['hola'], { type: 'image/jpeg' }))).toBe('aG9sYQ==')
})
