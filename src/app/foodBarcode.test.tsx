import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { CameraFailure } from '../components/food/Scanner'
import { db } from '../data/db'
import type { FoodEntry } from '../domain/types'
import { loadReader, readCode } from '../lib/barcodeReader'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* Scanning a product, with the whole app. The camera, the reader and Open Food Facts are fake; the data, made up. */

const scanner = vi.hoisted(() => ({
  onRead: (_: string) => {},
  onFailure: (_: CameraFailure) => {},
}))
vi.mock('../components/food/Scanner', () => ({
  Scanner: (props: typeof scanner) => {
    useEffect(() => { Object.assign(scanner, props) })
    return <div data-testid="camera" />
  },
}))
vi.mock('../lib/barcodeReader', () => ({ loadReader: vi.fn(), readCode: vi.fn() }))

const TODAY = '2026-03-10'
const CODE = '7790000000010'
const OFF = `off:${CODE}`
const NAME = 'Galletitas de ejemplo · Marca'
const SCAN = `/comida/codigo?dia=${TODAY}&comida=cena`
const ADD = `/comida/agregar?dia=${TODAY}&comida=cena`
const AMOUNT = (id: string) => `/comida/cantidad?dia=${TODAY}&comida=cena&alimento=${encodeURIComponent(id)}`

const INVALID = 'Ese número no es un código de barras válido. Revisalo.'
const DENIED = 'No hay permiso para usar la cámara. Podés sacar una foto o escribir el número.'
const NO_CAMERA = 'No se pudo abrir la cámara.'
const NO_READER = 'No se pudo cargar el lector. Escribí el número.'
const NO_CODE = 'No encontramos un código en la foto. Probá más cerca y sin reflejos.'
const HELP = '¿No lo lee? Alejá un poco el teléfono, sacá una foto o escribí el número.'
const MISSING = 'Ese producto no está en Open Food Facts.'

const product = (over: object = {}) => ({
  product_name_es: 'Galletitas de ejemplo', brands: 'Marca', serving_quantity: 30,
  nutriments: { 'energy-kcal_100g': 450, proteins_100g: 7 }, ...over,
})
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const answer = vi.fn<() => Promise<Response>>()
/** The requests to Open Food Facts; the rest (the sync) fails. */
const asked = vi.fn<(url: string) => void>()
const fetchMock = vi.fn<(input: unknown) => Promise<Response>>()

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  await db.meta.put({ key: 'lastSyncAt', value: new Date(2026, 2, 10, 8).toISOString() })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
  vi.resetAllMocks()
  vi.mocked(loadReader).mockResolvedValue()
  answer.mockImplementation(async () => json({ product: product() }))
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input)
    if (!url.includes('openfoodfacts')) throw new TypeError('sin red')
    asked(url)
    return answer()
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const camera = () => screen.queryByTestId('camera')
const numberBox = () => screen.getByRole('textbox', { name: 'O escribí el número' })
const button = (name: string) => screen.getByRole('button', { name })
const link = (name: string | RegExp) => screen.getByRole('link', { name })
const status = () => screen.getAllByRole('status').map((e) => e.textContent).join('')
const says = (text: string) => screen.findByText(text)
const amountBox = () => screen.findByRole('textbox', { name: 'Cantidad' })
const entries = () => db.foodEntries.toArray()
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement
const photo = () => fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'foto.jpg', { type: 'image/jpeg' })] } })

/** The scanning screen, with the camera already on, on top of the search. */
async function openScan() {
  const app = renderApp('/rutina')
  await app.go('/comida')
  await app.user.click(await screen.findByRole('link', { name: 'Agregar a cena' }))
  await app.user.click(await screen.findByRole('link', { name: 'Escanear código de barras' }))
  await screen.findByTestId('camera')
  return app
}
async function search(app: Awaited<ReturnType<typeof openScan>>, code = CODE) {
  await app.user.clear(numberBox())
  await app.user.type(numberBox(), code)
  await app.user.click(button('Buscar'))
}
const ate = (data: Partial<FoodEntry> = {}) => repos.food.addEntry({
  day: '2026-03-09', meal: 'lunch', foodId: OFF, name: NAME, grams: 60, units: 2, unitName: 'porción/porciones', kcalPer100: 450,
  proteinPer100: 7, measure: 'g', ...data,
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}

describe('the search screen button', () => {
  test('it is there when logging and not in the diet; it opens the Scan screen, without the bottom menu', async () => {
    const diet = renderApp('/comida/dieta/agregar?dieta=new&comida=cena&opcion=new')
    await screen.findByRole('searchbox')
    expect(screen.queryByRole('link', { name: 'Escanear código de barras' })).not.toBeInTheDocument()
    diet.unmount()

    const app = await openScan()
    expect(app.location()).toBe(SCAN)
    expect(screen.getByRole('heading', { level: 1, name: 'Escanear' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByText('Poné el código dentro del recuadro.')).toBeInTheDocument()
    expect(screen.getByText('Open Food Facts recibe el número y, como cualquier sitio, tu dirección de internet. La cámara no graba nada.'))
      .toBeInTheDocument()
    expect(numberBox()).toHaveAttribute('inputmode', 'numeric')
    expect(screen.queryByRole('button', { name: 'Escanear de nuevo' })).not.toBeInTheDocument()
  })
})

describe('from a barcode to the amount', () => {
  test('number, "Buscar", "Anotar"', async () => {
    const app = await openScan()
    await search(app)
    expect(await amountBox()).toHaveValue('1')
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeInTheDocument()
    const totals = screen.getByRole('group', { name: 'Calorías y proteínas' })
    expect(totals).toHaveTextContent('135kcal2 gproteínas')
    expect(screen.getByText('450 kcal cada 100 g')).toBeInTheDocument()
    expect(link('Open Food Facts')).toHaveAttribute('href', `https://world.openfoodfacts.org/product/${CODE}`)
    expect(screen.getByText('Compará con la etiqueta.')).toBeInTheDocument()
    expect(screen.queryByText('Editar este alimento')).not.toBeInTheDocument()
    expect(screen.queryByText(/no cierran/)).not.toBeInTheDocument()

    await app.user.click(button('Anotar'))
    await waitFor(() => expect(app.location()).toBe('/comida'))
    expect(await entries()).toMatchObject([{ foodId: OFF, units: 1, grams: 30, kcalPer100: 450, proteinPer100: 7 }])
    await app.back()
    expect(app.location()).toBe('/rutina')
  })

  test('back from the amount returns to the search screen, not to the scanner', async () => {
    const app = await openScan()
    await search(app)
    await amountBox()
    await app.back()
    expect(app.location()).toBe(ADD)
  })

  test('camera read: the number goes into the field and is looked up only once', async () => {
    const response = deferred<Response>()
    answer.mockReturnValue(response.promise)
    await openScan()
    await act(async () => scanner.onRead(CODE))
    expect(numberBox()).toHaveValue(CODE)
    expect(camera()).not.toBeInTheDocument()
    expect(status()).toContain('Buscando el producto…')
    expect(screen.queryByRole('button', { name: 'Escanear de nuevo' })).not.toBeInTheDocument()
    await act(async () => response.resolve(json({ product: product() })))
    await amountBox()
    expect(asked).toHaveBeenCalledTimes(1)
  })

  test('values that do not add up: it warns and still allows logging', async () => {
    answer.mockImplementation(async () => json({ product: product({ nutriments: { 'energy-kcal_100g': 120, 'energy-kj_100g': 251 } }) }))
    const app = await openScan()
    await search(app)
    expect(await says('Estos valores no cierran. Mirá la etiqueta antes de anotar.')).toHaveAttribute('role', 'alert')
    expect(button('Anotar')).toBeEnabled()
  })

  test('reloading the amount screen of an off: product that was never logged does not lose it', async () => {
    const option = { id: OFF, name: NAME, kcal: 450, measure: 'g' }
    renderApp({ pathname: '/comida/cantidad', search: `?dia=${TODAY}&comida=cena&alimento=${encodeURIComponent(OFF)}`,
      state: { pasos: 0, producto: { option, doubtful: true } } })
    expect(await amountBox()).toHaveValue('100')
    expect(screen.getByRole('heading', { level: 1, name: NAME })).toBeInTheDocument()
    expect(screen.getByText(/no cierran/)).toBeInTheDocument()
  })

  test('an off: product with neither state nor entries is no longer there', async () => {
    renderApp(AMOUNT(OFF))
    expect(await says('Ese alimento ya no está.')).toBeInTheDocument()
  })

  test('a deleted custom food that has entries still says it is no longer there', async () => {
    await ate({ foodId: 'borrado' })
    renderApp(AMOUNT('borrado'))
    expect(await says('Ese alimento ya no está.')).toBeInTheDocument()
  })
})

describe('states', () => {
  test.each<[string, () => void, string, boolean]>([
    ['código del comercio', () => {}, 'Es un código del comercio, no del producto.', false],
    ['sin señal', () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false), 'Sin señal. Podés cargarlo desde la etiqueta.', true],
    ['no está', () => answer.mockImplementation(async () => json({ result: { id: 'product_not_found' } }, 404)), MISSING, true],
    ['sin calorías', () => answer.mockImplementation(async () => json({ product: product({ nutriments: {} }) })),
      `«${NAME}» está, pero sin calorías.`, true],
    ['sin calorías ni nombre', () => answer.mockImplementation(async () => json({ product: { nutriments: {} } })),
      `«Producto ${CODE}» está, pero sin calorías.`, true],
    ['caída', () => answer.mockImplementation(async () => json({}, 503)),
      'Open Food Facts no está respondiendo. Esperá un minuto y probá de nuevo.', true],
  ])('%s', async (kind, prepare, text, withCode) => {
    prepare()
    const app = await openScan()
    await search(app, kind === 'código del comercio' ? '2000000000015' : CODE)
    await waitFor(() => expect(status()).toContain(text))
    expect(camera()).not.toBeInTheDocument()
    const load = link('Cargarlo desde la etiqueta')
    const again = button('Escanear de nuevo')
    expect(load.compareDocumentPosition(again) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(load).toHaveClass('bg-accent')
    expect(again).not.toHaveClass('bg-accent')
    if (kind === 'código del comercio') expect(asked).not.toHaveBeenCalled()

    await app.user.click(load)
    expect(app.location()).toBe(`/comida/alimento?dia=${TODAY}&comida=cena`)
    await screen.findByRole('textbox', { name: 'Nombre' })
    expect(screen.queryByText(`Código ${CODE}`) !== null).toBe(withCode)
    expect(screen.queryByText(/Código 2/)).not.toBeInTheDocument()
    await app.back()
    expect(app.location()).toBe(ADD)
  })

  test('an invalid number does not stop the camera', async () => {
    const app = await openScan()
    await search(app, '7790000000011')
    expect(status()).toContain(INVALID)
    expect(camera()).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Cargarlo desde la etiqueta' })).not.toBeInTheDocument()
    await app.user.type(numberBox(), '1')
    expect(status()).not.toContain(INVALID)
    expect(asked).not.toHaveBeenCalled()
  })

  test.each<[CameraFailure, string]>([['denied', DENIED], ['unavailable', NO_CAMERA]])('camera %s', async (failure, text) => {
    const app = await openScan()
    await act(async () => scanner.onFailure(failure))
    expect(status()).toContain(text)
    expect(camera()).not.toBeInTheDocument()
    expect(button('Sacar una foto')).toBeEnabled()
    await app.user.click(button('Escanear de nuevo'))
    expect(camera()).toBeInTheDocument()
    expect(status()).not.toContain(text)
  })

  test('at 20 s the help appears and the camera stays on', async () => {
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
    await openScan()
    await act(() => vi.advanceTimersByTimeAsync(19_000))
    expect(status()).not.toContain(HELP)
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(status()).toContain(HELP)
    expect(camera()).toBeInTheDocument()
  })

  test('if the reader fails to load only "Sacar una foto" is disabled, and "Escanear de nuevo" loads it again', async () => {
    vi.mocked(loadReader).mockRejectedValueOnce(new Error('sin red'))
    const app = renderApp(SCAN)
    expect(await screen.findByRole('button', { name: 'Escanear de nuevo' })).toBeInTheDocument()
    expect(status()).toContain(NO_READER)
    expect(button('Sacar una foto')).toBeDisabled()
    expect(button('Buscar')).toBeEnabled()
    expect(numberBox()).toBeEnabled()
    expect(camera()).not.toBeInTheDocument()

    await app.user.click(button('Escanear de nuevo'))
    expect(await screen.findByTestId('camera')).toBeInTheDocument()
    expect(loadReader).toHaveBeenCalledTimes(2)
    expect(button('Sacar una foto')).toBeEnabled()
  })

  test('"Escanear de nuevo" clears the camera failure and the message', async () => {
    const app = await openScan()
    await act(async () => scanner.onFailure('denied'))
    await app.user.click(button('Escanear de nuevo'))
    expect(camera()).toBeInTheDocument()
    expect(status()).not.toContain(DENIED)
    expect(loadReader).toHaveBeenCalledTimes(1)
  })
})

describe('the photo', () => {
  test('takes the photo with the phone camera and reads the barcode; the field stays empty', async () => {
    vi.mocked(readCode).mockResolvedValue(CODE)
    const app = await openScan()
    const input = fileInput()
    expect(input).toHaveAttribute('accept', 'image/*')
    expect(input).toHaveAttribute('capture', 'environment')
    const click = vi.spyOn(input, 'click')
    await app.user.click(button('Sacar una foto'))
    expect(click).toHaveBeenCalled()
    expect(camera()).not.toBeInTheDocument()
    expect(button('Escanear de nuevo')).toBeInTheDocument()

    const emptied = vi.fn()
    Object.defineProperty(input, 'value', { configurable: true, get: () => 'foto.jpg', set: emptied })
    await act(async () => void photo())
    expect(emptied).toHaveBeenCalledWith('')
    await amountBox()
    expect(asked).toHaveBeenCalledTimes(1)
  })

  test.each<[string, () => void]>([
    ['sin código', () => vi.mocked(readCode).mockResolvedValue(undefined)],
    ['que no se puede leer', () => vi.mocked(readCode).mockRejectedValue(new Error('rota'))],
  ])('photo %s', async (_, prepare) => {
    prepare()
    const app = await openScan()
    await app.user.click(button('Sacar una foto'))
    await act(async () => void photo())
    expect(status()).toContain(NO_CODE)
    expect(button('Escanear de nuevo')).toBeInTheDocument()
  })

  test('if the reader fails to load once the photo is taken, the message is about the reader and not the photo', async () => {
    const loading = deferred<void>()
    vi.mocked(loadReader).mockReturnValue(loading.promise)
    // like the real one: before reading, it loads the reader
    vi.mocked(readCode).mockImplementation(async () => {
      await loadReader()
      return undefined
    })
    const app = renderApp(SCAN)
    await app.user.click(await screen.findByRole('button', { name: 'Sacar una foto' }))
    await act(async () => void photo())
    await act(async () => loading.reject(new Error('sin red')))
    expect(status()).toContain(NO_READER)
    expect(status()).not.toContain(NO_CODE)
    expect(button('Escanear de nuevo')).toBeInTheDocument()
    expect(button('Sacar una foto')).toBeDisabled()
  })

  test('cancelling goes back to scanning', async () => {
    const app = await openScan()
    await app.user.click(button('Sacar una foto'))
    await act(async () => void fileInput().dispatchEvent(new Event('cancel')))
    expect(camera()).toBeInTheDocument()
  })

  test('an old photo that answers late does not change the screen', async () => {
    const reading = deferred<string>()
    vi.mocked(readCode).mockReturnValue(reading.promise)
    const app = await openScan()
    await app.user.click(button('Sacar una foto'))
    await act(async () => void photo())
    await app.user.click(button('Sacar una foto'))
    await act(async () => reading.resolve(CODE))
    expect(app.location()).toBe(SCAN)
    expect(numberBox()).toHaveValue('')
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('stale responses', () => {
  test('leaving while the lookup is in flight does not navigate when it answers', async () => {
    const response = deferred<Response>()
    answer.mockReturnValue(response.promise)
    const app = await openScan()
    await search(app)
    await app.back()
    await act(async () => response.resolve(json({ product: product() })))
    expect(app.location()).toBe(ADD)
  })

  test('typing another number while the lookup is in flight discards it', async () => {
    const response = deferred<Response>()
    answer.mockReturnValue(response.promise)
    const app = await openScan()
    await search(app)
    await app.user.type(numberBox(), '{Backspace}')
    await act(async () => response.resolve(json({ product: product() })))
    expect(app.location()).toBe(SCAN)
    expect(button('Escanear de nuevo')).toBeInTheDocument()
  })

  test('typing clears the previous "Cargarlo desde la etiqueta" and leaves "Escanear de nuevo"', async () => {
    answer.mockImplementation(async () => json({ result: { id: 'product_not_found' } }, 404))
    const app = await openScan()
    await search(app)
    await says(MISSING)
    await app.user.type(numberBox(), '{Backspace}')
    expect(screen.queryByText(MISSING)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Cargarlo desde la etiqueta' })).not.toBeInTheDocument()
    expect(button('Escanear de nuevo')).toBeInTheDocument()
  })
})

describe('loading it from the label', () => {
  async function fill(app: Awaited<ReturnType<typeof openScan>>) {
    await app.user.type(screen.getByRole('textbox', { name: 'Tamaño de la porción' }), '40')
    await app.user.type(screen.getByRole('textbox', { name: /Calorías/ }), '200')
    await app.user.click(button('Guardar'))
    await amountBox()
  }

  test('not found: empty name, it is saved under the barcode and scanning it again goes straight to it', async () => {
    answer.mockImplementation(async () => json({ result: { id: 'product_not_found' } }, 404))
    const app = await openScan()
    await search(app)
    await app.user.click(await screen.findByRole('link', { name: 'Cargarlo desde la etiqueta' }))
    expect(await says(`Código ${CODE}`)).toBeInTheDocument()
    const name = screen.getByRole('textbox', { name: 'Nombre' })
    expect(name).toHaveValue('')
    await app.user.type(name, 'Las mías')
    await fill(app)
    expect(app.location()).toBe(AMOUNT(`ean:${CODE}`))
    expect(await repos.food.customFood(`ean:${CODE}`)).toMatchObject({ name: 'Las mías', kcal: 200, portionGrams: 40 })

    // edit it from the amount screen and come back
    await app.user.click(link('Editar este alimento'))
    expect(app.location()).toBe(`/comida/alimento/ean%3A${CODE}?dia=${TODAY}&comida=cena`)
    expect(await screen.findByRole('textbox', { name: 'Nombre' })).toHaveValue('Las mías')
    await app.back()
    await amountBox()
    await app.back()
    expect(app.location()).toBe(ADD)

    asked.mockClear()
    await app.user.click(link('Escanear código de barras'))
    await screen.findByTestId('camera')
    await search(app)
    await amountBox()
    expect(app.location()).toBe(AMOUNT(`ean:${CODE}`))
    expect(asked).not.toHaveBeenCalled()
  })

  test('without calories the name is prefilled', async () => {
    answer.mockImplementation(async () => json({ product: product({ nutriments: {} }) }))
    const app = await openScan()
    await search(app)
    await app.user.click(await screen.findByRole('link', { name: 'Cargarlo desde la etiqueta' }))
    expect(await screen.findByRole('textbox', { name: 'Nombre' })).toHaveValue(NAME)
  })

  test('"No coincide" replaces the amount screen, prefills the name, and once saved the off: one stops showing up', async () => {
    await ate()
    const app = await openScan()
    await search(app)
    await amountBox()
    await app.user.click(link('No coincide: cargarlo yo'))
    expect(await says(`Código ${CODE}`)).toBeInTheDocument()
    const name = screen.getByRole('textbox', { name: 'Nombre' })
    expect(name).toHaveValue(NAME)
    await app.user.clear(name)
    await app.user.type(name, 'Las mías')
    await fill(app)
    await app.back()
    expect(app.location()).toBe(ADD)
    await screen.findByText('Escribí qué comiste.')
    expect(screen.queryByRole('link', { name: new RegExp(NAME) })).not.toBeInTheDocument()
  })

  test('a name that is just the placeholder is not prefilled', async () => {
    await ate({ name: `Producto ${CODE}` })
    const app = renderApp(AMOUNT(OFF))
    await amountBox()
    await app.user.click(link('No coincide: cargarlo yo'))
    expect(await screen.findByRole('textbox', { name: 'Nombre' })).toHaveValue('')
  })
})

describe('what was already eaten', () => {
  test('shows up in recents and in search with "Última vez", and with the source line', async () => {
    await ate()
    const app = renderApp(ADD)
    const row = await screen.findByRole('link', { name: /Galletitas/ })
    expect(row).toHaveTextContent(`${NAME}Última vez: 2 porciones450 kcal`)
    expect(screen.getByText(/Algunos datos son de/)).toBeInTheDocument()
    expect(link('Open Food Facts')).toHaveAttribute('href', 'https://world.openfoodfacts.org')

    await app.user.type(screen.getByRole('searchbox'), 'galle')
    const found = await screen.findByRole('link', { name: /Galletitas de ejemplo/ })
    expect(found).not.toHaveTextContent('Cargado por vos')
    await app.user.click(found)
    expect(await amountBox()).toHaveValue('2')
    expect(screen.getByText('Compará con la etiqueta.')).toBeInTheDocument()

    await app.back()
    await app.user.clear(screen.getByRole('searchbox'))
    await app.user.type(screen.getByRole('searchbox'), 'arroz')
    expect(screen.queryByText(/Algunos datos son de/)).not.toBeInTheDocument()
  })

  test('it is not in the diet search screen', async () => {
    await ate()
    const app = renderApp('/comida/dieta/agregar?dieta=new&comida=cena&opcion=new')
    await app.user.type(await screen.findByRole('searchbox'), 'galletitas de ejemplo')
    await says('No encontramos ese alimento.')
    expect(screen.queryByText(/Algunos datos son de/)).not.toBeInTheDocument()
  })

  test('a logged entry shows the source line, without the rest', async () => {
    const entry = await ate()
    renderApp(`/comida/anotado/${entry.id}`)
    await amountBox()
    expect(link('Open Food Facts')).toBeInTheDocument()
    expect(screen.queryByText('Compará con la etiqueta.')).not.toBeInTheDocument()
    expect(screen.queryByText(/kcal cada 100/)).not.toBeInTheDocument()
    expect(screen.queryByText('No coincide: cargarlo yo')).not.toBeInTheDocument()
  })

  test('from the diet, the line and the guide use the values of the line', async () => {
    await ate()
    const item = { id: 'r', name: NAME, foodId: OFF, grams: 30, units: 1, unitName: 'porción/porciones', kcalPer100: 400, measure: 'g' as const }
    const dietId = await repos.diet.addItems('new', 'dinner', 'new', [item])
    for (const path of [
      `/comida/dieta/renglon?dieta=${dietId}&item=r`,
      `${AMOUNT(OFF)}&dieta=${dietId}&item=r`,
    ]) {
      const app = renderApp(path)
      await amountBox()
      expect(screen.getByText('400 kcal cada 100 g')).toBeInTheDocument()
      expect(screen.getByText('Compará con la etiqueta.')).toBeInTheDocument()
      expect(within(screen.getByRole('group', { name: 'Calorías y proteínas' })).getByText('120')).toBeInTheDocument()
      expect(link('Open Food Facts')).toBeInTheDocument()
      expect(screen.queryByText('No coincide: cargarlo yo')).not.toBeInTheDocument()
      app.unmount()
    }
  })
})
