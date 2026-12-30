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

describe('anotaciones', () => {
  test('addEntry guarda la copia con id y fechas, y la anota para subir', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    const saved = await add('2026-12-28')
    expect(saved).toEqual({
      ...RICE, day: '2026-12-28', meal: 'lunch', id: saved.id,
      createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T15:00:00.000Z',
    })
    expect(await food.entry(saved.id)).toEqual(saved)
    expect(await notes()).toEqual([[`foodEntries:${saved.id}`, 'put', saved.updatedAt]])
  })

  test('entry de algo que no está es undefined', async () => {
    expect(await food.entry('no-existe')).toBeUndefined()
  })

  test('entriesForDay y entriesBetween leen por día, con los dos extremos incluidos', async () => {
    for (const day of ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28']) await add(day)
    const days = async (rows: Promise<Array<{ day: string }>>) => (await rows).map(r => r.day).sort()
    expect(await days(food.entriesForDay('2026-12-26'))).toEqual(['2026-12-26'])
    expect(await days(food.entriesBetween('2026-12-26', '2026-12-27'))).toEqual(['2026-12-26', '2026-12-27'])
    expect(await food.entriesForDay('2026-12-01')).toEqual([])
  })

  test('recentEntries trae los últimos 90 días contando hoy', async () => {
    await add('2026-09-29') // el día 91 hacia atrás
    await add('2026-09-30') // el día 90
    await add('2026-12-28')
    expect((await food.recentEntries('2026-12-28')).map(e => e.day).sort()).toEqual(['2026-09-30', '2026-12-28'])
  })

  test('hasEntries dice si hay algo anotado', async () => {
    expect(await food.hasEntries()).toBe(false)
    const saved = await add('2026-12-28')
    expect(await food.hasEntries()).toBe(true)
    await food.removeEntry(saved.id)
    expect(await food.hasEntries()).toBe(false)
  })

  test('updateEntry conserva id, día, comida y createdAt, y quita los opcionales que ya no van', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    const saved = await add('2026-12-26', { ...EGGS, proteinPer100: 12 })
    freezeAt('2026-12-28T16:00:00.000Z')
    await db.outbox.clear()
    // aunque le llegue una anotación entera, no se mueve de día ni de comida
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

  test('updateEntry de algo que ya no está falla y no anota nada', async () => {
    await expect(food.updateEntry('no-existe', RICE)).rejects.toThrow('La anotación no existe')
    expect(await db.foodEntries.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  test('removeEntry borra y anota el borrado; lo que no está no se anota', async () => {
    const saved = await add('2026-12-28')
    await food.removeEntry(saved.id)
    expect(await db.foodEntries.count()).toBe(0)
    expect((await db.outbox.toArray()).map(o => [o.key, o.op])).toEqual([[`foodEntries:${saved.id}`, 'delete']])
    expect((await db.outbox.toArray())[0].updatedAt > saved.updatedAt).toBe(true)
    await db.outbox.clear()
    await food.removeEntry('no-existe')
    expect(await db.outbox.count()).toBe(0)
  })

  test('si no se puede anotar para subir, tampoco queda guardado', async () => {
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

describe('alimentos propios', () => {
  test('saveCustomFood sin id crea; con id reemplaza conservando createdAt', async () => {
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

  test('saveCustomFood de uno que ya no está falla: no lo revive', async () => {
    await expect(food.saveCustomFood(BAR, 'borrado')).rejects.toThrow('El alimento no existe')
    expect(await db.customFoods.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  test('removeCustomFood borra y anota; lo anotado con ese alimento queda igual', async () => {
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

describe('por código de barras', () => {
  const ID = 'ean:96385074'

  test('entriesOf trae las de cualquier fecha y solo esos ids', async () => {
    const off = { ...RICE, foodId: 'off:96385074' }
    await add('2025-01-01', off)
    await add('2026-12-28', off)
    await add('2026-12-28')
    expect((await food.entriesOf(['off:96385074'])).map(e => e.day).sort()).toEqual(['2025-01-01', '2026-12-28'])
    expect(await food.entriesOf([])).toEqual([])
  })

  test('saveFoodForCode crea el alimento del código, lo anota para subir, y la segunda vez lo reemplaza', async () => {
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

  test('después de borrarlo, saveFoodForCode lo vuelve a crear', async () => {
    await food.saveFoodForCode(BAR, '96385074')
    await food.removeCustomFood(ID)
    const again = await food.saveFoodForCode(BAR, '96385074')
    expect(await food.customFoods()).toEqual([again])
    expect(await notes()).toEqual([[`customFoods:${ID}`, 'put', again.updatedAt]])
  })

  test('si no se puede anotar para subir, saveFoodForCode tampoco guarda', async () => {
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

describe('objetivos', () => {
  test('setGoal usa el día como id y el mismo día se pisa conservando createdAt', async () => {
    freezeAt('2026-12-28T15:00:00.000Z')
    await food.setGoal('2026-12-28', 2200)
    expect(await food.goals()).toStrictEqual([{
      id: '2026-12-28', day: '2026-12-28', kcal: 2200, createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T15:00:00.000Z',
    }])
    freezeAt('2026-12-28T16:00:00.000Z')
    await food.setGoal('2026-12-28') // sin objetivo: la fila va sin la clave
    expect(await food.goals()).toStrictEqual([{
      id: '2026-12-28', day: '2026-12-28', createdAt: '2026-12-28T15:00:00.000Z', updatedAt: '2026-12-28T16:00:00.000Z',
    }])
    expect(await notes()).toEqual([['calorieGoals:2026-12-28', 'put', '2026-12-28T16:00:00.000Z']])
  })

  test('cada día tiene el suyo', async () => {
    await food.setGoal('2026-12-27', 2000)
    await food.setGoal('2026-12-28', 2200)
    expect((await food.goals()).map(g => g.kcal).sort()).toEqual([2000, 2200])
    expect(await db.outbox.count()).toBe(2)
  })
})
