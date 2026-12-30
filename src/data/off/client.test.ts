import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fetchOffProduct, OFF_TIMEOUT_MS } from './client'

// Respuestas inventadas: ninguna prueba llama a Open Food Facts.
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

describe('consulta a Open Food Facts', () => {
  test('200', async () => {
    fetchMock.mockResolvedValue(reply(found()))
    expect(await fetchOffProduct(CODE)).toMatchObject({ kind: 'ok', product: { code: CODE, kcal: 450 } })
  })

  test('200 sin calorías, con su nombre', async () => {
    fetchMock.mockResolvedValue(reply(found({})))
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'noKcal', name: 'Galletitas' })
  })

  test('404 product_not_found es "no está"', async () => {
    fetchMock.mockResolvedValue(reply({ status: 'failure', result: { id: 'product_not_found' } }, 404))
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'missing' })
  })

  test.each<[string, () => Promise<Response>]>([
    ['429', async () => reply('', 429)],
    ['503', async () => reply('', 503)],
    ['404 con HTML', async () => reply('<html>', 404)],
    ['fetch que rechaza', async () => { throw new TypeError('Failed to fetch') }],
    ['200 con HTML', async () => reply('<html>')],
    ['200 sin product', async () => reply({ status: 'success' })],
    ['200 con null', async () => reply('null')],
    ['500 con product', async () => reply(found(), 500)],
  ])('%s: no está respondiendo', async (_, answer) => {
    fetchMock.mockImplementation(answer)
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'unavailable' })
  })

  test('sin señal no se consulta', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await fetchOffProduct(CODE)).toEqual({ kind: 'offline' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  /** Un pedido que no responde nunca: solo se corta por la señal. */
  const hang = () => fetchMock.mockImplementation((_, init) => new Promise<Response>((_, reject) => {
    init!.signal!.addEventListener('abort', () => reject(new DOMException('cortado', 'AbortError')))
  }))

  test('espera hasta 8 s', async () => {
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

  test('quien pregunta puede cortar la consulta', async () => {
    hang()
    const controller = new AbortController()
    const answer = fetchOffProduct(CODE, controller.signal)
    controller.abort()
    expect(await answer).toEqual({ kind: 'unavailable' })
    expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(true)
  })

  test('con la señal ya cortada no se consulta', async () => {
    expect(await fetchOffProduct(CODE, AbortSignal.abort())).toEqual({ kind: 'unavailable' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('solo viaja el código', async () => {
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
