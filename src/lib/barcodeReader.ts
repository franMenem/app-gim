/** The barcode reader (zxing-wasm). Its `.wasm` ships with the app: by default the library downloads it from a CDN. */
import { prepareZXingModule, purgeZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { readBarcode } from '../domain/food/barcode'

// Always the same object: that way the library recognizes what is already loaded.
const overrides = {
  locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
}

const OPTIONS: ReaderOptions = { formats: ['EAN13', 'EAN8', 'UPCA'], textMode: 'Plain', maxNumberOfSymbols: 1 }

/** Rejects if it does not load, and tries again the next time. */
export async function loadReader(): Promise<void> {
  try {
    await prepareZXingModule({ overrides, fireImmediately: true })
  } catch (error) {
    // `purgeZXingModule` also erases the `overrides`: that is why they are passed on every attempt
    purgeZXingModule()
    throw error
  }
}

/** The first valid code (including the store's own ones) from a photo or a video frame. */
export async function readCode(source: Blob | ImageData): Promise<string | undefined> {
  await loadReader()
  const results = await readBarcodes(source, OPTIONS)
  return results.map((result) => result.text).find((text) => readBarcode(text).kind !== 'invalid')
}
