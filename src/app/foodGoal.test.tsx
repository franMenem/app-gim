import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* Setting the goal. With the whole app: where "back" ends up matters. */

const TODAY = '2026-03-10' // Tuesday
const YESTERDAY = '2026-03-09'
const ERROR = 'Escribí un número entre 1.200 y 6.000. Menos de 1.200 necesita seguimiento de un profesional.'
const FAILED = 'No se pudo guardar. Probá de nuevo.'

const goals = async () => (await db.calorieGoals.toArray()).map(({ day, kcal }) => ({ day, kcal })).sort((a, b) => a.day.localeCompare(b.day))
const field = () => screen.findByRole('textbox', { name: 'kcal por día' })
const button = (name: string) => screen.getByRole('button', { name })
const card = (name: RegExp) => screen.findByRole('link', { name })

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

/** Opens "Rutina", the day and, by tapping the card, the goal. */
async function openGoal(path = '/comida', name = /kcal|No anotaste/) {
  const app = renderApp('/rutina')
  await app.go(path)
  await app.user.click(await card(name))
  await field()
  return app
}

async function type(app: ReturnType<typeof renderApp>, text: string) {
  await app.user.clear(await field())
  if (text) await app.user.type(await field(), text)
}

test('the first time: empty, no suggested number, and − and + disabled', async () => {
  const app = await openGoal()
  expect(app.location()).toBe('/comida/objetivo')
  expect(screen.getByRole('heading', { level: 1, name: 'Objetivo del día' })).toBeInTheDocument()
  expect(await field()).toHaveValue('')
  expect(await field()).not.toHaveAttribute('placeholder')
  expect(await field()).toHaveAttribute('inputMode', 'numeric')
  expect(button('50 menos')).toBeDisabled()
  expect(button('50 más')).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Usar sin objetivo' })).not.toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
  expect(screen.getByText('Poné el número que te dio tu nutricionista o el que ya venís usando. La app no lo calcula ni lo recomienda.')).toBeInTheDocument()
  expect(screen.getByText('Vale desde hoy. Los días anteriores quedan con el objetivo que tenían.')).toBeInTheDocument()
})

test.each(['', '1199', '6001', '2200,5', 'mucho'])('"%s" is not saved', async (text) => {
  const app = await openGoal()
  await type(app, text)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await app.user.click(button('Guardar'))
  expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
  expect(await field()).toHaveFocus()
  expect(await field()).toHaveAttribute('aria-invalid', 'true')
  expect(await field()).toHaveAccessibleDescription(ERROR)
  expect(await field()).toHaveValue(text)
  expect(app.location()).toBe('/comida/objetivo')
  expect(await goals()).toEqual([])
  await app.user.type(await field(), '0')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([['1200', 1200], ['6000', 6000], ['2.200', 2200], ['2200', 2200]])('"%s" is saved and goes back to the day', async (text, kcal) => {
  const app = await openGoal()
  await type(app, text)
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: TODAY, kcal }])
  await app.back() // not to the goal
  expect(app.location()).toBe('/rutina')
})

test('− and + move in steps of 50 without going past the limits', async () => {
  const app = await openGoal()
  const press = async (name: string, expected: string) => {
    await app.user.click(button(name))
    expect(await field()).toHaveValue(expected)
  }
  await type(app, '2.175')
  await press('50 más', '2.225')
  await press('50 menos', '2.175')
  await type(app, '1230')
  await press('50 menos', '1.200')
  expect(button('50 menos')).toBeDisabled()
  await type(app, '5990')
  await press('50 más', '6.000')
  expect(button('50 más')).toBeDisabled()
  expect(button('50 menos')).toBeEnabled()
})

test('afterwards it brings the current one; another number applies from today and earlier days stay the same', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal()
  expect(await field()).toHaveValue('2.000')
  await type(app, '2200')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: '2026-03-01', kcal: 2000 }, { day: TODAY, kcal: 2200 }])
  expect(await screen.findByText('Comiste 0 de 2.200')).toBeInTheDocument()
})

test('two changes on the same day leave only the last one', async () => {
  const app = await openGoal()
  await type(app, '2000')
  await app.user.click(button('Guardar'))
  await app.user.click(await card(/te faltan/))
  expect(await field()).toHaveValue('2.000')
  await type(app, '2500')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: TODAY, kcal: 2500 }])
})

test('"Usar sin objetivo": none from today, and the day offers "Poner un objetivo"', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal()
  await app.user.click(button('Usar sin objetivo'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: '2026-03-01', kcal: 2000 }, { day: TODAY, kcal: undefined }])
  expect(await screen.findByText('Poner un objetivo')).toBeInTheDocument()
  expect(screen.queryByText('Todavía sin objetivo')).not.toBeInTheDocument()
  await app.user.click(await card(/Poner un objetivo/))
  expect(await field()).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Usar sin objetivo' })).not.toBeInTheDocument()
})

test('opened from another day: applies from today and goes back to that day', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal(`/comida?dia=${YESTERDAY}`)
  await type(app, '2200')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe(`/comida?dia=${YESTERDAY}`))
  expect((await goals())[1]).toEqual({ day: TODAY, kcal: 2200 })
  await app.back()
  expect(app.location()).toBe('/rutina')
})

test('past midnight: applies from the day it is saved and the new today shows', async () => {
  vi.setSystemTime(new Date(2026, 2, 10, 23, 59))
  const app = await openGoal()
  await type(app, '2200')
  vi.setSystemTime(new Date(2026, 2, 11, 0, 5))
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: '2026-03-11', kcal: 2200 }])
})

test('opened directly, saving goes to the day', async () => {
  const app = renderApp('/comida/objetivo')
  await type(app, '2200')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
})

test('what arrives from elsewhere does not overwrite what was typed', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal()
  await type(app, '23')
  await repos.food.setGoal(TODAY, 3000)
  await new Promise((done) => setTimeout(done, 50))
  expect(await field()).toHaveValue('23')
})

test.each([['Guardar'], ['Usar sin objetivo']])('if "%s" fails it says so, without losing what was typed, and it can be retried', async (name) => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal()
  await type(app, '2300')
  const put = vi.spyOn(db.calorieGoals, 'put').mockRejectedValue(new Error('sin lugar'))
  await app.user.click(button(name))
  expect(await screen.findByRole('alert')).toHaveTextContent(FAILED)
  expect(await field()).toHaveValue('2300')
  expect(app.location()).toBe('/comida/objetivo')
  put.mockRestore()
  await app.user.click(button(name))
  await waitFor(() => expect(app.location()).toBe('/comida'))
})

test('tapping twice does not save twice', async () => {
  const app = await openGoal()
  await type(app, '2200')
  const put = vi.spyOn(db.calorieGoals, 'put')
  await app.user.dblClick(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(put).toHaveBeenCalledTimes(1)
})

/** The app gets hidden and becomes visible again at `when`. */
function awayUntil(when: Date) {
  const show = (state: DocumentVisibilityState) => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
  }
  show('hidden')
  vi.setSystemTime(when)
  show('visible')
}

/** Taps the "+" of dinner, logs and tells which day it landed on. */
async function noteDinner(app: ReturnType<typeof renderApp>) {
  await app.user.click(await screen.findByRole('link', { name: 'Agregar a cena' }))
  await app.user.type(screen.getByRole('searchbox'), 'banana')
  await app.user.click((await screen.findAllByRole('link', { name: /Banana/ }))[0])
  await screen.findByRole('textbox', { name: 'Cantidad' })
  await app.user.click(button('Anotar'))
  await waitFor(async () => expect(await db.foodEntries.count()).toBe(1))
  return (await db.foodEntries.toArray())[0].day
}

describe.each([['Guardar'], ['Usar sin objetivo']])('"%s", opened from yesterday', (name) => {
  async function leave(when?: Date) {
    await repos.food.setGoal('2026-03-01', 2000)
    const app = await openGoal(`/comida?dia=${YESTERDAY}`)
    if (when) awayUntil(when)
    await app.user.click(button(name))
    await waitFor(() => expect(app.location()).not.toBe('/comida/objetivo'))
    await act(() => new Promise<void>((done) => setTimeout(done, 50)))
    return app
  }

  test.each([
    ['40 minutos', new Date(2026, 2, 10, 12, 40), TODAY],
    ['hasta el día siguiente', new Date(2026, 2, 11, 9, 0), '2026-03-11'],
  ])('after %s hidden it goes to today, and logs there', async (_time, when, today) => {
    const app = await leave(when)
    expect(app.location()).toBe('/comida')
    expect(await noteDinner(app)).toBe(today)
  })

  test('without having been away it goes back to yesterday, without the goal screen behind', async () => {
    const app = await leave()
    expect(app.location()).toBe(`/comida?dia=${YESTERDAY}`)
    await app.back()
    expect(app.location()).toBe('/rutina')
    await app.forward()
    expect(await noteDinner(app)).toBe(YESTERDAY)
  })
})

test('if you leave while it is saving, it does not move you', async () => {
  const app = await openGoal()
  await type(app, '2200')
  let release!: () => void
  const gate = new Promise<void>((done) => {
    release = done
  })
  const real = db.calorieGoals.put.bind(db.calorieGoals)
  vi.spyOn(db.calorieGoals, 'put').mockImplementation(((row: Parameters<typeof real>[0]) => gate.then(() => real(row))) as typeof real)
  await app.user.click(button('Guardar'))
  await app.go('/rutina')
  release()
  await act(() => new Promise<void>((done) => setTimeout(done, 100)))
  expect(app.location()).toBe('/rutina')
})
