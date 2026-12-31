import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter } from 'react-router-dom'
import { CloudProvider } from '../data/CloudProvider'
import { db } from '../data/db'
import { ReposProvider } from '../data/ReposProvider'
import { repos, resetDb } from '../test/renderScreen'
import { App } from './App'

/*
 * Irse de la pantalla mientras se guarda. Con `BrowserRouter`: `MemoryRouter` recorta los saltos hacia atrás que
 * pasan el principio del historial y no deja ver el problema.
 */

const YESTERDAY = '2026-03-09'
const account = { id: 'a1', username: 'ana', isOwner: false }
const path = () => window.location.pathname + window.location.search

function open(at: string, state: unknown = null) {
  window.history.replaceState(state, '', at)
  const user = userEvent.setup()
  render(
    <CloudProvider account={account}>
      <ReposProvider repos={repos}>
        <BrowserRouter useTransitions={false}>
          <App />
        </BrowserRouter>
      </ReposProvider>
    </CloudProvider>,
  )
  return user
}

const pause = () => act(() => new Promise<void>((done) => setTimeout(done, 100)))
async function goTo(expected: string, move: () => void) {
  act(move)
  await waitFor(() => expect(path()).toBe(expected))
  await pause()
}
const back = (expected: string) => goTo(expected, () => window.history.back())
const link = (name: string | RegExp) => screen.findByRole('link', { name })
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

/** El guardado queda esperando hasta que se llama a la función devuelta, con un error o sin él. */
function hold(method: 'addEntry' | 'updateEntry' | 'removeEntry' | 'saveCustomFood' | 'removeCustomFood') {
  let release!: (error?: Error) => void
  const gate = new Promise<void>((done, fail) => {
    release = (error) => (error ? fail(error) : done())
  })
  const real = repos.food[method] as (...args: unknown[]) => Promise<never>
  vi.spyOn(repos.food, method).mockImplementation(async (...args: unknown[]) => {
    await gate
    return real(...args)
  })
  return async (error?: Error) => {
    release(error)
    await pause()
    await pause()
  }
}

const ADD = '/comida/agregar?dia=2026-03-10&comida=cena'
const amount = () => screen.findByRole('textbox', { name: 'Cantidad' })

async function toAmount(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  await user.type(screen.getByRole('searchbox'), 'banana')
  await user.click(await link(/Banana/))
  await amount()
}

const bread = () =>
  repos.food.addEntry({ day: YESTERDAY, meal: 'dinner', foodId: 'pan-frances', name: 'Pan francés', grams: 100, kcalPer100: 272, measure: 'g' })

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

test('atrás enseguida de Anotar: termina en el día sin comerse lo que había abajo', async () => {
  const user = open('/rutina')
  await user.click(screen.getByRole('link', { name: 'Comida' }))
  await toAmount(user)
  const release = hold('addEntry')
  tap('Anotar')
  await back(ADD)
  await release()
  await waitFor(() => expect(path()).toBe('/comida'))
  await pause()
  await back('/rutina')
})

test('con el día como primera entrada no queda nada pendiente', async () => {
  const user = open('/comida')
  await toAmount(user)
  const release = hold('addEntry')
  tap('Anotar')
  await back(ADD)
  await release()
  await waitFor(() => expect(path()).toBe('/comida'))
  await pause()
  expect(await db.foodEntries.count()).toBe(1)
  await user.click(await link(/Banana/))
  await amount()
  await pause()
  expect(path()).toMatch(/^\/comida\/anotado\//)
})

test('si ya volvió al día, no se navega', async () => {
  const user = open('/comida')
  await user.click(screen.getByRole('button', { name: 'Día anterior' }))
  await toAmount(user)
  const release = hold('addEntry')
  tap('Anotar')
  await goTo(`/comida?dia=${YESTERDAY}`, () => window.history.go(-2))
  await user.click(screen.getByRole('button', { name: 'Día siguiente' }))
  await release()
  expect(path()).toBe('/comida')
})

test('si ya salió de Comida, se queda donde está; y si falla después, no pasa nada', async () => {
  const user = open('/rutina')
  await user.click(screen.getByRole('link', { name: 'Comida' }))
  await toAmount(user)
  const release = hold('addEntry')
  tap('Anotar')
  await goTo('/rutina', () => window.history.go(-3))
  await release()
  expect(path()).toBe('/rutina')
  expect(await db.foodEntries.count()).toBe(1)

  vi.mocked(repos.food.addEntry).mockRestore()
  await user.click(screen.getByRole('link', { name: 'Comida' }))
  await toAmount(user)
  const fail = hold('addEntry')
  tap('Anotar')
  await goTo('/rutina', () => window.history.go(-3))
  await fail(new Error('sin lugar'))
  expect(path()).toBe('/rutina')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('nunca retrocede más entradas de las que hay: reemplaza', async () => {
  open('/comida/cantidad?dia=2026-03-10&comida=cena&alimento=banana', { usr: { pasos: 2 }, key: 'x', idx: 0 })
  await amount()
  tap('Anotar')
  await waitFor(() => expect(path()).toBe('/comida'))
})

test.each([
  ['updateEntry', ['Guardar']],
  ['removeEntry', ['Borrar', 'Tocá otra vez para borrar']],
] as const)('atrás enseguida al %s lo anotado: queda en el día y lo de abajo sigue ahí', async (method, buttons) => {
  await bread()
  const user = open('/rutina')
  await user.click(screen.getByRole('link', { name: 'Comida' }))
  await user.click(screen.getByRole('button', { name: 'Día anterior' }))
  await user.click(await link(/Pan francés/))
  await amount()
  const release = hold(method)
  buttons.forEach(tap)
  await back(`/comida?dia=${YESTERDAY}`)
  await release()
  expect(path()).toBe(`/comida?dia=${YESTERDAY}`)
  await back('/rutina')
})

const turroncito = () => repos.food.saveCustomFood({ name: 'Turroncito', basis: 'hundred', kcal: 100, measure: 'g' })

test('atrás mientras se guarda un alimento nuevo: queda en la búsqueda', async () => {
  const user = open('/comida')
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  await user.click(await link('No está: cargarlo desde la etiqueta'))
  await user.type(screen.getByRole('textbox', { name: 'Nombre' }), 'Pan')
  tap('Cada 100 g')
  await user.type(screen.getByRole('textbox', { name: 'Calorías cada 100 g' }), '270')
  const release = hold('saveCustomFood')
  tap('Guardar')
  await back(ADD)
  await release()
  expect(path()).toBe(ADD)
  expect(await db.customFoods.count()).toBe(1)
})

test.each([
  ['saveCustomFood', ['Guardar']],
  ['removeCustomFood', ['Borrar', 'Tocá otra vez para borrar']],
] as const)('atrás enseguida al %s uno que se edita: no se navega de más', async (method, buttons) => {
  const food = await turroncito()
  const user = open('/comida')
  await user.click(screen.getByRole('link', { name: 'Agregar a cena' }))
  await user.type(screen.getByRole('searchbox'), 'turroncito')
  await user.click(await link(/Turroncito/))
  await user.click(await link('Editar este alimento'))
  await screen.findByRole('textbox', { name: 'Nombre' })
  const release = hold(method)
  buttons.forEach(tap)
  const amountUrl = `/comida/cantidad?dia=2026-03-10&comida=cena&alimento=${food.id}`
  await back(amountUrl)
  await release()
  expect(path()).toBe(amountUrl)
})
