/** El lector de códigos (zxing-wasm). Su `.wasm` viaja con la app: por defecto la librería lo baja de un CDN. */
import { prepareZXingModule, purgeZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import { readBarcode } from '../domain/food/barcode'

// Siempre el mismo objeto: así la librería reconoce lo ya cargado.
const overrides = {
  locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
}

const OPTIONS: ReaderOptions = { formats: ['EAN13', 'EAN8', 'UPCA'], textMode: 'Plain', maxNumberOfSymbols: 1 }

/** Rechaza si no carga, y la vez siguiente vuelve a probar. */
export async function loadReader(): Promise<void> {
  try {
    await prepareZXingModule({ overrides, fireImmediately: true })
  } catch (error) {
    // `purgeZXingModule` borra también los `overrides`: por eso se pasan en cada intento
    purgeZXingModule()
    throw error
  }
}

/** El primer código válido (también los del comercio) de una foto o de un cuadro del video. */
export async function readCode(source: Blob | ImageData): Promise<string | undefined> {
  await loadReader()
  const results = await readBarcodes(source, OPTIONS)
  return results.map((result) => result.text).find((text) => readBarcode(text).kind !== 'invalid')
}
