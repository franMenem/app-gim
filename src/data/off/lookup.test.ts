import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createRepos } from '../createRepos'
import { db } from '../db'
import { lookupCode } from './lookup'

const { food } = createRepos()
const CODE = '7790000000010'
const fetchMock = vi.fn<typeof fetch>()
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const answer = (nutriments: object) =>
  reply({ product: { product_name: 'Galletitas', nutriments, serving_quantity: 30 } })

beforeEach(async () => {
  await db.delete()
  await db.open()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async () => answer({ 'energy-kcal_100g': 450 }))
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const eaten = (day: string) => food.addEntry({ day, meal: 'snack', foodId: `off:${CODE}`, name: 'Galletitas', grams: 30,
  kcalPer100: 450, measure: 'g' })
const own = () => food.saveFoodForCode({ name: 'La mía', basis: 'hundred', kcal: 400, measure: 'g' }, CODE)
const everything = async () => Promise.all(db.tables.map(async (table) => [table.name, await table.toArray()]))

describe('orden al tener un código', () => {
  test('el alimento propio gana a todo', async () => {
    await own()
    await eaten('2026-12-28')
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'own', foodId: `ean:${CODE}` })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('lo anotado hace un año responde sin consultar', async () => {
    await eaten('2025-12-28')
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'eaten', foodId: `off:${CODE}` })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('sin nada en el teléfono, se consulta', async () => {
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'found', foodId: `off:${CODE}`, doubtful: false,
      option: { id: `off:${CODE}`, name: 'Galletitas', kcal: 450, measure: 'g', unitName: 'porción/porciones', unitGrams: 30 } })
  })

  test('sin calorías, con el nombre', async () => {
    fetchMock.mockImplementation(async () => answer({}))
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'noKcal', name: 'Galletitas' })
  })

  test('no está', async () => {
    fetchMock.mockImplementation(async () => reply({ result: { id: 'product_not_found' } }, 404))
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'missing' })
  })

  test('sin señal, lo comido igual responde', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'offline' })
    await eaten('2026-12-28')
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'eaten', foodId: `off:${CODE}` })
  })

  test('no guarda nada', async () => {
    const before = await everything()
    await lookupCode(CODE, food)
    expect(await everything()).toEqual(before)
  })
})
