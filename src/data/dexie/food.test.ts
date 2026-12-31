import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createRepos } from '../createRepos'
import { db } from '../db'
import type { EntryData } from '../../domain/food/amount'
import type { CustomFoodData } from '../../domain/food/customFood'

const { food } = createRepos()

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.useRealTimers())

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

const RICE: EntryData = { foodId: 'arroz', name: 'Arroz', grams: 150, kcalPer100: 130, proteinPer100: 2.5, measure: 'g' }
const EGGS: EntryData = { foodId: 'huevo', name: 'Huevo', grams: 100, kcalPer100: 150, units: 2, unitName: 'unidad/unidades', measure: 'g' }
const BAR: CustomFoodData = { name: 'Barrita', basis: 'portion', kcal: 132, protein: 10, portionGrams: 30, measure: 'g' }

const add = (day: string, data: EntryData = RICE) => food.addEntry({ ...data, day, meal: 'lunch' })
const notes = async () => (await db.outbox.toArray()).map(o => [o.key, o.op, o.updatedAt]).sort()

describe('entries', () => {
  test('addEntry saves the copy with id and dates, and records it for upload', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    const saved = await add('2026-12-28')
    expect(saved).toEqual({
      ...RICE, day: '2026-12-28', meal: 'lunch', id: saved.id,
      createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T15:00:00.000Z',
    })
    expect(await food.entry(saved.id)).toEqual(saved)
    expect(await notes()).toEqual([[`foodEntries:${saved.id}`, 'put', saved.updatedAt]])
  })

  test('entry of something that is not there is undefined', async () => {
    expect(await food.entry('no-existe')).toBeUndefined()
  })

  test('entriesForDay and entriesBetween read by day, with both ends included', async () => {
    for (const day of ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']) await add(day)
    const days = async (rows: Promise<Array<{ day: string }>>) => (await rows).map(r => r.day).sort()
    expect(await days(food.entriesForDay('2026-12-26'))).toEqual(['2026-12-26'])
    expect(await days(food.entriesBetween('2026-12-26', '2026-12-27'))).toEqual(['2026-12-26', '2026-12-27'])
    expect(await food.entriesForDay('2026-12-01')).toEqual([])
  })

  test('recentEntries returns the last 90 days counting today', async () => {
    await add('2026-09-29') // the 91st day back
    await add('2026-09-30') // the 90th day
    await add('2026-12-28')
    expect((await food.recentEntries('2026-12-28')).map(e => e.day).sort()).toEqual(['2026-09-30', '2026-12-28'])
  })

  test('hasEntries says whether something is logged', async () => {
    expect(await food.hasEntries()).toBe(false)
    const saved = await add('2026-12-28')
    expect(await food.hasEntries()).toBe(true)
    await food.removeEntry(saved.id)
    expect(await food.hasEntries()).toBe(false)
  })

  test('updateEntry keeps id, day, meal and createdAt, and removes the optional fields that no longer apply', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    const saved = await add('2026-12-26', { ...EGGS, proteinPer100: 12 })
    freezeAt('2026-12-28T16:00:00.000Z')
    await db.outbox.clear()
    // even if a whole entry reaches it, it does not move day or meal
    const data = { ...RICE, proteinPer100: undefined, day: '2026-01-01', meal: 'dinner' } as EntryData
    delete data.proteinPer100
    await food.updateEntry(saved.id, data)
    const row = await food.entry(saved.id)
    expect(row).toStrictEqual({
      foodId: 'arroz', name: 'Arroz', grams: 150, kcalPer100: 130, measure: 'g', id: saved.id,
      day: '2026-12-26', meal: 'lunch', createdAt: saved.createdAt, updatedAt: '2026-12-28T16:00:00.000Z',
    })
    expect(await notes()).toEqual([[`foodEntries:${saved.id}`, 'put', '2026-12-28T16:00:00.000Z']])
  })

  test('updateEntry of something that is no longer there fails and records nothing', async () => {
    await expect(food.updateEntry('no-existe', RICE)).rejects.toThrow('La anotación no existe')
    expect(await db.foodEntries.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  test('removeEntry deletes and records the deletion; what is not there is not recorded', async () => {
    const saved = await add('2026-12-28')
    await food.removeEntry(saved.id)
    expect(await db.foodEntries.count()).toBe(0)
    expect((await db.outbox.toArray()).map(o => [o.key, o.op])).toEqual([[`foodEntries:${saved.id}`, 'delete']])
    expect((await db.outbox.toArray())[0].updatedAt > saved.updatedAt).toBe(true)
    await db.outbox.clear()
    await food.removeEntry('no-existe')
    expect(await db.outbox.count()).toBe(0)
  })

  test('if it cannot be recorded for upload, it is not saved either', async () => {
    const fail = () => { throw new Error('sin lugar') }
    db.outbox.hook('creating', fail)
    try {
      await expect(add('2026-12-28')).rejects.toThrow()
      expect(await db.foodEntries.count()).toBe(0)
    } finally {
      db.outbox.hook('creating').unsubscribe(fail)
    }
  })
})

describe('custom foods', () => {
  test('saveCustomFood without id creates; with id replaces keeping createdAt', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    const saved = await food.saveCustomFood(BAR)
    expect(saved).toEqual({ ...BAR, id: saved.id, createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T15:00:00.000Z' })
    expect(await food.customFood(saved.id)).toEqual(saved)
    expect(await notes()).toEqual([[`customFoods:${saved.id}`, 'put', saved.updatedAt]])

    freezeAt('2026-12-28T16:00:00.000Z')
    const next: CustomFoodData = { name: 'Barra', basis: 'hundred', kcal: 400, measure: 'g' }
    const changed = await food.saveCustomFood(next, saved.id)
    expect(changed).toStrictEqual({ ...next, id: saved.id, createdAt: saved.createdAt, updatedAt: '2026-12-28T16:00:00.000Z' })
    expect(await food.customFoods()).toStrictEqual([changed])
    expect(await notes()).toEqual([[`customFoods:${saved.id}`, 'put', changed.updatedAt]])
  })

  test('saveCustomFood of one that is no longer there fails: it does not revive it', async () => {
    await expect(food.saveCustomFood(BAR, 'borrado')).rejects.toThrow('El alimento no existe')
    expect(await db.customFoods.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  test('removeCustomFood deletes and records; what was logged with that food stays as it is', async () => {
    const saved = await food.saveCustomFood(BAR)
    const entry = await add('2026-12-28', { ...RICE, foodId: saved.id, name: saved.name })
    await db.outbox.clear()
    await food.removeCustomFood(saved.id)
    expect(await food.customFoods()).toEqual([])
    expect((await db.outbox.toArray()).map(o => [o.key, o.op])).toEqual([[`customFoods:${saved.id}`, 'delete']])
    expect(await food.entry(entry.id)).toEqual(entry)
    await db.outbox.clear()
    await food.removeCustomFood('no-existe')
    expect(await db.outbox.count()).toBe(0)
  })
})

describe('by barcode', () => {
  const ID = 'ean:96385074'

  test('entriesOf returns those of any date and only those ids', async () => {
    const off = { ...RICE, foodId: 'off:96385074' }
    await add('2025-01-01', off)
    await add('2026-12-28', off)
    await add('2026-12-28')
    expect((await food.entriesOf(['off:96385074'])).map(e => e.day).sort()).toEqual(['2025-01-01', '2026-12-28'])
    expect(await food.entriesOf([])).toEqual([])
  })

  test("saveFoodForCode creates the code's food, records it for upload, and the second time replaces it", async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    const saved = await food.saveFoodForCode(BAR, '96385074')
    expect(saved).toEqual({ ...BAR, id: ID, createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T15:00:00.000Z' })
    expect(await food.customFood(ID)).toEqual(saved)
    expect(await notes()).toEqual([[`customFoods:${ID}`, 'put', saved.updatedAt]])

    freezeAt('2026-12-28T16:00:00.000Z')
    const next: CustomFoodData = { name: 'Barra', basis: 'hundred', kcal: 400, measure: 'g' }
    const changed = await food.saveFoodForCode(next, '96385074')
    expect(changed).toStrictEqual({ ...next, id: ID, createdAt: saved.createdAt, updatedAt: '2026-12-28T16:00:00.000Z' })
    expect(await food.customFoods()).toStrictEqual([changed])
    expect(await notes()).toEqual([[`customFoods:${ID}`, 'put', changed.updatedAt]])
  })

  test('after deleting it, saveFoodForCode creates it again', async () => {
    await food.saveFoodForCode(BAR, '96385074')
    await food.removeCustomFood(ID)
    const again = await food.saveFoodForCode(BAR, '96385074')
    expect(await food.customFoods()).toEqual([again])
    expect(await notes()).toEqual([[`customFoods:${ID}`, 'put', again.updatedAt]])
  })

  test('if it cannot be recorded for upload, saveFoodForCode does not save either', async () => {
    const fail = () => { throw new Error('sin lugar') }
    db.outbox.hook('creating', fail)
    try {
      await expect(food.saveFoodForCode(BAR, '96385074')).rejects.toThrow()
      expect(await db.customFoods.count()).toBe(0)
    } finally {
      db.outbox.hook('creating').unsubscribe(fail)
    }
  })
})

describe('goals', () => {
  test('setGoal uses the day as id and the same day is overwritten keeping createdAt', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    await food.setGoal('2026-12-28', 2200)
    expect(await food.goals()).toStrictEqual([{
      id: '2026-12-28', day: '2026-12-28', kcal: 2200, createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T15:00:00.000Z',
    }])
    freezeAt('2026-12-28T16:00:00.000Z')
    await food.setGoal('2026-12-28') // no goal: the row goes without the key
    expect(await food.goals()).toStrictEqual([{
      id: '2026-12-28', day: '2026-12-28', createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T16:00:00.000Z',
    }])
    expect(await notes()).toEqual([['calorieGoals:2026-12-28', 'put', '2026-12-28T16:00:00.000Z']])
  })

  test('each day has its own', async () => {
    await food.setGoal('2026-12-27', 2000)
    await food.setGoal('2026-12-28', 2200)
    expect((await food.goals()).map(g => g.kcal).sort()).toEqual([2000, 2200])
    expect(await db.outbox.count()).toBe(2)
  })
})
