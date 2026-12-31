import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, screen, within } from '@testing-library/react'
import { db } from '../data/db'
import { renderApp } from '../test/renderApp'
import { repos, resetDb } from '../test/renderScreen'

/* "Tus calorías": what it shows. The calculations are tested in the domain. */

const TODAY = '2026-03-10' // Tuesday
const EMPTY = 'Cuando anotes lo que comés, acá vas a ver cómo viene.'
const NO_AVERAGE = 'Todavía no hay días para promediar.'

const ate = (day: string, kcal: number) =>
  repos.food.addEntry({ day, meal: 'lunch', foodId: 'f', name: 'Guiso', grams: kcal, kcalPer100: 100, measure: 'g' })

const list = () => screen.findByRole('list', { name: /por día/ })
const items = async () => within(await list()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))
const bar = (name: RegExp) => screen.getByRole('button', { name })
// there is another `status` in the app (the update banner's)
const detail = () => within(screen.getByRole('main')).getByRole('status')
const heights = () => screen.getAllByTestId('bar').map((b) => b.style.height)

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

test('opens from the day icon and goes back to that day without adding history entries', async () => {
  const app = renderApp('/rutina')
  await app.go('/comida?dia=2026-03-09')
  await app.user.click(screen.getByRole('link', { name: 'Ver tus calorías por día' }))
  expect(app.location()).toBe('/comida/calorias')
  expect(screen.getByRole('heading', { level: 1, name: 'Tus calorías' })).toBeInTheDocument()
  expect(screen.queryByRole('navigation', { name: 'Secciones' })).not.toBeInTheDocument()
  await app.user.click(screen.getByRole('link', { name: 'Volver a Comida' }))
  expect(app.location()).toBe('/comida?dia=2026-03-09')
  await app.back()
  expect(app.location()).toBe('/rutina')
})

test('while reading it says "Cargando…", not that there is nothing', async () => {
  renderApp('/comida/calorias')
  expect(screen.getByText('Cargando…')).toBeInTheDocument()
  expect(screen.queryByText(EMPTY)).not.toBeInTheDocument()
  expect(screen.queryByText(NO_AVERAGE)).not.toBeInTheDocument()
  expect(await screen.findByText(EMPTY)).toBeInTheDocument()
})

test('with nothing logged: the message in both periods, without bars or reference', async () => {
  await repos.food.setGoal('2026-03-01', 2200)
  const { user } = renderApp('/comida/calorias')
  expect(await screen.findByText(EMPTY)).toBeInTheDocument()
  expect(screen.getByText(NO_AVERAGE)).toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
  expect(screen.queryByText(/Objetivo/)).not.toBeInTheDocument()
  const source = screen.getByText(/Valores de USDA FoodData Central\./)
  expect(source).toHaveTextContent('Valores de USDA FoodData Central. Los de productos escaneados, de Open Food Facts.')
  expect(screen.getByRole('link', { name: 'Open Food Facts' })).toHaveAttribute('href', 'https://world.openfoodfacts.org')
  await user.click(screen.getByRole('button', { name: '3 meses' }))
  expect(screen.getByText(EMPTY)).toBeInTheDocument()
})

test('"2 semanas": the whole list, the days not logged, the goal and the average', async () => {
  await repos.food.setGoal('2026-03-01', 2200)
  await ate('2026-03-07', 2000)
  await ate('2026-03-09', 1500)
  await ate(TODAY, 9000)
  renderApp('/comida/calorias')
  const read = await items()
  expect(read).toHaveLength(14)
  expect(read[0]).toBe('mié 25 feb: sin anotar')
  expect(read.slice(-4)).toEqual([
    'sáb 7 mar: 2.000 kcal, objetivo 2.200',
    'dom 8 mar: sin anotar, objetivo 2.200',
    'lun 9 mar: 1.500 kcal, objetivo 2.200',
    'mar 10 mar: 9.000 kcal, objetivo 2.200',
  ])
  expect(screen.getByRole('button', { name: '2 semanas' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('Objetivo: 2.200')).toBeInTheDocument()
  expect(screen.getByText('1.750')).toBeInTheDocument()
  expect(screen.getByText('kcal de promedio en los últimos 7 días')).toBeInTheDocument()
  expect(screen.getByText('2 de 7 días anotados')).toBeInTheDocument()
  expect(screen.getByText('Los días sin anotar no cuentan en el promedio. Hoy tampoco, hasta que termine.')).toBeInTheDocument()
  // the scale starts at 0 and reaches the highest day; only logged days have a bar
  expect(heights()).toEqual([`${(2000 / 9000) * 100}%`, `${(1500 / 9000) * 100}%`, '100%'])
})

test('the scale includes the goal even if nothing reaches it', async () => {
  await repos.food.setGoal('2026-03-01', 2000)
  await ate('2026-03-09', 500)
  renderApp('/comida/calorias')
  await list()
  expect(heights()).toEqual(['25%'])
})

test('without a goal there is no reference; if it changed, it says "Tu objetivo"', async () => {
  await ate('2026-03-09', 500)
  const first = renderApp('/comida/calorias')
  await list()
  expect(screen.queryByText(/bjetivo/)).not.toBeInTheDocument()
  first.unmount()
  await repos.food.setGoal('2026-03-01', 2000)
  await repos.food.setGoal('2026-03-05', 2500)
  renderApp('/comida/calorias')
  expect(await screen.findByText('Tu objetivo')).toBeInTheDocument()
  expect((await items()).slice(-1)[0]).toBe('mar 10 mar: sin anotar, objetivo 2.500')
})

describe('tapping a bar', () => {
  test('shows the date and the calories, announces it, and another tap removes it', async () => {
    await ate('2026-03-07', 2000)
    const { user } = renderApp('/comida/calorias')
    await list()
    const status = detail()
    expect(status).toHaveTextContent('')
    await user.click(bar(/sáb 7 mar/))
    expect(status).toHaveTextContent('sáb 7 mar: 2.000 kcal')
    expect(bar(/sáb 7 mar/)).toHaveAttribute('aria-pressed', 'true')
    await user.click(bar(/dom 8 mar/))
    expect(status).toHaveTextContent('dom 8 mar: sin anotar')
    await user.click(bar(/dom 8 mar/))
    expect(status).toHaveTextContent('')
    expect(detail()).toBe(status)
  })

  test('changing the period releases the chosen bar', async () => {
    await ate('2026-03-02', 2000)
    const { user } = renderApp('/comida/calorias')
    await list()
    await user.click(bar(/lun 2 mar/))
    await user.click(screen.getByRole('button', { name: '3 meses' }))
    expect(detail()).toHaveTextContent('')
    await user.click(bar(/Semana del 2 mar/))
    expect(detail()).toHaveTextContent('Semana del 2 mar: 2.000 kcal por día')
  })
})

test('"3 meses": 13 weeks with the average of the logged days, without today', async () => {
  await ate('2026-03-02', 2000)
  await ate('2026-03-04', 1000)
  await ate(TODAY, 5000)
  const { user } = renderApp('/comida/calorias')
  await list()
  await user.click(screen.getByRole('button', { name: '3 meses' }))
  const read = await items()
  expect(read).toHaveLength(13)
  expect(screen.getByRole('list', { name: 'Promedio por día, semana a semana' })).toBeInTheDocument()
  expect(read[0]).toBe('Semana del 15 dic: sin anotar')
  expect(read.slice(-2)).toEqual(['Semana del 2 mar: 1.500 kcal por día', 'Semana del 9 mar: sin anotar'])
})

test('the first logged day: there is a bar in "2 semanas" and not yet in "3 meses"', async () => {
  await ate(TODAY, 700)
  const { user } = renderApp('/comida/calorias')
  await list()
  expect(screen.getByText(NO_AVERAGE)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '3 meses' }))
  expect(screen.getByText(EMPTY)).toBeInTheDocument()
  expect(screen.queryByRole('list')).not.toBeInTheDocument()
})

test('past midnight it is recalculated', async () => {
  vi.setSystemTime(new Date(2026, 2, 10, 23, 59))
  await ate(TODAY, 700)
  renderApp('/comida/calorias')
  expect(await screen.findByText(NO_AVERAGE)).toBeInTheDocument()
  vi.setSystemTime(new Date(2026, 2, 11, 0, 1))
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  expect(await screen.findByText('1 de 7 días anotados')).toBeInTheDocument()
  expect((await items()).slice(-1)[0]).toBe('mié 11 mar: sin anotar')
})

test('at midnight the chosen bar stays chosen, without going back to "Cargando…"', async () => {
  vi.setSystemTime(new Date(2026, 2, 10, 23, 59))
  await ate('2026-03-07', 2000)
  const { user } = renderApp('/comida/calorias')
  await list()
  await user.click(bar(/sáb 7 mar/))
  await ate('2026-03-11', 800) // for the day that is starting
  vi.setSystemTime(new Date(2026, 2, 11, 0, 1))
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'mié 11 mar: 800 kcal' })).toBeInTheDocument()
  expect(bar(/sáb 7 mar/)).toHaveAttribute('aria-pressed', 'true')
  expect(detail()).toHaveTextContent('sáb 7 mar: 2.000 kcal')
})

test('the goal line: one segment, the gap and another segment', async () => {
  // columns 0 to 13: from 25 Feb to 10 Mar
  await repos.food.setGoal('2026-02-27', 2000)
  await repos.food.setGoal('2026-03-02')
  await repos.food.setGoal('2026-03-06', 2500)
  await ate('2026-03-09', 500)
  renderApp('/comida/calorias')
  await list()
  const lines = [...screen.getByRole('figure').querySelectorAll('line')]
  const spans = lines.map((line) => ['x1', 'x2', 'y1'].map((name) => Math.round(parseFloat(line.getAttribute(name)!))))
  // [from, to, height] in %: columns 2 to 4 with 2,000 and 9 to 13 with 2,500, on a scale of 2,500
  expect(spans).toEqual([[14, 36, 20], [64, 100, 0]])
})

test('the same goal after the gap makes two segments: the line does not cross the days without a goal', async () => {
  await repos.food.setGoal('2026-02-27', 2000)
  await repos.food.setGoal('2026-03-02')
  await repos.food.setGoal('2026-03-06', 2000)
  await ate('2026-03-09', 500)
  renderApp('/comida/calorias')
  await list()
  const lines = [...screen.getByRole('figure').querySelectorAll('line')]
  const spans = lines.map((line) => ['x1', 'x2'].map((name) => Math.round(parseFloat(line.getAttribute(name)!))))
  expect(spans).toEqual([[14, 36], [64, 100]])
})

describe('with entries without calories', () => {
  const written = (day: string) => repos.food.addNoted([{ day, meal: 'lunch', name: 'Fruta', itemId: 'i1' }])
  const FOOT = 'Los días sin anotar o con algo sin calorías no cuentan en el promedio. Hoy tampoco, hasta que termine.'

  test('with no totals at all the chart shows, with a dot, and each day says its own', async () => {
    await written('2026-03-09')
    const { user } = renderApp('/comida/calorias')
    await list()
    expect(screen.getAllByTestId('point')).toHaveLength(1)
    expect(screen.queryByTestId('bar')).not.toBeInTheDocument()
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument()
    await user.click(bar(/^lun 9 mar/))
    expect(detail()).toHaveTextContent('lun 9 mar: anotado, sin total de calorías')
    expect(screen.getByText('0 de 7 días con total')).toBeInTheDocument()
    expect(screen.getByText(FOOT)).toBeInTheDocument()
  })

  test('the average counts only the days with a total', async () => {
    await ate('2026-03-08', 2000)
    await ate('2026-03-09', 500)
    await written('2026-03-09')
    renderApp('/comida/calorias')
    await list()
    expect(screen.getByText('1 de 7 días con total')).toBeInTheDocument()
    expect(heights()).toHaveLength(1)
  })
})
