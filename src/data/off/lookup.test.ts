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

describe('order when there is a code', () => {
  test('the custom food beats everything', async () => {
    await own()
    await eaten('2026-12-28')
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'own', foodId: `ean:${CODE}` })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('what was logged a year ago answers without a lookup', async () => {
    await eaten('2025-12-28')
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'eaten', foodId: `off:${CODE}` })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('with nothing on the phone, it is looked up', async () => {
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'found', foodId: `off:${CODE}`, doubtful: false,
      option: { id: `off:${CODE}`, name: 'Galletitas', kcal: 450, measure: 'g', unitName: 'porción/porciones', unitGrams: 30 } })
  })

  test('without calories, with the name', async () => {
    fetchMock.mockImplementation(async () => answer({}))
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'noKcal', name: 'Galletitas' })
  })

  test('not there', async () => {
    fetchMock.mockImplementation(async () => reply({ result: { id: 'product_not_found' } }, 404))
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'missing' })
  })

  test('offline, what was eaten still answers', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'offline' })
    await eaten('2026-12-28')
    expect(await lookupCode(CODE, food)).toEqual({ kind: 'eaten', foodId: `off:${CODE}` })
  })

  test('saves nothing', async () => {
    const before = await everything()
    await lookupCode(CODE, food)
    expect(await everything()).toEqual(before)
  })
})
