import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import { db } from '../data/db'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* Poner el objetivo. Con la app entera: importa dónde queda "atrás". */

const TODAY = '2026-03-10' // martes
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

/** Abre Rutina, el día y, tocando la tarjeta, el objetivo. */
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

test('la primera vez: vacío, sin número propuesto, y − y + apagados', async () => {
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

test.each(['', '1199', '6001', '2200,5', 'mucho'])('"%s" no se guarda', async (text) => {
  const app = await openGoal()
  await type(app, text)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await app.user.click(button('Guardar'))
  expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
  expect(await field()).toHaveAttribute('aria-invalid', 'true')
  expect(await field()).toHaveAccessibleDescription(ERROR)
  expect(await field()).toHaveValue(text)
  expect(app.location()).toBe('/comida/objetivo')
  expect(await goals()).toEqual([])
  await app.user.type(await field(), '0')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test.each([['1200', 1200], ['6000', 6000], ['2.200', 2200], ['2200', 2200]])('"%s" se guarda y vuelve al día', async (text, kcal) => {
  const app = await openGoal()
  await type(app, text)
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: TODAY, kcal }])
  await app.back() // no al objetivo
  expect(app.location()).toBe('/rutina')
})

test('− y + mueven de a 50 sin pasar de los límites', async () => {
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

test('después trae el vigente; otro número vale desde hoy y los días anteriores quedan igual', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal()
  expect(await field()).toHaveValue('2.000')
  await type(app, '2200')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: '2026-03-01', kcal: 2000 }, { day: TODAY, kcal: 2200 }])
  expect(await screen.findByText('Comiste 0 de 2.200')).toBeInTheDocument()
})

test('dos cambios el mismo día dejan solo el último', async () => {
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

test('usar sin objetivo: desde hoy no hay, y el día ofrece "Poner un objetivo"', async () => {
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

test('abierto desde otro día: vale desde hoy y vuelve a ese día', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal(`/comida?dia=${YESTERDAY}`)
  await type(app, '2200')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe(`/comida?dia=${YESTERDAY}`))
  expect((await goals())[1]).toEqual({ day: TODAY, kcal: 2200 })
  await app.back()
  expect(app.location()).toBe('/rutina')
})

test('pasada la medianoche: vale desde el día en que se guarda y se ve el hoy nuevo', async () => {
  vi.setSystemTime(new Date(2026, 2, 10, 23, 59))
  const app = await openGoal()
  await type(app, '2200')
  vi.setSystemTime(new Date(2026, 2, 11, 0, 5))
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(await goals()).toEqual([{ day: '2026-03-11', kcal: 2200 }])
})

test('abierto a mano, al guardar va al día', async () => {
  const app = renderApp('/comida/objetivo')
  await type(app, '2200')
  await app.user.click(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
})

test('lo que llega de otro lado no pisa lo escrito', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  const app = await openGoal()
  await type(app, '23')
  await repos.food.setGoal(TODAY, 3000)
  await new Promise((done) => setTimeout(done, 50))
  expect(await field()).toHaveValue('23')
})

test.each([['Guardar'], ['Usar sin objetivo']])('si falla "%s" lo dice, sin perder lo escrito, y se puede volver a probar', async (name) => {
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

test('tocar dos veces no guarda dos veces', async () => {
  const app = await openGoal()
  await type(app, '2200')
  const put = vi.spyOn(db.calorieGoals, 'put')
  await app.user.dblClick(button('Guardar'))
  await waitFor(() => expect(app.location()).toBe('/comida'))
  expect(put).toHaveBeenCalledTimes(1)
})
