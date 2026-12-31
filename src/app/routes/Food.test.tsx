import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { CloudProvider } from '../../data/CloudProvider'
import { db } from '../../data/db'
import type { FoodEntry } from '../../domain/types'
import { renderScreen, repos, resetDb } from '../../test/renderScreen'
import { Food } from './Food'

const TODAY = '2026-03-10' // Tuesday
const YESTERDAY = '2026-03-09'

const show = (path = '/comida') => renderScreen(path, { '/comida': <Food /> })

function add(data: Partial<FoodEntry> & { kcal?: number } = {}) {
  const { kcal = 100, ...rest } = data
  return repos.food.addEntry({
    day: TODAY, meal: 'lunch', foodId: 'f', name: 'Guiso', grams: 100, kcalPer100: kcal, measure: 'g', ...rest,
  })
}

const card = () => screen.findByRole('link', { name: /kcal|No anotaste nada/ })
const meal = (name: string) => screen.getByRole('region', { name })

beforeEach(async () => {
  await resetDb()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 2, 10, 12, 0))
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the goal', () => {
  test.each([
    ['por debajo', 1171, '1.029 kcal te faltan', 'Comiste 1.171 de 2.200', '53'],
    ['igual', 2200, '0 kcal te faltan', 'Comiste 2.200 de 2.200', '100'],
    ['por encima', 2320, '120 kcal sobre tu objetivo', 'Comiste 2.320 de 2.200', '100'],
  ])('today with a goal, %s', async (_, kcal, headline, detail, filled) => {
    await repos.food.setGoal(TODAY, 2200)
    await add({ kcal })
    show()
    const found = await card()
    expect(found).toHaveTextContent(headline)
    expect(found).toHaveTextContent(detail)
    expect(within(found).getByRole('progressbar')).toHaveAttribute('aria-valuenow', filled)
    expect(found).toHaveAttribute('href', '/comida/objetivo')
  })

  test('today without a goal: no bar, and offers to set one', async () => {
    await add({ kcal: 1171 })
    show()
    const found = await card()
    expect(found).toHaveTextContent('1.171 kcal hoy')
    expect(found).toHaveTextContent('Todavía sin objetivo')
    expect(found).toHaveTextContent('Poner uno')
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  test('set to no goal it says only "Poner un objetivo"', async () => {
    await repos.food.setGoal(TODAY)
    show()
    expect(await card()).toHaveTextContent('Poner un objetivo')
    expect(screen.queryByText('Todavía sin objetivo')).not.toBeInTheDocument()
  })

  test('another day with a goal', async () => {
    await repos.food.setGoal(YESTERDAY, 2200)
    await add({ day: YESTERDAY, kcal: 1950 })
    show(`/comida?dia=${YESTERDAY}`)
    const found = await card()
    expect(found).toHaveTextContent('1.950 kcal')
    expect(found).toHaveTextContent('Tu objetivo era 2.200')
    expect(within(found).getByRole('progressbar')).toBeInTheDocument()
  })

  test('another day without a goal: only the total', async () => {
    await add({ day: YESTERDAY, kcal: 1950 })
    show(`/comida?dia=${YESTERDAY}`)
    const found = await card()
    expect(found).toHaveTextContent(/^1\.950 kcalVer tu objetivo$/)
    expect(screen.getByText('Ver tu objetivo')).toHaveClass('sr-only')
  })

  test.each([[undefined], [2200]])('another day with nothing logged (goal %s): "No anotaste nada", no bar', async (goal) => {
    if (goal) await repos.food.setGoal(YESTERDAY, goal)
    show(`/comida?dia=${YESTERDAY}`)
    expect(await screen.findByRole('link', { name: /No anotaste nada/ })).toHaveTextContent(/^No anotaste nadaVer tu objetivo$/)
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })
})

describe('the meals', () => {
  test('all four, in order, with total, lines that open what was logged and "+"', async () => {
    const bread = await add({ meal: 'breakfast', name: 'Pan francés', grams: 60, kcalPer100: 300 })
    await add({ meal: 'breakfast', name: 'Tomate', grams: 100, kcalPer100: 18, units: 1, unitName: 'unidad/unidades' })
    await add({ meal: 'dinner', name: 'Leche', grams: 200, kcalPer100: 60, measure: 'ml' })
    show()
    await screen.findByRole('link', { name: /Pan francés/ })

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Desayuno', 'Almuerzo', 'Merienda', 'Cena'])
    expect(meal('Desayuno')).toHaveTextContent('198 kcal')
    expect(screen.getByRole('link', { name: /Pan francés/ })).toHaveTextContent('Pan francés · 60 g180')
    expect(screen.getByRole('link', { name: /Pan francés/ })).toHaveAttribute('href', `/comida/anotado/${bread.id}`)
    expect(screen.getByRole('link', { name: /Tomate/ })).toHaveTextContent('Tomate · 1 unidad18')
    expect(screen.getByRole('link', { name: /Leche/ })).toHaveTextContent('Leche · 200 ml120')
    // the number and the unit are not split across lines
    expect(screen.getByText('60 g')).toHaveClass('whitespace-nowrap')
    expect(meal('Almuerzo')).not.toHaveTextContent('kcal')
    for (const [label, slug] of [['desayuno', 'desayuno'], ['almuerzo', 'almuerzo'], ['merienda', 'merienda'], ['cena', 'cena']]) {
      expect(screen.getByRole('link', { name: `Agregar a ${label}` })).toHaveAttribute('href', `/comida/agregar?dia=${TODAY}&comida=${slug}`)
    }
    expect(screen.queryByText(/Tocá el \+/)).not.toBeInTheDocument()
  })

  test('a meal the app does not know goes under "Otras", at the end, without "+" and counted in the total', async () => {
    await add({ kcal: 100 })
    await add({ meal: 'brunch' as FoodEntry['meal'], name: 'Tostado', kcal: 250 })
    show()
    await screen.findByRole('link', { name: /Tostado/ })
    expect(screen.getAllByRole('heading', { level: 2 }).slice(-1)[0]).toHaveTextContent('Otras')
    expect(meal('Otras')).toHaveTextContent('250 kcal')
    expect(within(meal('Otras')).queryByRole('link', { name: /Agregar/ })).not.toBeInTheDocument()
    expect(await card()).toHaveTextContent('350 kcal hoy')
  })

  test.each([
    [[10, 10], 'Proteínas: 20 g'],
    [[10, undefined], 'Proteínas: al menos 10 g'],
  ])('proteins %j', async (proteins, text) => {
    for (const proteinPer100 of proteins) await add({ proteinPer100 })
    show()
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  test('without any protein data there is no line', async () => {
    await add()
    show()
    await screen.findByRole('link', { name: /Guiso/ })
    expect(screen.queryByText(/Proteínas/)).not.toBeInTheDocument()
  })

  test('an empty day explains how to log', async () => {
    show()
    expect(await screen.findByText('Tocá el + de una comida para anotar lo que comiste.')).toBeInTheDocument()
  })
})

describe('the day in the URL', () => {
  test('the arrows change the day; the forward one is disabled on today and today goes without dia', async () => {
    const { user } = show()
    const next = () => screen.getByRole('button', { name: 'Día siguiente' })
    const previous = () => screen.getByRole('button', { name: 'Día anterior' })
    expect(screen.getByText('Hoy')).toHaveAttribute('aria-live', 'polite')
    expect(next()).toBeDisabled()

    await user.click(previous())
    expect(screen.getByText('Ayer')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agregar a cena' })).toHaveAttribute('href', `/comida/agregar?dia=${YESTERDAY}&comida=cena`)
    await user.click(previous())
    expect(screen.getByText('dom 8 mar')).toBeInTheDocument()
    await user.click(next())
    await user.click(next())
    expect(screen.getByText('Hoy')).toBeInTheDocument()
    expect(next()).toBeDisabled()
  })

  test.each(['cualquiera', '2026-02-30', '2026-03-11', TODAY])('dia=%s is today', async (day) => {
    show(`/comida?dia=${day}`)
    expect(screen.getByText('Hoy')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Día siguiente' })).toBeDisabled()
    expect(screen.getByRole('link', { name: 'Agregar a cena' })).toHaveAttribute('href', `/comida/agregar?dia=${TODAY}&comida=cena`)
  })

  test('the link to "Tus calorías"', () => {
    show()
    expect(screen.getByRole('link', { name: 'Ver tus calorías por día' })).toHaveAttribute('href', '/comida/calorias')
  })

  test('at midnight it moves to the new day without touching anything', async () => {
    vi.setSystemTime(new Date(2026, 2, 10, 23, 59, 59, 700))
    await add({ name: 'Guiso' })
    show()
    await screen.findByRole('link', { name: /Guiso/ })
    vi.setSystemTime(new Date(2026, 2, 11, 0, 0, 1))
    await screen.findByText('Tocá el + de una comida para anotar lo que comiste.', undefined, { timeout: 2000 })
    expect(screen.getByRole('link', { name: 'Agregar a cena' })).toHaveAttribute('href', '/comida/agregar?dia=2026-03-11&comida=cena')
  })
})

describe('while it is unknown', () => {
  const account = { id: 'a1', username: 'ana', isOwner: false }
  const showConnected = () =>
    renderScreen('/comida', { '/comida': <CloudProvider db={db} account={account}><Food /></CloudProvider> })
  const FAILED = 'Todavía no pudimos traer los datos de tu cuenta.'
  const CLAIMS = /Todavía sin objetivo|No anotaste nada|Tocá el \+/

  test('while reading it claims nothing', () => {
    showConnected()
    expect(screen.getByText('Cargando…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText(CLAIMS)).not.toBeInTheDocument()
  })

  test('waiting for the first sync: "Trayendo tus datos…", and you can log', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    showConnected()
    expect(await screen.findByText('Trayendo tus datos…')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByText(CLAIMS)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agregar a cena' })).toBeInTheDocument()
  })

  test('while waiting, it does not hide a goal already saved here', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    await repos.food.setGoal(TODAY, 2200)
    showConnected()
    expect(await card()).toHaveTextContent('2.200 kcal te faltan')
    expect(screen.getByText('Trayendo tus datos…')).toBeInTheDocument()
    expect(screen.queryByText(CLAIMS)).not.toBeInTheDocument()
  })

  test('if it failed, the notice shows with the way to Account, and you can log', async () => {
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    showConnected()
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver Cuenta' })).toHaveAttribute('href', '/cuenta')
    expect(screen.getByRole('link', { name: 'Agregar a cena' })).toBeInTheDocument()
  })

  test('with something logged there is no waiting and no notice', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(0)
    await add({ day: YESTERDAY })
    await db.meta.put({ key: 'syncProblem', value: 'offline' })
    showConnected()
    expect(await card()).toHaveTextContent('0 kcal hoy')
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument()
    expect(screen.queryByText('Trayendo tus datos…')).not.toBeInTheDocument()
  })
})
