import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import { db } from '../data/db'
import { CURSOR_KEY } from '../data/sync/track'
import type { DietItem } from '../domain/types'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'
import { clearDietView } from './dietView'

/* Made-up data. */
const TODAY = '2026-03-10' // Tuesday
const BREAD: DietItem = { id: 'pan', name: 'Pan integral', foodId: 'pan-x', grams: 60, kcalPer100: 250, measure: 'g' }
const FRUIT: DietItem = { id: 'fruta', name: 'Fruta' }
const OATS: DietItem = { id: 'avena', name: 'Avena' }

beforeEach(async () => {
  await resetDb()
  localStorage.clear()
  clearDietView()
  await db.meta.put({ key: 'lastSyncAt', value: new Date(2026, 2, 10, 8).toISOString() })
  await db.meta.put({ key: CURSOR_KEY, value: '1' })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Gets past the 600 ms lock that prevents the double tap. */
const later = () => vi.setSystemTime(Date.now() + 1000)
const breakfast = () => screen.getByRole('region', { name: 'Desayuno' })
const guide = () => within(breakfast()).findByRole('button', { name: 'De tu dieta' })
const seed = (items: DietItem[] = [BREAD, FRUIT]) => repos.diet.addItems('new', 'breakfast', 'new', items)
const names = async () => [
  ...(await db.foodEntries.toArray()).map((e) => e.name),
  ...(await db.foodMarks.toArray()).map((m) => m.name),
].sort()

async function open(path = '/comida') {
  const app = renderApp(path)
  await screen.findByRole('region', { name: 'Desayuno' })
  return app
}

describe('without a diet', () => {
  test('the only difference is the link to load one', async () => {
    await open()
    expect(await screen.findByRole('link', { name: 'Cargar tu dieta' })).toHaveAttribute('href', '/comida/dieta')
    expect(screen.queryByRole('button', { name: 'De tu dieta' })).toBeNull()
    expect(screen.queryByRole('link', { name: /Pautas/ })).toBeNull()
    expect(screen.getByText('Tocá el + de una comida para anotar lo que comiste.')).toBeInTheDocument()
  })

  test('guidelines on their own open with one tap', async () => {
    await repos.diet.setNote('Agua')
    await open()
    expect(await screen.findByRole('link', { name: /Pautas de tu dieta/ })).toHaveAttribute('href', '/comida/dieta/pautas')
    expect(await screen.findByRole('link', { name: 'Cargar tu dieta' })).toBeInTheDocument()
  })
})

describe('the guide', () => {
  test('open if nothing was logged; "Anotar todo" logs the missing ones, only once', async () => {
    await seed()
    const app = await open()
    expect(await guide()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Editar tu dieta' })).toBeInTheDocument()
    expect(screen.queryByText(/Tu dieta:/)).toBeNull()
    const all = within(breakfast()).getByRole('button', { name: 'Anotar todo' })
    await app.user.dblClick(all)
    await waitFor(async () => expect(await names()).toEqual(['Fruta', 'Pan integral']))
    expect(await within(breakfast()).findAllByText('Anotado')).toHaveLength(2)
    expect(within(breakfast()).getByRole('button', { name: 'Anotar todo' })).toBeDisabled()
    expect(within(breakfast()).getByRole('button', { name: 'De tu dieta' })).toHaveAttribute('aria-expanded', 'true')
    expect(within(breakfast()).getByText('al menos 150 kcal')).toBeInTheDocument()
    expect(within(breakfast()).getByText('sin kcal')).toBeInTheDocument()
    expect(screen.getByText('1 sin calorías').closest('a')).toHaveTextContent('Al menos 150 kcal')
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  test('with several options, "Anotar opción" leaves the others alone', async () => {
    const id = await seed()
    await repos.diet.addItems(id, 'breakfast', 'new', [OATS, { id: 'leche', name: 'Leche' }])
    const app = await open()
    const [, second] = await within(breakfast()).findAllByRole('button', { name: 'Anotar opción' })
    await app.user.click(second)
    await waitFor(async () => expect(await names()).toEqual(['Avena', 'Leche']))
    expect(await screen.findByText('2 anotados sin calorías')).toBeInTheDocument()
    expect(within(breakfast()).getAllByRole('button', { name: /^Anotar (Pan integral|Fruta)$/ })).toHaveLength(2)
    expect(within(breakfast()).queryByText(/faltan/i)).toBeNull()
  })

  test('the "+" logs one; deleting it from the log brings it back', async () => {
    await seed()
    const app = await open()
    await app.user.click(await within(await screen.findByRole('region', { name: 'Desayuno' })).findByRole('button', { name: 'Anotar Fruta' }))
    expect(await screen.findByText('1 anotado sin calorías')).toBeInTheDocument()
    later()
    await app.user.click(within(breakfast()).getByRole('link', { name: /Fruta.*sin kcal/ }))
    expect(await screen.findByRole('heading', { name: 'Hoy · Desayuno' })).toBeInTheDocument()
    await app.user.click(screen.getByRole('button', { name: 'Borrar' }))
    await app.user.click(screen.getByRole('button', { name: 'Tocá otra vez para borrar' }))
    await waitFor(() => expect(app.location()).toBe('/comida'))
    expect(await within(breakfast()).findByRole('button', { name: 'Anotar Fruta' })).toBeInTheDocument()
  })

  test('closed if the meal already had something, and stays as left when navigating away and back', async () => {
    await seed()
    await repos.food.addNoted([{ day: TODAY, meal: 'breakfast', name: 'Mate', itemId: 'z' }])
    const app = await open()
    expect(await guide()).toHaveAttribute('aria-expanded', 'false')
    await app.user.click(await guide())
    await app.go('/comida/agregar?dia=2026-03-10&comida=desayuno')
    await app.go('/comida')
    expect(await guide()).toHaveAttribute('aria-expanded', 'true')
    // another section: it is computed again
    await app.go('/rutina')
    await app.go('/comida')
    expect(await guide()).toHaveAttribute('aria-expanded', 'false')
  })

  test('tapping a line without an amount lets you type what was eaten, without changing the diet', async () => {
    await seed()
    const app = await open()
    await app.user.click(await within(breakfast()).findByRole('link', { name: /^Fruta/ }))
    const field = await screen.findByRole('textbox', { name: 'Alimento' })
    await app.user.clear(field)
    await app.user.type(field, 'Banana')
    await app.user.click(screen.getByRole('button', { name: 'Anotar' }))
    await waitFor(() => expect(app.location()).toBe('/comida'))
    expect(await within(breakfast()).findByText('Anotado')).toBeInTheDocument()
    expect(await names()).toEqual(['Banana'])
    expect((await repos.diet.list())[0].meals.breakfast![0].items[1].name).toBe('Fruta')
  })

  test('tapping a line with an amount opens the planned amount and returns to Food', async () => {
    await seed()
    const app = await open()
    await app.user.click(await within(breakfast()).findByRole('link', { name: /^Pan integral/ }))
    expect(await screen.findByRole('textbox', { name: 'Cantidad' })).toHaveValue('60')
    // the food does not exist: the copy is used and it cannot be edited
    expect(screen.queryByRole('link', { name: 'Editar este alimento' })).toBeNull()
    await app.user.click(screen.getByRole('button', { name: 'Anotar' }))
    await waitFor(() => expect(app.location()).toBe('/comida'))
    expect(await names()).toEqual(['Pan integral'])
  })

  test('on an earlier day it logs to that day', async () => {
    await seed()
    const app = await open('/comida?dia=2026-03-09')
    await app.user.click(await within(breakfast()).findByRole('button', { name: 'Anotar Fruta' }))
    await waitFor(async () => expect((await db.foodMarks.toArray()).map((m) => m.day)).toEqual(['2026-03-09']))
  })

  test('with two day types you choose which one, or none', async () => {
    await seed([FRUIT])
    const second = await repos.diet.create()
    await repos.diet.addItems(second, 'breakfast', 'new', [OATS])
    await repos.diet.toggleWeekday(second, 2)
    const app = await open()
    const choose = await screen.findByRole('combobox', { name: 'Tu dieta:' })
    expect(choose).toHaveDisplayValue('Día 2')
    await app.user.selectOptions(choose, 'Mi dieta')
    expect(await within(breakfast()).findByRole('button', { name: 'Anotar Fruta' })).toBeInTheDocument()
    await app.user.selectOptions(choose, 'Ninguno hoy')
    await waitFor(() => expect(screen.queryByRole('button', { name: 'De tu dieta' })).toBeNull())
  })
})

describe('the extra height, so that logging does not move the button', () => {
  const tall = () => screen.getByRole('main').style.minHeight

  test('only with a guide open', async () => {
    await seed()
    const app = await open()
    expect(await guide()).toHaveAttribute('aria-expanded', 'true')
    expect(tall()).toBe('calc(100dvh + 120px)')
    await app.user.click(await guide())
    expect(tall()).toBe('')
  })

  test('not added without a diet', async () => {
    await open()
    await screen.findByRole('link', { name: 'Cargar tu dieta' })
    expect(tall()).toBe('')
  })
})

describe('"Tus calorías"', () => {
  test('reads entries logged without an amount', async () => {
    await repos.food.addNoted([{ day: '2026-03-09', meal: 'lunch', name: 'Fruta', itemId: 'x' }])
    renderApp('/comida/calorias')
    expect(await screen.findByRole('button', { name: /anotado, sin total de calorías/ })).toBeInTheDocument()
    expect(screen.getByTestId('point')).toBeInTheDocument()
    expect(screen.getByText('0 de 7 días con total')).toBeInTheDocument()
  })
})
