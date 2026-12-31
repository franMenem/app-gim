/**
 * Opens a PDF on the phone with pdf.js and returns its texts with their position, per page. It knows nothing about labs
 * and chooses no messages. pdf.js is downloaded only when used, and the file is neither sent out nor saved.
 */
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PdfPage } from '../domain/labs/pdf/types'

export type PdfTextErrorCode =
  | 'cancelled'
  | 'unsupported' // the browser does not have what pdf.js needs
  | 'offline' // the reader was not downloaded and the phone says there is no signal
  | 'download' // the reader was not downloaded for another reason
  | 'password'
  | 'invalid' // it is not a PDF or it is damaged
  | 'too-large'
  | 'too-many-pages'
  | 'timeout'
  | 'scanned' // no page has text

/** The message is only the code: nothing from the file reaches an error or a log. */
export class PdfTextError extends Error {
  constructor(readonly code: PdfTextErrorCode) {
    super(code)
    this.name = 'PdfTextError'
  }
}

export const PDF_LIMITS = { bytes: 10 * 1024 * 1024, pages: 20, ms: 30_000 } as const

/**
 * What pdf.js uses and its *legacy* build does not polyfill, plus `URL.parse`, which arrived with iOS 18, the oldest
 * one supported. It is checked before importing it, because on import it adds its own.
 */
function supported(): boolean {
  return typeof Worker === 'function' && typeof (Promise as { withResolvers?: unknown }).withResolvers === 'function'
    && typeof AbortSignal.any === 'function' && typeof URL.parse === 'function'
}

/** From pdf.js texts (origin at the bottom left) to the app's (the height, from the top). */
export function toPdfPage(items: readonly object[], view: readonly number[]): PdfPage {
  return items.flatMap((item) => {
    if (!('str' in item)) return []
    const { str, transform, width } = item as { str: string; transform: number[]; width: number }
    return [{ str, x: transform[4] - view[0], y: view[3] - transform[5], size: Math.abs(transform[3]), width }]
  })
}

/** Each wait can be cancelled and has a time limit. */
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

/** The worker having reported that it started is the proof that it was downloaded. */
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
    // First the whole reader. The worker is created here: if pdf.js does not find it, it uses a fallback that keeps the
    // error stored and makes retries fail.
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
    // pdf.js types ask for `null` in `port`, but it is the way to pass it an already started worker
    pdfWorker = new pdfjs.PDFWorker({ port: port as unknown as null })
    // only extract text: no drawing, no PDF fonts, no XFA or wasm, and a damaged file should fail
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
    // with the worker stuck, destroying never finishes: wait a moment and then cut it off
    await Promise.race([task?.destroy().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))])
    pdfWorker?.destroy()
  }
}
