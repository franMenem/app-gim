import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import type { CustomFood } from '../domain/types'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* Creating, editing and deleting a custom food. With the whole app: where "back" ends up matters. */

const TODAY = '2026-03-10' // Tuesday
const YESTERDAY = '2026-03-09'
const FAILED = 'No se pudo guardar. Probá de nuevo.'
const GONE = 'Ese alimento ya no está.'
const KJ = 'Es más que el aceite puro. Fijate de copiar las kcal y no los kJ.'
const ADD = (day = TODAY) => `/comida/agregar?dia=${day}&comida=cena`
const AMOUNT = (id: string, day = TODAY) => `/comida/cantidad?dia=${day}&comida=cena&alimento=${id}`
const NEW = `/comida/alimento?dia=${TODAY}&comida=cena`
const EDIT = (id: string, day = TODAY) => `/comida/alimento/${id}?dia=${day}&comida=cena`

type Data = Parameters<typeof repos.food.saveCustomFood>[0]
const save = (data: Partial<Data> = {}) =>
  repos.food.saveCustomFood({ name: 'Turroncito', basis: 'portion', kcal: 132, portionGrams: 30, measure: 'g', ...data })
const stored = () => db.customFoods.toArray()
/** What the label says, without dates or id. */
const label = ({ id: _id, createdAt: _c, updatedAt: _u, ...data }: CustomFood) => data

const field = (name: string) => screen.getByRole('textbox', { name })
const button = (name: string) => screen.getByRole('button', { name })
const link = (name: string | RegExp) => screen.findByRole('link', { name })
const heading = (name: string) => screen.findByRole('heading', { level: 1, name })
/** Lets the database notify the screen. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 50)))
const amountBox = () => screen.findByRole('textbox', { name: 'Cantidad' })
const sums = () => screen.getByRole('group', { name: 'Calorías y proteínas' })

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
})

/** Opens "Rutina" and then the day, to see what is left behind. */
async function openDay(path = '/comida') {
  const app = renderApp('/rutina')
  await app.go(path)
  return app
}

/** From the day, through the buttons, up to editing the food. */
async function toEdit(app: Awaited<ReturnType<typeof openDay>>, name: string) {
  await app.user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  await app.user.type(screen.getByRole('searchbox'), name)
  await app.user.click(await link(new RegExp(name)))
  await app.user.click(await link('Editar este alimento'))
  await heading('Editar alimento')
  await screen.findByRole('textbox', { name: 'Nombre' })
}

async function replace(app: { user: ReturnType<typeof renderApp>['user'] }, name: string, text: string) {
  await app.user.clear(field(name))
  if (text) await app.user.type(field(name), text)
}

describe('new', () => {
  test('from a search with no results, per 100 g: brings the name and leads to its amount', async () => {
    const app = await openDay()
    const { user, location, back } = app
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await screen.findByText('Escribí qué comiste.')
    await user.type(screen.getByRole('searchbox'), 'qwerty ')
    await user.click(await link('No está: cargarlo desde la etiqueta'))

    await heading('Alimento nuevo')
    expect(field('Nombre')).toHaveValue('qwerty')
    expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
    expect(button('Por porción')).toHaveAttribute('aria-pressed', 'true')
    expect(button('Sólido (g)')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Borrar' })).not.toBeInTheDocument()

    await user.click(button('Cada 100 g'))
    expect(field('Tamaño de la porción (opcional)')).toHaveAttribute('inputMode', 'decimal')
    expect(field('Calorías cada 100 g')).toHaveAttribute('inputMode', 'decimal')
    expect(field('Calorías cada 100 g')).toHaveAccessibleDescription('Usá kcal, no kJ.')
    await user.type(field('Calorías cada 100 g'), '1,5')
    await replace(app, 'Calorías cada 100 g', '450')
    await user.type(field('Proteínas cada 100 g (opcional)'), '6,5')
    await user.click(button('Guardar'))

    await amountBox()
    const [food] = await stored()
    expect(label(food)).toStrictEqual({ name: 'qwerty', basis: 'hundred', kcal: 450, protein: 6.5, measure: 'g' })
    expect(location()).toBe(AMOUNT(food.id))
    expect(await amountBox()).toHaveValue('100')
    expect(sums()).toHaveTextContent('450kcal7 gproteínas')

    await back() // not to the form
    expect(location()).toBe(ADD())
    expect(screen.getByRole('searchbox')).toHaveValue('qwerty ')
  })

  test('per portion: what the label says is saved, and logging it returns to the day without going through the form', async () => {
    const app = await openDay()
    const { user, location, back } = app
    await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
    await user.click(await link('No está: cargarlo desde la etiqueta'))
    expect(field('Nombre')).toHaveValue('')
    await user.type(field('Nombre'), '  Alfajor ')
    await user.type(field('Tamaño de la porción'), '30')
    await user.type(field('Calorías por porción'), '132')
    await user.type(field('Proteínas por porción (opcional)'), '2,4')
    await user.click(button('Guardar'))

    expect(await amountBox()).toHaveValue('1')
    expect(screen.getByText('porción · 30 g')).toBeInTheDocument()
    expect(sums()).toHaveTextContent('132kcal2 gproteínas')
    expect(label((await stored())[0])).toStrictEqual({ name: 'Alfajor', basis: 'portion', kcal: 132, protein: 2.4, portionGrams: 30, measure: 'g' })

    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe('/comida'))
    expect((await db.foodEntries.toArray())[0]).toMatchObject({ day: TODAY, meal: 'dinner', grams: 30, kcalPer100: 440, proteinPer100: 8 })
    await back()
    expect(location()).toBe('/rutina')
  })

  test('liquid: loaded and logged in ml, with a thousands separator', async () => {
    const app = renderApp(NEW)
    const { user } = app
    await user.type(field('Nombre'), 'Jugo')
    await user.click(button('Líquido (ml)'))
    expect(button('Cada 100 ml')).toBeInTheDocument()
    await user.type(field('Tamaño de la porción'), '1.500')
    await user.type(field('Calorías por porción'), '600')
    await user.click(button('Guardar'))
    await amountBox()
    expect(screen.getByText('porción · 1.500 ml')).toBeInTheDocument()
    expect(label((await stored())[0])).toStrictEqual({ name: 'Jugo', basis: 'portion', kcal: 600, portionGrams: 1500, measure: 'ml' })
    expect(app.location()).toBe(AMOUNT((await stored())[0].id))
    await user.click(button('Anotar'))
    await waitFor(() => expect(app.location()).toBe('/comida'))
    expect((await db.foodEntries.toArray())[0]).toMatchObject({ name: 'Jugo', measure: 'ml', grams: 1500, kcalPer100: 40 })
  })

  test('changing the selectors does not convert the numbers', async () => {
    const { user } = renderApp(NEW)
    await user.type(field('Tamaño de la porción'), '30')
    await user.type(field('Calorías por porción'), '132')
    await user.type(field('Proteínas por porción (opcional)'), '2,4')
    await user.click(button('Cada 100 g'))
    await user.click(button('Líquido (ml)'))
    expect(field('Tamaño de la porción (opcional)')).toHaveValue('30')
    expect(field('Calorías cada 100 ml')).toHaveValue('132')
    expect(field('Proteínas cada 100 ml (opcional)')).toHaveValue('2,4')
  })

  test('errors show on tapping "Guardar", next to the field, with focus there and without losing what was typed', async () => {
    const app = renderApp(NEW)
    const { user } = app
    const fails = async (name: string, error: string) => {
      await user.click(button('Guardar'))
      expect(screen.getByRole('alert')).toHaveTextContent(error)
      expect(field(name)).toHaveFocus()
      expect(field(name)).toHaveAttribute('aria-invalid', 'true')
      expect(field(name).getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id)
    }
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await fails('Nombre', 'Escribí un nombre.')
    await user.type(field('Nombre'), 'Aceite')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await fails('Tamaño de la porción', 'Escribí el tamaño de la porción.')
    await user.click(button('Cada 100 g'))
    await fails('Calorías cada 100 g', 'Escribí las calorías.')
    await user.type(field('Calorías cada 100 g'), '903')
    await fails('Calorías cada 100 g', KJ)
    await replace(app, 'Calorías cada 100 g', '3.700') // the oil's kJ
    await fails('Calorías cada 100 g', KJ)
    await replace(app, 'Calorías cada 100 g', '884')
    await user.type(field('Proteínas cada 100 g (opcional)'), '101')
    await fails('Proteínas cada 100 g (opcional)', 'No puede haber más de 100 g de proteína cada 100 g.')
    expect(field('Nombre')).toHaveValue('Aceite')
    expect(field('Calorías cada 100 g')).toHaveValue('884')
    expect(await stored()).toHaveLength(0)
  })

  test('tapping twice does not save two foods', async () => {
    const { user } = renderApp(NEW)
    await user.type(field('Nombre'), 'Pan')
    await user.click(button('Cada 100 g'))
    await user.type(field('Calorías cada 100 g'), '270')
    await user.dblClick(button('Guardar'))
    await amountBox()
    expect(await stored()).toHaveLength(1)
  })

  test.each(['/comida/alimento', '/comida/alimento/x?comida=cena'])('%s goes to the day', (path) => {
    const { location } = renderApp(path)
    expect(location()).toBe('/comida')
  })
})

describe('editing', () => {
  test.each([
    ['portion', 'Calorías por porción', '330'],
    ['hundred', 'Calorías cada 100 g', '132'],
  ] as const)('fixing only the portion (%s): the numbers stay, "%s" reads 132 and 100 g is %s kcal', async (basis, kcalField, per100) => {
    const food = await save({ basis, protein: 3 })
    const app = await openDay()
    const { user, location, back } = app
    await toEdit(app, 'Turroncito')
    await replace(app, basis === 'portion' ? 'Tamaño de la porción' : 'Tamaño de la porción (opcional)', '40')
    expect(field(kcalField)).toHaveValue('132')
    await user.click(button('Guardar'))

    await amountBox()
    expect(location()).toBe(AMOUNT(food.id))
    expect(screen.getByText('porción · 40 g')).toBeInTheDocument()
    await user.click(button('Gramos'))
    await replace(app, 'Cantidad', '100')
    expect(sums()).toHaveTextContent(`${per100}kcal`)
    expect(label((await stored())[0])).toStrictEqual({ name: 'Turroncito', basis, kcal: 132, protein: 3, portionGrams: 40, measure: 'g' })
    await back() // to the search, not to the form
    expect(location()).toBe(ADD())
  })

  test('without touching anything nothing changes', async () => {
    const food = await save({ name: 'Mezcla', kcal: 1234.5, protein: 0.125, portionGrams: 1500, measure: 'ml' })
    const app = renderApp(EDIT(food.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    expect(field('Tamaño de la porción')).toHaveValue('1.500')
    expect(field('Calorías por porción')).toHaveValue('1.234,5')
    expect(field('Proteínas por porción (opcional)')).toHaveValue('0,125')
    expect(button('Líquido (ml)')).toHaveAttribute('aria-pressed', 'true')
    await app.user.click(button('Guardar'))
    await amountBox()
    const [after] = await stored()
    expect(label(after)).toStrictEqual(label(food))
    expect([after.id, after.createdAt]).toEqual([food.id, food.createdAt])
    expect(app.location()).toBe(AMOUNT(food.id)) // opened by hand: it is replaced
  })

  test("in the middle of a dinner from yesterday it returns to yesterday's dinner", async () => {
    const food = await save()
    const app = await openDay(`/comida?dia=${YESTERDAY}`)
    const { user, location, back } = app
    await toEdit(app, 'Turroncito')
    expect(location()).toBe(EDIT(food.id, YESTERDAY))
    await replace(app, 'Calorías por porción', '150')
    await user.click(button('Guardar'))
    await amountBox()
    expect(location()).toBe(AMOUNT(food.id, YESTERDAY))
    expect(screen.getByText('Ayer · Cena')).toBeInTheDocument()
    expect(sums()).toHaveTextContent('150kcal')
    await user.click(button('Anotar'))
    await waitFor(() => expect(location()).toBe(`/comida?dia=${YESTERDAY}`))
    expect((await db.foodEntries.toArray())[0]).toMatchObject({ day: YESTERDAY, meal: 'dinner', grams: 30, kcalPer100: 500 })
    await back()
    expect(location()).toBe('/rutina')
  })

  test('what changes underneath does not erase what was typed', async () => {
    const food = await save()
    const app = renderApp(EDIT(food.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    await replace(app, 'Nombre', 'Mía')
    await repos.food.saveCustomFood({ ...label(food), name: 'De otro lado' }, food.id)
    await settle()
    expect(field('Nombre')).toHaveValue('Mía')
  })

  test('deleted on another device while being edited: saving does not revive it', async () => {
    const food = await save()
    const app = renderApp(EDIT(food.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    await repos.food.removeCustomFood(food.id)
    await settle()
    await replace(app, 'Nombre', 'Mía')
    await app.user.click(button('Guardar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(GONE)
    expect(field('Nombre')).toHaveValue('Mía')
    expect(await stored()).toHaveLength(0)
    expect(app.location()).toBe(EDIT(food.id))
  })

  test('if it cannot be saved or deleted a message says so, without losing what was typed, and it can be retried', async () => {
    const food = await save()
    const app = renderApp(EDIT(food.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    await replace(app, 'Nombre', 'Mía')
    const put = vi.spyOn(db.customFoods, 'put').mockRejectedValue(new Error('no space'))
    await app.user.click(button('Guardar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
    expect(field('Nombre')).toHaveValue('Mía')

    const del = vi.spyOn(db.table('customFoods'), 'delete').mockRejectedValue(new Error('no space'))
    await app.user.click(button('Borrar'))
    await app.user.click(button('Tocá otra vez para borrar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
    expect(app.location()).toBe(EDIT(food.id))

    put.mockRestore()
    del.mockRestore()
    await app.user.click(button('Guardar'))
    await amountBox()
    expect((await stored())[0].name).toBe('Mía')
  })

  test('tapping "Guardar" clears the message from the previous failure', async () => {
    const food = await save()
    const app = renderApp(EDIT(food.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    vi.spyOn(db.customFoods, 'put').mockRejectedValue(new Error('no space'))
    await app.user.click(button('Guardar'))
    expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
    await app.user.clear(field('Nombre'))
    await app.user.click(button('Guardar'))
    expect(screen.getByRole('alert')).toHaveTextContent('Escribí un nombre.')
  })

  test('going from editing one to editing another neither shows nor saves the first', async () => {
    const first = await save({ name: 'Primero' })
    const second = await save({ name: 'Segundo' })
    const app = renderApp(EDIT(first.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    await replace(app, 'Nombre', 'A medias')
    await app.go(EDIT(second.id))
    await waitFor(() => expect(field('Nombre')).toHaveValue('Segundo'))
    await app.user.click(button('Guardar'))
    await amountBox()
    expect((await stored()).map((f) => f.name).sort()).toEqual(['Primero', 'Segundo'])
  })

  test('an :id that does not exist', async () => {
    const app = renderApp(EDIT('no-esta'))
    expect(await screen.findByText(GONE)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument()
    await app.user.click(screen.getByRole('link', { name: 'Buscar otro' }))
    expect(app.location()).toBe(ADD())
  })
})

describe('deleting', () => {
  test('asks for a second tap, what was logged stays the same and it goes back to the search', async () => {
    const food = await save()
    const entry = await repos.food.addEntry({
      day: YESTERDAY, meal: 'dinner', foodId: food.id, name: 'Turroncito', grams: 30, kcalPer100: 440, units: 1,
      unitName: 'porción/porciones', measure: 'g',
    })
    const app = await openDay(`/comida?dia=${YESTERDAY}`)
    const { user, location, back } = app
    await toEdit(app, 'Turroncito')

    await user.click(button('Borrar'))
    expect(await stored()).toHaveLength(1)
    await replace(app, 'Nombre', 'Otra') // typing again disarms the first tap
    await user.click(button('Borrar'))
    await user.click(button('Tocá otra vez para borrar'))

    await waitFor(() => expect(location()).toBe(ADD(YESTERDAY)))
    expect(await stored()).toHaveLength(0)
    expect(await db.foodEntries.toArray()).toEqual([entry])
    expect(screen.getByRole('searchbox')).toHaveValue('Turroncito')
    await back()
    expect(location()).toBe(`/comida?dia=${YESTERDAY}`)

    await user.click(await link(/Turroncito/))
    expect(await amountBox()).toHaveValue('1')
    expect(button('Guardar')).toBeEnabled()
  })

  test('opened directly, it goes to the search', async () => {
    const food = await save()
    const app = renderApp(EDIT(food.id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    await app.user.click(button('Borrar'))
    await app.user.click(button('Tocá otra vez para borrar'))
    await waitFor(() => expect(app.location()).toBe(ADD()))
  })
})

/* Where editing can have been reached from, according to how many entries are left underneath. */
const ARRIVALS: Array<[string, (id: string) => Promise<ReturnType<typeof renderApp>>, string]> = [
  ['day, search, amount (3 underneath)', async () => {
    const app = await openDay()
    await toEdit(app, 'Turroncito')
    return app
  }, '/comida'],
  ['search opened by hand (2 underneath)', async () => {
    const app = await openDay(ADD())
    await app.user.type(screen.getByRole('searchbox'), 'Turroncito')
    await app.user.click(await link(/Turroncito/))
    await app.user.click(await link('Editar este alimento'))
    await screen.findByRole('textbox', { name: 'Nombre' })
    return app
  }, '/rutina'],
  ['amount opened by hand (1 underneath)', async (id) => {
    const app = await openDay(AMOUNT(id))
    await app.user.click(await link('Editar este alimento'))
    await screen.findByRole('textbox', { name: 'Nombre' })
    return app
  }, '/rutina'],
  ['editing opened by hand (none)', async (id) => {
    const app = await openDay(EDIT(id))
    await screen.findByRole('textbox', { name: 'Nombre' })
    return app
  }, '/rutina'],
]

/** Logs something from the search we left to: the day remains and nothing from "Comida" behind it. */
async function noteFromSearch(app: ReturnType<typeof renderApp>) {
  await app.user.clear(screen.getByRole('searchbox'))
  await app.user.type(screen.getByRole('searchbox'), 'banana')
  await app.user.click((await screen.findAllByRole('link', { name: /Banana/ }))[0])
  await amountBox()
  await app.user.click(button('Anotar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  await app.back()
  expect(app.location()).toBe('/rutina')
}

describe.each(ARRIVALS)('leaving to the search: %s', (_name, arrive, below) => {
  const WAYS: Array<[string, (app: ReturnType<typeof renderApp>, id: string) => Promise<void>]> = [
    ['by deleting', async (app) => {
      await app.user.click(button('Borrar'))
      await app.user.click(button('Tocá otra vez para borrar'))
    }],
    ['with "Buscar otro"', async (app, id) => {
      // deleted elsewhere: on entering the edit screen again it is no longer there
      await repos.food.removeCustomFood(id)
      await app.back()
      await app.forward()
      await app.user.click(await link('Buscar otro'))
    }],
  ]

  test.each(WAYS)('%s: back', async (_way, leave) => {
    const food = await save()
    const app = await arrive(food.id)
    await leave(app, food.id)
    await waitFor(() => expect(app.location()).toBe(ADD()))
    await settle()
    await app.back()
    expect(app.location()).toBe(below)
  })

  test.each(WAYS)('%s: logging from there', async (_way, leave) => {
    const food = await save()
    const app = await arrive(food.id)
    await leave(app, food.id)
    await waitFor(() => expect(app.location()).toBe(ADD()))
    await settle()
    await noteFromSearch(app)
  })
})

describe('the typed amount, when going to edit the food', () => {
  /** From the amount screen: write, edit the food, change whatever and save. */
  async function editAndReturn(write: (app: ReturnType<typeof renderApp>) => Promise<void>, change?: (app: ReturnType<typeof renderApp>) => Promise<void>) {
    const food = await save()
    const app = await openDay(AMOUNT(food.id))
    await amountBox()
    await write(app)
    await app.user.click(await link('Editar este alimento'))
    await screen.findByRole('textbox', { name: 'Nombre' })
    await change?.(app)
    await app.user.click(button('Guardar'))
    await amountBox()
    return app
  }
  const three = (app: ReturnType<typeof renderApp>) => replace(app, 'Cantidad', '3')

  test('without changing anything it is still there', async () => {
    await editAndReturn(three)
    expect(await amountBox()).toHaveValue('3')
    expect(screen.getByText('porciones · 90 g')).toBeInTheDocument()
  })

  test('with another portion size the units stay and the grams change', async () => {
    await editAndReturn(three, (app) => replace(app, 'Tamaño de la porción', '40'))
    expect(await amountBox()).toHaveValue('3')
    expect(screen.getByText('porciones · 120 g')).toBeInTheDocument()
    expect(sums()).toHaveTextContent('396kcal')
  })

  test('typed in grams, the grams stay', async () => {
    await editAndReturn(async (app) => {
      await app.user.click(button('Gramos'))
      await replace(app, 'Cantidad', '50')
    }, (app) => replace(app, 'Tamaño de la porción', '40'))
    expect(await amountBox()).toHaveValue('50')
    expect(button('Gramos')).toHaveAttribute('aria-pressed', 'true')
  })

  test('if it can no longer be counted in units, it starts over', async () => {
    await editAndReturn(three, async (app) => {
      await app.user.click(button('Cada 100 g'))
      await app.user.clear(field('Tamaño de la porción (opcional)'))
    })
    expect(await amountBox()).toHaveValue('100')
  })
})

test('changing the portion of something already eaten by units: the same units, with the new weight', async () => {
  const food = await save()
  await repos.food.addEntry({
    day: YESTERDAY, meal: 'dinner', foodId: food.id, name: 'Turroncito', grams: 60, kcalPer100: 440, units: 2,
    unitName: 'porción/porciones', measure: 'g',
  })
  const app = await openDay()
  await toEdit(app, 'Turroncito')
  await replace(app, 'Tamaño de la porción', '40')
  await app.user.click(button('Guardar'))
  expect(await amountBox()).toHaveValue('2')
  expect(screen.getByText('porciones · 80 g')).toBeInTheDocument()
  expect(sums()).toHaveTextContent('264kcal')
})
