import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import type { FoodEntry } from '../domain/types'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* Search, choose the amount and log; change or delete what was logged. With the whole app: where "back" ends up
   matters. */

const TODAY = '2026-03-10' // Tuesday
const YESTERDAY = '2026-03-09'
const FAILED = 'No se pudo guardar. Probá de nuevo.'
const AMOUNT = (food: string, day = TODAY) => `/comida/cantidad?dia=${day}&comida=cena&alimento=${food}`
const ADD = (day = TODAY) => `/comida/agregar?dia=${day}&comida=cena`

function add(data: Partial<FoodEntry> = {}) {
  return repos.food.addEntry({
    day: TODAY, meal: 'lunch', foodId: 'f', name: 'Guiso', grams: 100, kcalPer100: 100, measure: 'g', ...data,
  })
}
const bread = (data: Partial<FoodEntry> = {}) =>
  add({ day: YESTERDAY, meal: 'dinner', foodId: 'pan-frances', name: 'Pan francés', grams: 120, kcalPer100: 272, units: 2, unitName: 'unidad/unidades', ...data })
const entries = () => db.foodEntries.toArray()

/** Opens "Rutina" and then the day: "back" has somewhere to go, and it shows whether anything is left in between. */
async function openDay(path = '/comida') {
  const app = renderApp('/rutina')
  await app.go(path)
  return app
}

const searchBox = () => screen.getByRole('searchbox', { name: 'Buscar alimento' })
const amountBox = () => screen.findByRole('textbox', { name: 'Cantidad' })
const button = (name: string) => screen.getByRole('button', { name })
const result = (name: RegExp) => screen.findByRole('link', { name })

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  await db.meta.put({ key: 'lastSyncAt', value: new Date(2026, 2, 10, 8).toISOString() })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document.documentElement, 'clientHeight')
})

describe('buscar', () => {
  test('el campo tiene el foco; sin nada comido pide escribir', async () => {
    renderApp(ADD())
    expect(screen.queryByText('Escribí qué comiste.')).not.toBeInTheDocument() // while reading it is not known
    expect(await screen.findByText('Escribí qué comiste.')).toBeInTheDocument()
    expect(searchBox()).toHaveFocus()
    expect(screen.getByRole('heading', { level: 1, name: 'Hoy · Cena' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' })).toHaveAttribute('href', `/comida/alimento?dia=${TODAY}&comida=cena`)
  })

  test('muestra lo comido sin escribir; al escribir, kcal cada 100 g y la unidad', async () => {
    await bread()
    const { user } = renderApp(ADD())
    expect(await result(/Pan francés/)).toHaveTextContent('Pan francésÚltima vez: 2 unidades272 kcal')
    expect(screen.getByText('Calorías cada 100 g')).toBeInTheDocument()

    await user.type(searchBox(), 'empanada carne')
    expect(await result(/al horno/)).toHaveTextContent('Empanada de carne, al horno1 unidad = 80 g253 kcal')
    expect(screen.queryByRole('link', { name: /Pan francés/ })).not.toBeInTheDocument()
  })

  test('un propio dice que lo cargaste vos, y uno de 80 letras sin espacios se lee entero', async () => {
    const name = 'x'.repeat(80)
    const food = await repos.food.saveCustomFood({ name, basis: 'hundred', kcal: 290, measure: 'g' })
    const { user } = renderApp(ADD())
    await user.type(searchBox(), 'xxx')
    const row = await result(/xxx/)
    expect(row).toHaveTextContent(`${name}Cargado por vos290 kcal`)
    await user.click(row)
    expect(await screen.findByRole('heading', { level: 1, name })).toHaveClass('break-words')
    expect(screen.getByRole('link', { name: 'Editar este alimento' })).toHaveAttribute('href', `/comida/alimento/${food.id}?dia=${TODAY}&comida=cena`)
    expect(screen.queryByText(/valor promedio/)).not.toBeInTheDocument()
  })

  test('sin resultados lo dice, y sigue el botón para cargarlo', async () => {
    const { user } = renderApp(ADD())
    await screen.findByText('Escribí qué comiste.')
    await user.type(searchBox(), 'qwerty')
    expect(screen.getByText('No encontramos ese alimento.')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' })).toBeInTheDocument()
  })

  test('se desplaza la lista y no el buscador; al volver de la cantidad sigue a la misma altura, y al escribir vuelve arriba', async () => {
    const { user, back } = await openDay(ADD())
    await user.type(searchBox(), 'arroz')
    const row = await result(/^Arroz blanco/)
    const scroller = () => screen.getByRole('list')
    expect(scroller()).toHaveAttribute('data-scroll')
    expect(scroller()).toContainElement(row)
    expect(scroller()).not.toContainElement(searchBox())
    expect(scroller()).not.toContainElement(screen.getByRole('link', { name: 'No está: cargarlo desde la etiqueta' }))

    scroller().scrollTop = 120
    await user.click(row)
    await amountBox()
    await back()
    await result(/^Arroz blanco/)
    expect(searchBox()).toHaveValue('arroz')
    expect(scroller().scrollTop).toBe(120)

    await user.type(searchBox(), ' b')
    expect(scroller().scrollTop).toBe(0)
  })

  test('con el teclado abierto y resultados, "No está" deja el lugar a la lista; sin resultados o sin teclado, está', async () => {
    const listeners: Record<string, () => void> = {}
    const viewport = {
      offsetTop: 0, height: 714, scale: 1,
      addEventListener: (type: string, listener: () => void) => { listeners[type] = listener },
      removeEventListener: () => undefined,
    }
    vi.stubGlobal('visualViewport', viewport)
    // an own, deletable property of the element: `spyOn` cannot return an inherited getter
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 714 })
    const resize = (height: number, scale = 1) => act(() => { Object.assign(viewport, { height, scale }); listeners.resize() })
    const other = () => screen.queryByRole('link', { name: 'No está: cargarlo desde la etiqueta' })

    const { user } = await openDay(ADD())
    await user.type(searchBox(), 'arroz')
    await result(/^Arroz blanco/)
    expect(other()).toBeInTheDocument()

    resize(381)
    expect(other()).not.toBeInTheDocument()
    await user.type(searchBox(), ' zzz')
    expect(screen.getByText('No encontramos ese alimento.')).toBeInTheDocument()
    expect(other()).toBeInTheDocument()

    await user.clear(searchBox())
    await user.type(searchBox(), 'arroz')
    await result(/^Arroz blanco/)
    expect(other()).not.toBeInTheDocument()
    resize(714)
    expect(other()).toBeInTheDocument()
    resize(357, 2) // pinch-zooming the page is not the keyboard
    expect(other()).toBeInTheDocument()
  })
})

describe('anotar', () => {
  test('algo ya comido lleva tres toques y ninguna palabra', async () => {
    await bread()
    const { user, location, back } = await openDay()
    let taps = 0
    const tap = async (element: Element) => {
      taps++
      await user.click(element)
    }

    await tap(screen.getByRole('link', { name: 'Agregar a cena' }))
    await tap(await result(/Pan francés/))
    expect(await amountBox()).toHaveValue('2')
    await tap(button('Anotar'))

    await waitFor(() => expect(location()).toBe('/comida'))
    expect(taps).toBe(3)
    expect(await screen.findByRole('link', { name: /Pan francés/ })).toHaveTextContent('Pan francés · 2 unidades')
    expect((await entries()).find((e) => e.day === TODAY)).toMatchObject({ meal: 'dinner', foodId: 'pan-frances', units: 2, grams: 120 })
    await back()
    expect(location()).toBe('/rutina')
  })

  test('por unidades y por gramos, con las kcal y proteínas en vivo', async () => {
    const { user } = renderApp(AMOUNT('empanada-carne'))
    const box = await amountBox()
    expect(box).toHaveValue('1')
    expect(box).toHaveAttribute('inputMode', 'decimal')
    expect(screen.getByText('unidad · 80 g')).toBeInTheDocument()
    expect(button('Unidades')).toHaveAttribute('aria-pressed', 'true')

    await user.click(button('Más'))
    expect(box).toHaveValue('1,5')
    expect(screen.getByText('unidades · 120 g')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Calorías y proteínas' })).toHaveTextContent('304kcal14 gproteínas')
    await user.click(button('Menos'))
    expect(box).toHaveValue('1')

    await user.click(button('Gramos'))
    expect(box).toHaveValue('80')
    await user.click(button('Más'))
    expect(box).toHaveValue('90')
    await user.clear(box)
    await user.type(box, '150')
    expect(screen.getByRole('group', { name: 'Calorías y proteínas' })).toHaveTextContent('380kcal17 gproteínas')
    await user.click(button('Anotar'))
    await waitFor(async () => expect(await entries()).toHaveLength(1))
    const [saved] = await entries()
    expect(saved).toMatchObject({ day: TODAY, meal: 'dinner', name: 'Empanada de carne, al horno', grams: 150, kcalPer100: 253, proteinPer100: 11.6 })
    expect(saved.units).toBeUndefined()
  })

  test.each([
    ['', 'Escribí una cantidad.'],
    ['0', 'La cantidad tiene que ser mayor que 0.'],
    ['5.001', 'El máximo es 5.000 g.'],
  ])('con "%s" no se puede anotar y dice por qué', async (text, reason) => {
    const { user } = renderApp(AMOUNT('empanada-carne'))
    const box = await amountBox()
    await user.click(button('Gramos'))
    await user.clear(box)
    if (text) await user.type(box, text)
    expect(screen.getByRole('alert')).toHaveTextContent(reason)
    expect(button('Anotar')).toBeDisabled()
  })

  test('tocar dos veces Anotar anota una sola', async () => {
    const { location } = renderApp(AMOUNT('banana'))
    await amountBox()
    fireEvent.click(button('Anotar'))
    fireEvent.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe('/comida'))
    expect(await entries()).toHaveLength(1)
  })

  test('si no se puede guardar avisa, no pierde lo escrito y deja probar de nuevo', async () => {
    vi.spyOn(Object.getPrototypeOf(db.foodEntries), 'add').mockRejectedValueOnce(new Error('sin lugar'))
    const { user, location } = renderApp(AMOUNT('banana'))
    const box = await amountBox()
    await user.clear(box)
    await user.type(box, '3')
    await user.click(button('Anotar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
    expect(box).toHaveValue('3')
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe('/comida'))
    expect(await entries()).toHaveLength(1)
  })

  test('en un día pasado se anota ahí y se muestra ese día', async () => {
    const { user, location, back } = await openDay(`/comida?dia=${YESTERDAY}`)
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await user.type(searchBox(), 'banana')
    await user.click(await result(/Banana/))
    expect(await screen.findByText('Ayer · Cena')).toBeInTheDocument()
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe(`/comida?dia=${YESTERDAY}`))
    expect(await screen.findByRole('link', { name: /Banana/ })).toBeInTheDocument()
    expect((await entries())[0].day).toBe(YESTERDAY)
    await back()
    expect(location()).toBe('/rutina')
  })

  test('una cena empezada antes de la medianoche pasa a decir "Ayer", se guarda ahí y se muestra ese día', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 59, 500))
    const { user, location } = await openDay()
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await user.type(searchBox(), 'banana')
    await user.click(await result(/Banana/))
    const box = await amountBox()
    await user.clear(box)
    await user.type(box, '3')
    vi.setSystemTime(new Date(2026, 2, 11, 0, 10))
    expect(await screen.findByText('Ayer · Cena', undefined, { timeout: 2000 })).toBeInTheDocument()
    expect(await amountBox()).toHaveValue('3')
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe(`/comida?dia=${TODAY}`))
    expect(screen.getByText('Ayer')).toBeInTheDocument()
    expect(await entries()).toEqual([expect.objectContaining({ day: TODAY, units: 3 })])
  })

  test('a la medianoche la lista de la búsqueda no parpadea', async () => {
    await bread()
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 59, 500))
    renderApp(ADD())
    const row = await result(/Pan francés/)
    vi.setSystemTime(new Date(2026, 2, 11, 0, 10))
    expect(await screen.findByRole('heading', { name: 'Ayer · Cena' }, { timeout: 2000 })).toBeInTheDocument()
    expect(row).toBeInTheDocument()
  })

  test('la palabra acompaña al número que se ve', async () => {
    const { user } = renderApp(AMOUNT('empanada-carne'))
    const box = await amountBox()
    await user.click(button('Gramos'))
    await user.clear(box)
    await user.type(box, '80,3')
    await user.click(button('Unidades'))
    expect(box).toHaveValue('1')
    expect(screen.getByText('unidad · 80,3 g')).toBeInTheDocument()
  })

  test('el error de la cantidad queda unido al campo', async () => {
    const { user } = renderApp(AMOUNT('banana'))
    const box = await amountBox()
    expect(box).not.toHaveAttribute('aria-describedby')
    await user.clear(box)
    expect(box).toHaveAccessibleDescription('Escribí una cantidad.')
  })

  test('"Buscar otro" vuelve a la búsqueda de abajo, y después de anotar "atrás" no pasa por ella', async () => {
    const food = await repos.food.saveCustomFood({ name: 'Zumbito', basis: 'hundred', kcal: 290, measure: 'g' })
    const { user, location, back } = await openDay()
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await user.type(searchBox(), 'zumb')
    await user.click(await result(/Zumbito/))
    await amountBox()
    await repos.food.removeCustomFood(food.id)
    await user.click(await screen.findByRole('link', { name: 'Buscar otro' }))
    expect(location()).toBe(ADD())
    expect(searchBox()).toHaveValue('zumb')
    await user.clear(searchBox())
    await user.type(searchBox(), 'banana')
    await user.click(await result(/Banana/))
    await amountBox()
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe('/comida'))
    await back()
    expect(location()).toBe('/rutina')
  })

  test.each([
    ['empanada-carne', 'Es un valor promedio: cambia según la receta y el tamaño. Si sabés el peso, usá gramos. Calculado con una receta casera.'],
    ['medialuna-manteca', 'Es un valor promedio: cambia según la receta y el tamaño. Si sabés el peso, usá gramos. No hay datos de este alimento: usamos los de uno parecido.'],
    ['banana', 'Es un valor promedio: cambia según la receta y el tamaño. Si sabés el peso, usá gramos.'],
    ['leche-entera', 'Es un valor promedio: cambia según la receta y el tamaño. Si sabés cuánto es, usá mililitros.'],
  ])('%s dice de dónde salen sus valores', async (food, text) => {
    renderApp(AMOUNT(food))
    await amountBox()
    expect(screen.getByText(/valor promedio/).textContent).toBe(text)
  })

  test.each(['agua', 'leche-entera'])('%s se mide en mililitros', async (food) => {
    const { user } = renderApp(AMOUNT(food))
    await amountBox()
    await user.click(button('Mililitros'))
    expect(screen.getByText('mililitros')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gramos' })).not.toBeInTheDocument()
  })

  test('un propio que ya no está', async () => {
    renderApp(AMOUNT('borrado'))
    expect(await screen.findByText('Ese alimento ya no está.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Buscar otro' })).toHaveAttribute('href', ADD())
  })

  test.each(['/comida/cantidad', `/comida/cantidad?dia=${TODAY}&comida=cena`, '/comida/cantidad?dia=2026-03-11&comida=cena&alimento=banana'])(
    '%s va al día',
    (path) => {
      const { location } = renderApp(path)
      expect(location()).toBe('/comida')
    },
  )
})

describe('atrás', () => {
  test('desde la cantidad vuelve a la búsqueda con lo escrito, con el gesto y con la flecha', async () => {
    const { user, location, back } = await openDay()
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await user.type(searchBox(), 'bana')
    await user.click(await result(/Banana/))
    await back()
    expect(location()).toBe(ADD())
    expect(searchBox()).toHaveValue('bana')

    await user.click(await result(/Banana/))
    await user.click(screen.getByRole('link', { name: 'Volver a la búsqueda' }))
    expect(location()).toBe(ADD())
    expect(searchBox()).toHaveValue('bana')
    await user.click(screen.getByRole('link', { name: 'Volver a Comida' }))
    expect(location()).toBe('/comida')
    await back()
    expect(location()).toBe('/rutina')
  })

  test('una búsqueda nueva empieza vacía', async () => {
    const { user } = await openDay()
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await user.type(searchBox(), 'bana')
    await user.click(screen.getByRole('link', { name: 'Volver a Comida' }))
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    expect(searchBox()).toHaveValue('')
  })

  test('abriendo la cantidad a mano, anotar termina en el día sin salir de la app', async () => {
    const { user, location, back } = renderApp(AMOUNT('banana'))
    await amountBox()
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe('/comida'))
    await back()
    expect(location()).toBe('/comida')
  })

  test('abriendo la búsqueda a mano, anotar la reemplaza por el día', async () => {
    const { user, location, back } = renderApp(ADD(YESTERDAY))
    await user.type(searchBox(), 'banana')
    await user.click(await result(/Banana/))
    await amountBox()
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe(`/comida?dia=${YESTERDAY}`))
    await back()
    expect(location()).toBe(`/comida?dia=${YESTERDAY}`)
  })
})

describe('lo anotado', () => {
  async function openEntry(name: RegExp, path = `/comida?dia=${YESTERDAY}`) {
    const app = await openDay(path)
    await app.user.click(await screen.findByRole('link', { name }))
    await amountBox()
    return app
  }

  test('cambiar la cantidad de un día pasado y ver ese día', async () => {
    const saved = await bread()
    const { user, location, back } = await openEntry(/Pan francés/)
    expect(location()).toBe(`/comida/anotado/${saved.id}`)
    expect(screen.getByRole('heading', { level: 1, name: 'Pan francés' })).toBeInTheDocument()
    expect(screen.getByText('Ayer · Cena')).toBeInTheDocument()
    await user.click(button('Más'))
    await user.click(button('Guardar'))

    await waitFor(() => expect(location()).toBe(`/comida?dia=${YESTERDAY}`))
    expect(await screen.findByRole('link', { name: /Pan francés/ })).toHaveTextContent('Pan francés · 2,5 unidades')
    expect(await entries()).toEqual([expect.objectContaining({ id: saved.id, day: YESTERDAY, meal: 'dinner', units: 2.5, grams: 150 })])
    await back()
    expect(location()).toBe('/rutina')
  })

  test('borrar pide un segundo toque y vuelve a ese día', async () => {
    await bread()
    const { user, location, back } = await openEntry(/Pan francés/)
    await user.click(button('Borrar'))
    expect(await entries()).toHaveLength(1)
    await user.click(button('Tocá otra vez para borrar'))
    await waitFor(() => expect(location()).toBe(`/comida?dia=${YESTERDAY}`))
    expect(await entries()).toHaveLength(0)
    expect(screen.queryByText('Ese alimento ya no está.')).not.toBeInTheDocument()
    await back()
    expect(location()).toBe('/rutina')
  })

  test('si no se puede guardar ni borrar, avisa y no pierde lo escrito', async () => {
    await bread()
    const { user } = await openEntry(/Pan francés/)
    const table = Object.getPrototypeOf(db.foodEntries)
    vi.spyOn(table, 'put').mockRejectedValueOnce(new Error('sin lugar'))
    vi.spyOn(table, 'delete').mockRejectedValueOnce(new Error('sin lugar'))
    await user.click(button('Más'))
    await user.click(button('Guardar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
    expect(await amountBox()).toHaveValue('2,5')
    await user.click(button('Borrar'))
    await user.click(button('Tocá otra vez para borrar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
    expect(await entries()).toHaveLength(1)
  })

  test('conserva sus valores aunque la tabla tenga otros, y el peso de su unidad', async () => {
    await bread({ kcalPer100: 100, grams: 200 }) // in the table: 272 kcal and 60 g per bread
    const { user } = await openEntry(/Pan francés/)
    expect(screen.getByRole('group', { name: 'Calorías y proteínas' })).toHaveTextContent('200kcal')
    expect(screen.getByText('unidades · 200 g')).toBeInTheDocument()
    await user.click(button('Gramos'))
    expect(await amountBox()).toHaveValue('200')
    await user.click(button('Unidades'))
    expect(await amountBox()).toHaveValue('2')
  })

  test('lo anotado por gramos solo tiene gramos, y un propio borrado se puede editar igual', async () => {
    await add({ day: YESTERDAY, foodId: 'borrado', name: 'Barrita' })
    const { user, location } = await openEntry(/Barrita/)
    expect(screen.queryByRole('button', { name: 'Unidades' })).not.toBeInTheDocument()
    expect(screen.queryByText(/valor promedio/)).not.toBeInTheDocument()
    await user.click(button('Más'))
    await user.click(button('Guardar'))
    await waitFor(() => expect(location()).toBe(`/comida?dia=${YESTERDAY}`))
    expect((await entries())[0].grams).toBe(110)
  })

  test('uno que ya no está lleva al día', async () => {
    renderApp('/comida/anotado/borrado')
    expect(await screen.findByText('Ese alimento ya no está.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al día' })).toHaveAttribute('href', '/comida')
  })

  test('si ya no está, "Volver al día" vuelve al día de donde se vino', async () => {
    const saved = await bread()
    const { user, location, back } = await openEntry(/Pan francés/)
    await repos.food.removeEntry(saved.id)
    await user.click(await screen.findByRole('link', { name: 'Volver al día' }))
    expect(location()).toBe(`/comida?dia=${YESTERDAY}`)
    await back()
    expect(location()).toBe('/rutina')
  })

  test.each([AMOUNT('banana'), '/comida/anotado/x'])('en %s no está el menú', (path) => {
    renderApp(path)
    expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
  })
})
