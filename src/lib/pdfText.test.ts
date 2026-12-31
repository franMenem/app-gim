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

test('height is measured from the top and from the edge of the page', () => {
  expect(toPdfPage([{ str: 'a', transform: [8, 0, 0, 9, 38, 710], width: 5 }, { type: 'beginMarkedContent' }], [10, 10, 610, 810]))
    .toEqual([{ str: 'a', x: 28, y: 100, size: 9, width: 5 }])
})

test('returns the texts per page and releases everything', async () => {
  const task = document([[item('uno')], [item('dos')]])
  await expect(readPdfText(file())).resolves.toEqual([
    [{ str: 'uno', x: 28, y: 700, size: 8, width: 12 }], [{ str: 'dos', x: 28, y: 700, size: 8, width: 12 }],
  ])
  expect(task.destroy).toHaveBeenCalled()
  expect(pdf.workerDestroy).toHaveBeenCalled()
  expect(workers[0].terminate).toHaveBeenCalled()
})

test('opens with no rendering, no fonts, no XFA, no wasm and no partial reading', async () => {
  document([[item('uno')]])
  await readPdfText(file())
  expect(pdf.getDocument.mock.calls[0][0]).toMatchObject({
    stopAtErrors: true, useSystemFonts: false, disableFontFace: true, enableXfa: false, useWasm: false,
    useWorkerFetch: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false, maxImageSize: 0, verbosity: 0,
  })
})

test('without the browser functions it downloads nothing', async () => {
  vi.stubGlobal('Promise', Object.assign(class extends Promise<unknown> {}, { withResolvers: undefined }))
  expect(await code(readPdfText(file()))).toBe('unsupported')
  expect(workers).toEqual([])
})

test.each([[true, 'download'], [false, 'offline']])('if the reader does not download (online: %s) it does not open the PDF', async (online, expected) => {
  boot = 'error'
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  expect(await code(readPdfText(file()))).toBe(expected)
  expect(pdf.getDocument).not.toHaveBeenCalled()
  expect(workers[0].terminate).toHaveBeenCalled()
})

test('after a failed download it can be retried', async () => {
  boot = 'error'
  await code(readPdfText(file()))
  boot = 'ready'
  document([[item('uno')]])
  expect(await code(readPdfText(file()))).toBe('ok')
})

test.each([['PasswordException', 'password'], ['InvalidPDFException', 'invalid'], ['UnknownErrorException', 'invalid']])(
  '%s is %s', async (errorName, expected) => {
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

test('a file that is too large is not opened', async () => {
  expect(await code(readPdfText(file(PDF_LIMITS.bytes + 1)))).toBe('too-large')
  expect(workers).toEqual([])
})

test('too many pages', async () => {
  const task = document(Array.from({ length: PDF_LIMITS.pages + 1 }, () => [item('a')]))
  expect(await code(readPdfText(file()))).toBe('too-many-pages')
  expect(task.destroy).toHaveBeenCalled()
})

test('with no text on any page it is scanned', async () => {
  document([[item(' ')], []])
  expect(await code(readPdfText(file()))).toBe('scanned')
})

test('at 30 seconds it is cut off and released', async () => {
  vi.useFakeTimers()
  const task = document([], new Promise(() => {}))
  const result = code(readPdfText(file()))
  await vi.advanceTimersByTimeAsync(PDF_LIMITS.ms + 1500)
  expect(await result).toBe('timeout')
  expect(task.destroy).toHaveBeenCalled()
  expect(workers[0].terminate).toHaveBeenCalled()
})

test('a reader that does not answer is a failed download', async () => {
  vi.useFakeTimers()
  boot = 'silent'
  const result = code(readPdfText(file()))
  await vi.advanceTimersByTimeAsync(PDF_LIMITS.ms + 1500)
  expect(await result).toBe('download')
})

test('cancelling before, during the download and during the reading', async () => {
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
