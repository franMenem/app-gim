import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fetchOffProduct, OFF_TIMEOUT_MS } from './client'

// Made-up responses: no test calls Open Food Facts.
const CODE = '7790000000010'
const found = (nutriments: object = { 'energy-kcal_100g': 450 }) =>
  ({ status: 'success', result: { id: 'product_found' }, product: { product_name: 'Galletitas', nutriments } })
const reply = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Open Food Facts lookup', () => {
  test('200', async () => {
    fetchMock.mockResolvedValue(reply(found()))
    expect(await fetchOffProduct(CODE)).toMatchObject({ kind: 'ok', product: { code: CODE, kcal: 450 } })
  })

  test('200 without calories, with its name', async () => {
    fetchMock.mockResolvedValue(reply(found({})))
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'noKcal', name: 'Galletitas' })
  })

  test('404 product_not_found is "not there"', async () => {
    fetchMock.mockResolvedValue(reply({ status: 'failure', result: { id: 'product_not_found' } }, 404))
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'missing' })
  })

  test.each<[string, () => Promise<Response>]>([
    ['429', async () => reply('', 429)],
    ['503', async () => reply('', 503)],
    ['404 with HTML', async () => reply('<html>', 404)],
    ['fetch that rejects', async () => { throw new TypeError('Failed to fetch') }],
    ['200 with HTML', async () => reply('<html>')],
    ['200 without product', async () => reply({ status: 'success' })],
    ['200 with null', async () => reply('null')],
    ['500 with product', async () => reply(found(), 500)],
  ])('%s: it is not responding', async (_, answer) => {
    fetchMock.mockImplementation(answer)
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'unavailable' })
  })

  test('offline, no lookup is made', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'offline' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  /** A request that never responds: only the signal cuts it off. */
  const hang = () => fetchMock.mockImplementation((_, init) => new Promise<Response>((_, reject) => {
    init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
  }))

  test('waits up to 8 s', async () => {
    vi.useFakeTimers()
    hang()
    let answer: unknown
    void fetchOffProduct(CODE).then((result) => { answer = result })
    await vi.advanceTimersByTimeAsync(OFF_TIMEOUT_MS - 1)
    expect(answer).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    expect(answer).toEqual({ kind: 'unavailable' })
    expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(true)
    expect(OFF_TIMEOUT_MS).toBe(8000)
  })

  test('the caller can abort the lookup', async () => {
    hang()
    const controller = new AbortController()
    const answer = fetchOffProduct(CODE, controller.signal)
    controller.abort()
    expect(await answer).toEqual({ kind: 'unavailable' })
    expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(true)
  })

  test('with the signal already aborted no lookup is made', async () => {
    expect(await fetchOffProduct(CODE, AbortSignal.abort())).toEqual({ kind: 'unavailable' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('only the code is sent', async () => {
    fetchMock.mockResolvedValue(reply(found()))
    await fetchOffProduct(CODE)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`https://world.openfoodfacts.org/api/v3.4/product/${CODE}.json?fields=product_name,product_name_es,` +
      'brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity_unit,nutrition_data_per')
    expect(Object.keys(init!).sort()).toEqual(['credentials', 'referrerPolicy', 'signal'])
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' })
  })
})
