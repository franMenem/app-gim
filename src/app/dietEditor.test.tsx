import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { db } from '../data/db'
import { CURSOR_KEY } from '../data/sync/track'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'
import { clearDietView } from './dietView'

/* Datos inventados. */
const synced = async () => {
  await db.meta.put({ key: 'lastSyncAt', value: new Date(2026, 2, 10, 8).toISOString() })
  await db.meta.put({ key: CURSOR_KEY, value: '1' })
}

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  clearDietView()
  await synced()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const lunch = () => screen.getByRole('region', { name: 'Almuerzo' })
const lines = async () => (await repos.diet.list()).map((d) => (d.meals.lunch ?? []).map((o) => o.items.map((i) => i.name)))
const seed = (...names: string[]) => repos.diet.addItems('new', 'lunch', 'new', names.map((name, i) => ({ id: `r${i}`, name })))
const button = (name: string | RegExp) => screen.findByRole('button', { name })

async function open(path = '/comida/dieta') {
  const app = renderApp(path)
  await screen.findByRole('heading', { level: 1 })
  return app
}

/** Abre "+ Escribir" del almuerzo y devuelve el campo. */
async function write(app: ReturnType<typeof renderApp>) {
  await app.user.click(within(await screen.findByRole('region', { name: 'Almuerzo' })).getByRole('button', { name: 'Escribir' }))
  return screen.getByRole('textbox', { name: /Un alimento por renglón/ })
}

describe('cargar la dieta', () => {
  test('vacía explica qué hace, sin crear nada', async () => {
    const app = await open()
    expect(await screen.findByText(/La app no arma dietas/)).toBeInTheDocument()
    await app.user.click(await button('Escribir tu dieta'))
    expect(screen.getByRole('region', { name: 'Desayuno' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Nombre/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Borrar la dieta' })).toBeNull()
    expect(await db.dietDays.count()).toBe(0)
  })

  test('pegar varios renglones los agrega una sola vez y crea "Mi dieta"', async () => {
    const app = await open()
    await app.user.click(await button('Escribir tu dieta'))
    const field = await write(app)
    await app.user.type(field, 'Fruta{enter}{enter}  Pan  ')
    await app.user.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(async () => expect(await lines()).toEqual([[['Fruta', 'Pan']]]))
    expect((await repos.diet.list())[0].name).toBe('Mi dieta')
    expect(within(lunch()).getByRole('link', { name: /Fruta/ })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /Un alimento/ })).toBeNull()
  })

  test('al salir del campo vacío se cierra; con texto se agrega', async () => {
    await seed('Fruta')
    const app = await open()
    let field = await write(app)
    fireEvent.blur(field)
    expect(screen.queryByRole('textbox', { name: /Un alimento/ })).toBeNull()
    field = await write(app)
    await app.user.type(field, 'Pan')
    fireEvent.blur(field)
    await waitFor(async () => expect(await lines()).toEqual([[['Fruta', 'Pan']]]))
  })

  test('un renglón demasiado largo no se agrega y lo dice; si se sale de la pantalla, va cortado', async () => {
    await seed('Fruta')
    const app = await open()
    const field = await write(app)
    fireEvent.change(field, { target: { value: 'x'.repeat(130) } })
    expect(screen.getByText('Cada renglón puede tener hasta 120 caracteres.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeDisabled()
    fireEvent.blur(field)
    expect(screen.getByRole('textbox', { name: /Un alimento/ })).toBeInTheDocument()
    await app.go('/comida')
    await waitFor(async () => expect((await lines())[0][0][1]).toHaveLength(120))
  })

  test('otra opción nace con su primer renglón, y al sacar el último se va', async () => {
    await seed('Fruta')
    const app = await open()
    await app.user.click(within(await screen.findByRole('region', { name: 'Almuerzo' })).getByRole('button', { name: 'Otra opción' }))
    expect((await lines())[0]).toHaveLength(1)
    const second = screen.getByRole('group', { name: 'Opción 2' })
    await app.user.click(within(second).getByRole('button', { name: 'Escribir' }))
    await app.user.type(screen.getByRole('textbox', { name: /Un alimento/ }), 'Avena')
    await app.user.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(async () => expect(await lines()).toEqual([[['Fruta'], ['Avena']]]))
    expect(await screen.findAllByRole('button', { name: 'Borrar esta opción' })).toHaveLength(2)

    await app.user.click(screen.getByRole('link', { name: /Avena/ }))
    await app.user.click(await button('Sacar de la dieta'))
    await app.user.click(screen.getByRole('button', { name: 'Tocá otra vez para sacar' }))
    await waitFor(() => expect(app.location()).toBe('/comida/dieta'))
    expect(await lines()).toEqual([[['Fruta']]])
  })

  test('el nombre de la opción se guarda al salir del campo, y abrir sin cambiar no escribe', async () => {
    await seed('Fruta')
    const id = (await repos.diet.list())[0].id
    await repos.diet.addItems(id, 'lunch', 'new', [{ id: 'b', name: 'Pan' }])
    const before = (await repos.diet.list())[0].updatedAt
    const app = await open()
    const [first] = await screen.findAllByRole('textbox', { name: 'Nombre' })
    fireEvent.focus(first)
    fireEvent.blur(first)
    expect((await repos.diet.list())[0].updatedAt).toBe(before)
    await app.user.type(first, 'Bol')
    await app.go('/comida')
    await waitFor(async () => expect((await repos.diet.list())[0].meals.lunch![0].name).toBe('Bol'))
  })

  test('cambiar el texto de un renglón escrito', async () => {
    await seed('Fruta')
    const app = await open()
    await app.user.click(await screen.findByRole('link', { name: /Fruta/ }))
    const field = await screen.findByRole('textbox', { name: 'Alimento' })
    await app.user.clear(field)
    await app.user.type(field, 'Fruta de estación')
    await app.user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(app.location()).toBe('/comida/dieta'))
    expect(await lines()).toEqual([[['Fruta de estación']]])
  })

  test('buscar un alimento lo suma a la dieta sin anotar nada, y vuelve al editor', async () => {
    const app = await open()
    await app.user.click(await button('Escribir tu dieta'))
    await app.user.click(within(screen.getByRole('region', { name: 'Almuerzo' })).getByRole('link', { name: 'Buscar alimento' }))
    expect(await screen.findByRole('heading', { name: 'Tu dieta · Almuerzo' })).toBeInTheDocument()
    await app.user.type(screen.getByRole('searchbox'), 'arroz')
    await app.user.click((await screen.findAllByRole('link', { name: /Arroz/ }))[0])
    await app.user.click(await button('Agregar a la dieta'))
    await waitFor(() => expect(app.location()).toBe('/comida/dieta'))
    const [day] = await repos.diet.list()
    expect(day.meals.lunch![0].items[0]).toMatchObject({ kcalPer100: expect.any(Number), grams: expect.any(Number) })
    expect(await db.foodEntries.count()).toBe(0)

    // y su renglón abre la cantidad planeada
    await app.user.click(within(await screen.findByRole('region', { name: 'Almuerzo' })).getByRole('link', { name: /Arroz/ }))
    expect(await screen.findByRole('textbox', { name: 'Cantidad' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sacar de la dieta' })).toBeInTheDocument()
  })

  test('sacar todo y volver a cargar no crea otra dieta', async () => {
    const id = await seed('Fruta')
    await repos.diet.removeItem(id, 'r0')
    const app = await open()
    await app.user.click(await button('Escribir tu dieta'))
    await app.user.type(await write(app), 'Pan')
    await app.user.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(async () => expect(await lines()).toEqual([[['Pan']]]))
    expect((await repos.diet.list())[0].id).toBe(id)
  })

  test('usar lo que anoté: cada comida del día elegido queda como una opción', async () => {
    await repos.food.addEntry({ day: '2026-03-09', meal: 'lunch', foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' })
    await repos.food.addNoted([{ day: '2026-03-09', meal: 'lunch', name: 'Fruta', itemId: 'x' }])
    const app = await open()
    await app.user.click(await button('Usar lo que anoté'))
    await app.user.click(await button(/9 mar/))
    await waitFor(async () => expect(await lines()).toEqual([[['Arroz', 'Fruta']]]))
    expect(await db.foodEntries.count()).toBe(1)
  })
})

describe('otra dieta para ciertos días', () => {
  test('pasa a ser una lista; cada día de la semana queda en una sola', async () => {
    await seed('Fruta')
    const app = await open()
    await app.user.click(await button('Agregar otra dieta para ciertos días'))
    expect(await screen.findByRole('heading', { name: 'Día 2' })).toBeInTheDocument()
    await app.user.click(screen.getByRole('button', { name: 'lunes' }))
    await app.user.click(screen.getByRole('button', { name: 'miércoles' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'lunes' })).toHaveAttribute('aria-pressed', 'true'))
    await app.back()
    expect(await screen.findByRole('link', { name: /Día 2.*lun, mié/ })).toBeInTheDocument()
    await app.user.click(screen.getByRole('link', { name: /Mi dieta/ }))
    await app.user.click(await button('lunes'))
    await waitFor(async () => expect((await repos.diet.list()).map((d) => d.weekdays)).toEqual([[1], [3]]))
  })

  test('copiar y borrar, que pide dos toques', async () => {
    const id = await seed('Fruta')
    await repos.diet.create()
    const app = await open(`/comida/dieta/${id}`)
    await app.user.click(await button('Copiar'))
    expect(await screen.findByRole('heading', { name: 'Mi dieta (copia)' })).toBeInTheDocument()
    await app.user.click(screen.getByRole('button', { name: 'Borrar la dieta' }))
    expect(await db.dietDays.count()).toBe(3)
    await app.user.click(screen.getByRole('button', { name: 'Tocá otra vez para borrar' }))
    await waitFor(async () => expect(await db.dietDays.count()).toBe(2))
  })
})

describe('pautas', () => {
  test('se escriben, se ven con sus saltos de línea y se guardan al salir', async () => {
    const app = await open('/comida/dieta/pautas')
    expect(await screen.findByText('Escribí o pegá las pautas de tu dieta.')).toBeInTheDocument()
    await app.user.click(screen.getByRole('button', { name: 'Editar' }))
    await app.user.type(screen.getByRole('textbox', { name: 'Pautas' }), 'De base: verduras.{enter}Cada tanto: gaseosa.')
    await app.go('/comida')
    await waitFor(async () => expect((await repos.diet.note())?.text).toBe('De base: verduras.\nCada tanto: gaseosa.'))
  })

  test('al pasar la app a segundo plano también se guardan', async () => {
    const app = await open('/comida/dieta/pautas')
    await app.user.click(await button('Editar'))
    await app.user.type(screen.getByRole('textbox', { name: 'Pautas' }), 'Agua')
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await waitFor(async () => expect((await repos.diet.note())?.text).toBe('Agua'))
    hidden.mockRestore()
  })

  test('abrir y cerrar sin cambiar no escribe', async () => {
    await repos.diet.setNote('Agua')
    const before = (await repos.diet.note())!.updatedAt
    const app = await open('/comida/dieta/pautas')
    await app.user.click(await button('Editar'))
    fireEvent.blur(screen.getByRole('textbox', { name: 'Pautas' }))
    await app.go('/comida')
    expect((await repos.diet.note())!.updatedAt).toBe(before)
  })
})

describe('recién actualizado, sin haber bajado todavía las tablas nuevas', () => {
  test('ni las pautas ni el editor tienen botones para editar', async () => {
    await db.meta.delete(CURSOR_KEY)
    vi.spyOn(performance, 'now').mockReturnValue(0)
    const app = await open('/comida/dieta/pautas')
    expect(await screen.findByText(/Trayendo tus datos/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull()
    await app.go('/comida/dieta')
    expect(await screen.findByText(/Trayendo tus datos/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Escribir tu dieta' })).toBeNull()
  })
})

const hide = async () => {
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  hidden.mockRestore()
}
/** Lo que tarda la pantalla en enterarse de un cambio hecho por fuera, como el de una sincronización. */
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 80)))
const field = () => screen.queryByRole('textbox', { name: /Un alimento por renglón/ })
const add = () => screen.getByRole('button', { name: 'Agregar' })

describe('llega una sincronización mientras se escribe', () => {
  test('en una comida vacía que recibe una opción: el campo sigue y no se guarda a medias', async () => {
    const app = await open()
    await app.user.click(await button('Escribir tu dieta'))
    await app.user.type(await write(app), 'Pa')
    await seed('Fruta')
    await within(lunch()).findByRole('link', { name: /Fruta/ })
    expect(field()).toHaveValue('Pa')
    expect(await lines()).toEqual([[['Fruta']]])
    await app.user.type(field()!, 'n')
    await app.user.click(add())
    await waitFor(async () => expect(await lines()).toEqual([[['Fruta'], ['Pan']]]))
  })

  test('en "Otra opción", cuando llega otra: el campo sigue', async () => {
    const id = await seed('Fruta')
    const app = await open()
    await app.user.click(within(await screen.findByRole('region', { name: 'Almuerzo' })).getByRole('button', { name: 'Otra opción' }))
    await app.user.click(within(screen.getByRole('group', { name: 'Opción 2' })).getByRole('button', { name: 'Escribir' }))
    await app.user.type(field()!, 'Avena')
    await repos.diet.addItems(id, 'lunch', 'new', [{ id: 'b', name: 'Pan' }])
    await within(lunch()).findByRole('link', { name: /Pan/ })
    expect(field()).toHaveValue('Avena')
    await app.user.click(add())
    await waitFor(async () => expect(await lines()).toEqual([[['Fruta'], ['Pan'], ['Avena']]]))
  })

  test('si borraron la opción en la que se escribía, lo dice y conserva el texto', async () => {
    const id = await seed('Fruta')
    await repos.diet.addItems(id, 'lunch', 'new', [{ id: 'b', name: 'Pan' }])
    const option = (await repos.diet.list())[0].meals.lunch![1].id
    const app = await open()
    await app.user.click(within(await screen.findByRole('group', { name: 'Opción 2' })).getByRole('button', { name: 'Escribir' }))
    await app.user.type(field()!, 'Queso')
    await repos.diet.removeOption(id, option)
    expect(await screen.findByText('Esa opción ya no está.')).toBeInTheDocument()
    expect(field()).toHaveValue('Queso')
    await app.user.click(add())
    await settle()
    expect(field()).toHaveValue('Queso')
    expect(screen.getAllByText('Esa opción ya no está.')).toHaveLength(1)
    expect(await lines()).toEqual([[['Fruta']]])
  })

  test('si llega otra dieta, se sigue escribiendo y la lista aparece al cerrar', async () => {
    await seed('Fruta')
    const app = await open()
    await app.user.type(await write(app), 'Pan')
    await repos.diet.create()
    await settle()
    expect(field()).toHaveValue('Pan')
    await app.user.click(add())
    expect(await screen.findByRole('link', { name: /Día 2/ })).toBeInTheDocument()
    expect((await lines())[0]).toEqual([['Fruta', 'Pan']])
  })
})

describe('al pasar la app a segundo plano', () => {
  test('lo escrito en "Escribir" se agrega, y al volver no se duplica', async () => {
    await seed('Fruta')
    const app = await open()
    await app.user.type(await write(app), 'Pan')
    const open_ = field()!
    await hide()
    fireEvent.blur(open_)
    await hide()
    await waitFor(async () => expect(await lines()).toEqual([[['Fruta', 'Pan']]]))
    await app.go('/comida')
    await settle()
    expect(await lines()).toEqual([[['Fruta', 'Pan']]])
  })

  test('el campo vacío queda como estaba', async () => {
    await seed('Fruta')
    const app = await open()
    await write(app)
    await hide()
    expect(field()).toBeInTheDocument()
  })
})

describe('doble toque', () => {
  const days = () => db.dietDays.count()
  const twice = (element: HTMLElement) => {
    fireEvent.click(element)
    fireEvent.click(element)
  }

  test('"Agregar otra dieta para ciertos días" crea una sola', async () => {
    await seed('Fruta')
    await open()
    twice(await button('Agregar otra dieta para ciertos días'))
    await settle()
    expect(await days()).toBe(2)
  })

  test('"Agregar otra" crea una sola', async () => {
    await seed('Fruta')
    await repos.diet.create()
    await open()
    twice(await button('Agregar otra'))
    await settle()
    expect(await days()).toBe(3)
  })

  test('"Usar lo que anoté" agrega la opción una sola vez', async () => {
    await repos.food.addNoted([{ day: '2026-03-09', meal: 'lunch', name: 'Fruta', itemId: 'x' }])
    const app = await open()
    await app.user.click(await button('Usar lo que anoté'))
    twice(await button(/9 mar/))
    await settle()
    expect(await lines()).toEqual([[['Fruta']]])
  })
})

test('después de borrar la dieta se ve la pantalla vacía', async () => {
  await seed('Fruta')
  const app = await open()
  await app.user.click(await button('Borrar la dieta'))
  await app.user.click(screen.getByRole('button', { name: 'Tocá otra vez para borrar' }))
  expect(await button('Escribir tu dieta')).toBeInTheDocument()
  await settle()
  expect(screen.queryByRole('region', { name: 'Almuerzo' })).toBeNull()
})
