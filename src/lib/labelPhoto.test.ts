import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fitWithin, LABEL_MAX_BYTES, LABEL_MAX_SIDE, PhotoError, prepareLabelPhoto, toBase64 } from './labelPhoto'

/* jsdom neither decodes nor draws: the image and the canvas are fake. */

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
    if (!photo.decodes) throw new Error('cannot decode')
  }
}

/** A blob of that size, without actually allocating the bytes. */
const blobOf = (size: number) => Object.defineProperty(new Blob([], { type: 'image/jpeg' }), 'size', { value: size })

beforeEach(() => {
  Object.assign(photo, { width: 4032, height: 3024, decodes: true })
  revoked.mockReset()
  drawn.mockReset()
  asked.length = 0
  sizes = [1000]
  canvas = undefined
  vi.stubGlobal('Image', FakeImage)
  URL.createObjectURL = () => 'blob:photo'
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
  test('comes out as a JPEG at the shrunk size', async () => {
    const result = await prepareLabelPhoto(file)
    expect(result.size).toBe(1000)
    expect(asked).toEqual([{ quality: 0.85, type: 'image/jpeg', width: 1600, height: 1200 }])
    expect(drawn).toHaveBeenCalledWith(expect.any(FakeImage), 0, 0, 1600, 1200)
  })

  test('does not enlarge a small photo', async () => {
    Object.assign(photo, { width: 800, height: 600 })
    await prepareLabelPhoto(file)
    expect(asked[0]).toMatchObject({ width: 800, height: 600 })
  })

  test('lowers the quality until it fits', async () => {
    sizes = [2_000_000, 1_000_000]
    expect((await prepareLabelPhoto(file)).size).toBe(1_000_000)
    expect(asked.map((call) => call.quality)).toEqual([0.85, 0.7])
  })

  test('if it does not fit even with the lowest, PhotoError', async () => {
    sizes = [LABEL_MAX_BYTES + 1]
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
    expect(asked.map((call) => call.quality)).toEqual([0.85, 0.7, 0.55])
  })

  test('if decode fails or toBlob gives null, PhotoError', async () => {
    photo.decodes = false
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
    photo.decodes = true
    sizes = [null]
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
  })

  test('releases the address and the canvas, also on failure', async () => {
    await prepareLabelPhoto(file)
    expect(revoked).toHaveBeenCalledWith('blob:photo')
    expect([canvas!.width, canvas!.height]).toEqual([0, 0])

    revoked.mockReset()
    sizes = [null]
    await expect(prepareLabelPhoto(file)).rejects.toThrow(PhotoError)
    expect(revoked).toHaveBeenCalledWith('blob:photo')
    expect([canvas!.width, canvas!.height]).toEqual([0, 0])
  })
})

test('toBase64 without the prefix', async () => {
  expect(await toBase64(new Blob(['hello'], { type: 'image/jpeg' }))).toBe('aGVsbG8=')
})
