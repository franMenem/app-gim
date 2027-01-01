import { beforeEach, describe, expect, test, vi } from 'vitest'
import { prepareZXingModule, purgeZXingModule, readBarcodes, type ReadResult } from 'zxing-wasm/reader'
import { loadReader, readCode } from './barcodeReader'

vi.mock('zxing-wasm/reader', () => ({ prepareZXingModule: vi.fn(), purgeZXingModule: vi.fn(), readBarcodes: vi.fn() }))

const prepare = vi.mocked(prepareZXingModule)
const read = vi.mocked(readBarcodes)
const found = (...texts: string[]) => texts.map((text) => ({ text }) as ReadResult)
const photo = new Blob(['foto'])

/** What was passed to the library on call number `call`. */
const overridesOf = (call: number) => prepare.mock.calls[call][0]!.overrides as {
  locateFile: (path: string, prefix: string) => string
}

beforeEach(() => {
  vi.resetAllMocks()
  prepare.mockResolvedValue({} as never)
  read.mockResolvedValue([])
})

describe('barcode reader', () => {
  test('serves the .wasm from the app, not from a CDN', async () => {
    await loadReader()
    const { locateFile } = overridesOf(0)
    expect(locateFile('zxing_reader.wasm', 'x/')).toContain('zxing_reader')
    expect(locateFile('zxing_reader.wasm', 'x/')).not.toContain('jsdelivr')
    expect(locateFile('zxing_reader.wasm', 'x/')).not.toContain('x/')
    expect(locateFile('otro.js', 'x/')).toBe('x/otro.js')
  })

  test('if it fails, it purges, and the retry prepares again with the same overrides', async () => {
    prepare.mockRejectedValueOnce(new Error('no network'))
    await expect(loadReader()).rejects.toThrow('no network')
    expect(purgeZXingModule).toHaveBeenCalledTimes(1)
    await loadReader()
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(overridesOf(1)).toBe(overridesOf(0))
    expect(prepare.mock.calls[1][0]).toMatchObject({ fireImmediately: true })
  })

  test('if it does not load, it does not try to read', async () => {
    prepare.mockRejectedValueOnce(new Error('no network'))
    await expect(readCode(photo)).rejects.toThrow('no network')
    expect(read).not.toHaveBeenCalled()
  })

  test('asks for EAN13, EAN8 and UPCA', async () => {
    await readCode(photo)
    expect(read).toHaveBeenCalledWith(photo,
      { formats: ['EAN13', 'EAN8', 'UPCA'], textMode: 'Plain', maxNumberOfSymbols: 1 })
  })

  test('skips an invalid text and returns the valid one', async () => {
    read.mockResolvedValue(found('123', '7790000000010'))
    expect(await readCode(photo)).toBe('7790000000010')
  })

  test('with no results, undefined', async () => {
    expect(await readCode(photo)).toBeUndefined()
  })
})
