import { PDF_LIMITS, PdfTextError, readPdfText, toPdfPage } from './pdfText'

const pdf = vi.hoisted(() => ({ getDocument: vi.fn(), workerDestroy: vi.fn() }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: pdf.getDocument,
  PDFWorker: class {
    destroy = pdf.workerDestroy
  },
}))

/** The browser starts the worker and it reports that it is ready, or the download fails. */
let boot: 'ready' | 'error' | 'silent'
let workers: FakeWorker[]
class FakeWorker extends EventTarget {
  terminate = vi.fn()
  constructor() {
    super()
    workers.push(this)
    const mode = boot
    queueMicrotask(() => {
      if (mode === 'ready') this.dispatchEvent(new MessageEvent('message', { data: { action: 'ready' } }))
      if (mode === 'error') this.dispatchEvent(new Event('error'))
    })
  }
}

const item = (str: string, x = 28, y = 100) => ({ str, transform: [8, 0, 0, 8, x, y], width: 12 })

/** A simulated document: each page is the list of its texts. */
function document(pages: ReturnType<typeof item>[][], promise?: Promise<unknown>) {
  const task = {
    destroy: vi.fn(() => Promise.resolve()),
    promise: promise ?? Promise.resolve({
      numPages: pages.length,
      getPage: (n: number) => Promise.resolve({ view: [0, 0, 600, 800], getTextContent: () => Promise.resolve({ items: pages[n - 1] }) }),
    }),
  }
  pdf.getDocument.mockReturnValue(task)
  return task
}

const file = (size = 10) => ({ size, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }) as unknown as Blob
const code = (promise: Promise<unknown>) => promise.then(() => 'ok', (error: unknown) => (error as PdfTextError).code)

beforeEach(() => {
  boot = 'ready'
  workers = []
  pdf.getDocument.mockReset()
  pdf.workerDestroy.mockReset()
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('la altura se mide desde arriba y desde el borde de la página', () => {
  expect(toPdfPage([{ str: 'a', transform: [8, 0, 0, 9, 38, 710], width: 5 }, { type: 'beginMarkedContent' }], [10, 10, 610, 810]))
    .toEqual([{ str: 'a', x: 28, y: 100, size: 9, width: 5 }])
})

test('devuelve los textos por página y suelta todo', async () => {
  const task = document([[item('uno')], [item('dos')]])
  await expect(readPdfText(file())).resolves.toEqual([
    [{ str: 'uno', x: 28, y: 700, size: 8, width: 12 }], [{ str: 'dos', x: 28, y: 700, size: 8, width: 12 }],
  ])
  expect(task.destroy).toHaveBeenCalled()
  expect(pdf.workerDestroy).toHaveBeenCalled()
  expect(workers[0].terminate).toHaveBeenCalled()
})

test('abre sin dibujar, sin fuentes, sin XFA, sin wasm y sin leer a medias', async () => {
  document([[item('uno')]])
  await readPdfText(file())
  expect(pdf.getDocument.mock.calls[0][0]).toMatchObject({
    stopAtErrors: true, useSystemFonts: false, disableFontFace: true, enableXfa: false, useWasm: false,
    useWorkerFetch: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, maxImageSize: 0, verbosity: 0,
  })
})

test('sin las funciones del navegador no baja nada', async () => {
  vi.stubGlobal('Promise', Object.assign(class extends Promise<unknown> {}, { withResolvers: undefined }))
  expect(await code(readPdfText(file()))).toBe('unsupported')
  expect(workers).toEqual([])
})

test.each([[true, 'download'], [false, 'offline']])('si el lector no baja (con señal: %s) no abre el PDF', async (online, expected) => {
  boot = 'error'
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  expect(await code(readPdfText(file()))).toBe(expected)
  expect(pdf.getDocument).not.toHaveBeenCalled()
  expect(workers[0].terminate).toHaveBeenCalled()
})

test('después de una bajada fallida se puede reintentar', async () => {
  boot = 'error'
  await code(readPdfText(file()))
  boot = 'ready'
  document([[item('uno')]])
  expect(await code(readPdfText(file()))).toBe('ok')
})

test.each([['PasswordException', 'password'], ['InvalidPDFException', 'invalid'], ['UnknownErrorException', 'invalid']])(
  '%s es %s', async (errorName, expected) => {
    const failed = Promise.reject(Object.assign(new Error('detalle del archivo'), { name: errorName }))
    failed.catch(() => {})
    const task = document([], failed)
    const error = await readPdfText(file()).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(PdfTextError)
    expect((error as PdfTextError).code).toBe(expected)
    expect((error as Error).message).not.toContain('detalle')
    expect(task.destroy).toHaveBeenCalled()
    expect(workers[0].terminate).toHaveBeenCalled()
  })

test('un archivo demasiado pesado no se abre', async () => {
  expect(await code(readPdfText(file(PDF_LIMITS.bytes + 1)))).toBe('too-large')
  expect(workers).toEqual([])
})

test('demasiadas páginas', async () => {
  const task = document(Array.from({ length: PDF_LIMITS.pages + 1 }, () => [item('a')]))
  expect(await code(readPdfText(file()))).toBe('too-many-pages')
  expect(task.destroy).toHaveBeenCalled()
})

test('sin texto en ninguna página es escaneado', async () => {
  document([[item(' ')], []])
  expect(await code(readPdfText(file()))).toBe('scanned')
})

test('a los 30 segundos se corta y se suelta', async () => {
  vi.useFakeTimers()
  const task = document([], new Promise(() => {}))
  const result = code(readPdfText(file()))
  await vi.advanceTimersByTimeAsync(PDF_LIMITS.ms + 1500)
  expect(await result).toBe('timeout')
  expect(task.destroy).toHaveBeenCalled()
  expect(workers[0].terminate).toHaveBeenCalled()
})

test('un lector que no contesta es una bajada fallida', async () => {
  vi.useFakeTimers()
  boot = 'silent'
  const result = code(readPdfText(file()))
  await vi.advanceTimersByTimeAsync(PDF_LIMITS.ms + 1500)
  expect(await result).toBe('download')
})

test('cancelar antes, durante la bajada y durante la lectura', async () => {
  expect(await code(readPdfText(file(), { signal: AbortSignal.abort() }))).toBe('cancelled')
  expect(workers).toEqual([])

  boot = 'silent'
  const downloading = new AbortController()
  const first = code(readPdfText(file(), { signal: downloading.signal }))
  await vi.waitFor(() => expect(workers).toHaveLength(1))
  downloading.abort()
  expect(await first).toBe('cancelled')
  expect(workers[0].terminate).toHaveBeenCalled()

  boot = 'ready'
  const task = document([], new Promise(() => {}))
  const reading = new AbortController()
  const second = code(readPdfText(file(), { signal: reading.signal }))
  await vi.waitFor(() => expect(pdf.getDocument).toHaveBeenCalled())
  reading.abort()
  expect(await second).toBe('cancelled')
  expect(task.destroy).toHaveBeenCalled()
  expect(workers[1].terminate).toHaveBeenCalled()
})
