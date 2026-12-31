/**
 * Abre un PDF en el teléfono con pdf.js y devuelve sus textos con posición, por página. No sabe de laboratorios ni
 * elige mensajes. pdf.js se baja recién al usarlo y el archivo no sale ni se guarda.
 */
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PdfPage } from '../domain/labs/pdf/types'

export type PdfTextErrorCode =
  | 'cancelled'
  | 'unsupported' // el navegador no tiene lo que pdf.js necesita
  | 'offline' // no se bajó el lector y el teléfono dice que no hay señal
  | 'download' // no se bajó el lector por otra causa
  | 'password'
  | 'invalid' // no es un PDF o está dañado
  | 'too-large'
  | 'too-many-pages'
  | 'timeout'
  | 'scanned' // ninguna página tiene texto

/** El mensaje es solo el código: nada del archivo llega a un error ni a un registro. */
export class PdfTextError extends Error {
  constructor(readonly code: PdfTextErrorCode) {
    super(code)
    this.name = 'PdfTextError'
  }
}

export const PDF_LIMITS = { bytes: 10 * 1024 * 1024, pages: 20, ms: 30_000 } as const

/**
 * Lo que pdf.js usa y su versión *legacy* no completa, más `URL.parse`, que llegó con iOS 18, el más viejo que se
 * admite. Se mira antes de importarlo, porque al importarse agrega las suyas.
 */
function supported(): boolean {
  return typeof Worker === 'function' && typeof (Promise as { withResolvers?: unknown }).withResolvers === 'function'
    && typeof AbortSignal.any === 'function' && typeof URL.parse === 'function'
}

/** De los textos de pdf.js (origen abajo a la izquierda) a los de la app (la altura, desde arriba). */
export function toPdfPage(items: readonly object[], view: readonly number[]): PdfPage {
  return items.flatMap((item) => {
    if (!('str' in item)) return []
    const { str, transform, width } = item as { str: string; transform: number[]; width: number }
    return [{ str, x: transform[4] - view[0], y: view[3] - transform[5], size: Math.abs(transform[3]), width }]
  })
}

/** Cada espera se puede cancelar y tiene un tope. */
function limit(signal: AbortSignal | undefined, late: PdfTextErrorCode) {
  let fail: (error: PdfTextError) => void
  const failed = new Promise<never>((_, reject) => {
    fail = reject
  })
  failed.catch(() => {})
  const abort = () => fail(new PdfTextError('cancelled'))
  signal?.addEventListener('abort', abort)
  if (signal?.aborted) abort()
  const timer = setTimeout(() => fail(new PdfTextError(late)), PDF_LIMITS.ms)
  return {
    wait: <T>(promise: Promise<T>): Promise<T> => Promise.race([failed, promise]),
    end() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    },
  }
}

/** Que el worker haya avisado que arrancó es la prueba de que se bajó. */
function started(worker: Worker): Promise<void> {
  return new Promise((resolve, reject) => {
    worker.addEventListener('message', (event) => {
      if ((event.data as { action?: unknown } | null)?.action === 'ready') resolve()
    })
    worker.addEventListener('error', () => reject(new Error('worker')))
  })
}

const downloadFailure = () => new PdfTextError(navigator.onLine === false ? 'offline' : 'download')

export async function readPdfText(file: Blob, { signal }: { signal?: AbortSignal } = {}): Promise<PdfPage[]> {
  if (signal?.aborted) throw new PdfTextError('cancelled')
  if (!supported()) throw new PdfTextError('unsupported')
  if (file.size > PDF_LIMITS.bytes) throw new PdfTextError('too-large')

  let worker: Worker | undefined
  try {
    // Primero el lector entero. El worker se crea acá: si pdf.js no lo encuentra usa un plan B que deja guardado el
    // error y hace fallar los reintentos.
    const download = limit(signal, 'download')
    let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs')
    try {
      pdfjs = await download.wait(import('pdfjs-dist/legacy/build/pdf.mjs'))
      worker = new Worker(workerUrl, { type: 'module' })
      await download.wait(started(worker))
    } catch (error) {
      if (error instanceof PdfTextError && error.code === 'cancelled') throw error
      throw downloadFailure()
    } finally {
      download.end()
    }
    return await extract(pdfjs, worker, file, signal)
  } finally {
    worker?.terminate()
  }
}

async function extract(
  pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs'), port: Worker, file: Blob, signal: AbortSignal | undefined,
): Promise<PdfPage[]> {
  const reading = limit(signal, 'timeout')
  let pdfWorker: InstanceType<typeof pdfjs.PDFWorker> | undefined
  let task: ReturnType<typeof pdfjs.getDocument> | undefined
  try {
    const data = new Uint8Array(await reading.wait(file.arrayBuffer()))
    // los tipos de pdf.js piden `null` en `port`, pero es la forma de pasarle un worker ya arrancado
    pdfWorker = new pdfjs.PDFWorker({ port: port as unknown as null })
    // solo sacar texto: sin dibujar, sin fuentes del PDF, sin XFA ni wasm, y que un archivo dañado falle
    task = pdfjs.getDocument({
      data, worker: pdfWorker, stopAtErrors: true, useSystemFonts: false, disableFontFace: true, enableXfa: false,
      useWasm: false, useWorkerFetch: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false,
      maxImageSize: 0, verbosity: 0,
    })
    const opened = await reading.wait(task.promise)
    if (opened.numPages > PDF_LIMITS.pages) throw new PdfTextError('too-many-pages')
    const pages: PdfPage[] = []
    for (let n = 1; n <= opened.numPages; n++) {
      const page = await reading.wait(opened.getPage(n))
      const content = await reading.wait(page.getTextContent())
      pages.push(toPdfPage(content.items, page.view))
    }
    if (pages.every((page) => page.every((item) => item.str.trim() === ''))) throw new PdfTextError('scanned')
    return pages
  } catch (error) {
    if (error instanceof PdfTextError) throw error
    throw new PdfTextError((error as Error | undefined)?.name === 'PasswordException' ? 'password' : 'invalid')
  } finally {
    reading.end()
    // con el worker trabado, destruir no termina nunca: se espera un momento y después se lo corta
    await Promise.race([task?.destroy().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))])
    pdfWorker?.destroy()
  }
}
