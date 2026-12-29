import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createRepos } from '../createRepos'
import { db } from '../db'
import { createFakeServer } from '../sync/fakeServer'
import { syncNow } from '../sync/engine'
import { clearDevice, connect, createDevice } from '../sync/testDevices'
import { DIET_FULL, DIET_GONE, OPTION_GONE } from '../../domain/food/diet'
import type { DietItem } from '../../domain/types'

/* Datos inventados. */
const { diet, food } = createRepos()

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const written = (id: string, name = 'Fruta'): DietItem => ({ id, name })
const day = async (id: string) => (await diet.get(id))!
const optionsOf = async (id: string) => (await day(id)).meals.lunch ?? []
const stamps = async () => Object.fromEntries((await db.dietDays.toArray()).map((d) => [d.id, d.updatedAt]))
const queued = async () => (await db.outbox.toArray()).map((o) => `${o.key} ${o.op} ${o.token}`).sort()

/** Una dieta con dos renglones en una opción del almuerzo. */
async function one(): Promise<{ id: string; option: string }> {
  const id = await diet.addItems('new', 'lunch', 'new', [written('a'), written('b', 'Pan')])
  return { id, option: (await optionsOf(id))[0].id }
}

describe('cargar', () => {
  test('con "new" crea "Mi dieta" y la anota para subir', async () => {
    const { id, option } = await one()
    expect(await diet.list()).toMatchObject([{ id, name: 'Mi dieta', position: 0, weekdays: [],
      meals: { lunch: [{ id: option, items: [{ id: 'a' }, { id: 'b' }] }] } }])
    expect((await db.outbox.toArray()).map((o) => o.key)).toEqual([`dietDays:${id}`])
  })

  test('con "new" y ya una fila, agrega a la de menor posición y devuelve su id', async () => {
    const { id } = await one()
    await diet.create()
    expect(await diet.addItems('new', 'lunch', 'new', [written('c')])).toBe(id)
    expect(await optionsOf(id)).toHaveLength(2)
    expect(await diet.list()).toHaveLength(2)
  })

  test('a una opción que existe se le suman renglones', async () => {
    const { id, option } = await one()
    await diet.addItems(id, 'lunch', option, [written('c')])
    expect((await optionsOf(id))[0].items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })

  test('un id concreto que no está no crea nada, y una opción que no está tampoco', async () => {
    const { id } = await one()
    await expect(diet.addItems('borrada', 'lunch', 'new', [written('c')])).rejects.toThrow(DIET_GONE)
    await expect(diet.addItems(id, 'lunch', 'borrada', [written('c')])).rejects.toThrow(OPTION_GONE)
    await expect(diet.setOptionName(id, 'borrada', 'X')).rejects.toThrow(OPTION_GONE)
    await diet.removeOption(id, 'borrada')
    expect(await optionsOf(id)).toHaveLength(1)
    expect(await diet.list()).toHaveLength(1)
  })

  test('no pasa de 200 alimentos por tipo de día', async () => {
    const { id, option } = await one()
    const many = Array.from({ length: 199 }, (_, i) => written(`m${i}`))
    await expect(diet.addItems(id, 'lunch', option, many)).rejects.toThrow(DIET_FULL)
    expect((await optionsOf(id))[0].items).toHaveLength(2)
  })

  test('cambiar, sacar y que la opción vacía se vaya', async () => {
    const { id } = await one()
    await diet.updateItem(id, written('a', 'Leche'))
    expect((await optionsOf(id))[0].items[0].name).toBe('Leche')
    await diet.removeItem(id, 'a')
    await diet.removeItem(id, 'b')
    expect(await day(id)).toMatchObject({ meals: {} })
  })

  test('dos cambios seguidos sin esperar quedan los dos', async () => {
    const { id, option } = await one()
    await Promise.all([diet.addItems(id, 'lunch', option, [written('c')]), diet.addItems(id, 'lunch', option, [written('d')])])
    expect((await optionsOf(id))[0].items).toHaveLength(4)
  })

  test('nada revive una dieta borrada', async () => {
    const { id, option } = await one()
    await diet.remove(id)
    await expect(diet.addItems(id, 'lunch', option, [written('c')])).rejects.toThrow(DIET_GONE)
    await expect(diet.setName(id, 'Otra')).rejects.toThrow(DIET_GONE)
    await expect(diet.updateItem(id, written('a'))).rejects.toThrow(DIET_GONE)
    expect(await diet.list()).toEqual([])
    expect((await db.outbox.toArray()).map((o) => o.op)).toEqual(['delete'])
  })

  test('lo que no cambia nada no escribe', async () => {
    const { id, option } = await one()
    await diet.setOptionName(id, option, 'Bol')
    await diet.setNote('Cada tanto: gaseosa.')
    const before = [await stamps(), await queued(), await diet.note()]
    await diet.updateItem(id, written('a'))
    await diet.removeItem(id, 'no-está')
    await diet.setOptionName(id, option, 'Bol')
    await diet.setName(id, 'Mi dieta')
    await diet.setNote('Cada tanto: gaseosa.')
    expect([await stamps(), await queued(), await diet.note()]).toEqual(before)
  })

  test('unas pautas vacías que nunca se escribieron no crean la fila', async () => {
    await diet.setNote('')
    expect(await diet.note()).toBeUndefined()
  })
})

describe('tipos de día', () => {
  test('agregar, copiar y marcar días: cada día de la semana queda en uno', async () => {
    const { id } = await one()
    const second = await diet.create()
    const third = await diet.create(id)
    expect((await diet.list()).map((d) => d.name)).toEqual(['Mi dieta', 'Día 2', 'Mi dieta (copia)'])
    expect((await day(third)).meals.lunch![0].items.map((i) => i.name)).toEqual(['Fruta', 'Pan'])
    // la copia no comparte ids: cada renglón se nombra por el suyo
    expect((await day(third)).meals.lunch![0].items.map((i) => i.id)).not.toContain('a')
    await diet.toggleWeekday(second, 1)
    const before = (await stamps())[third]
    await diet.toggleWeekday(third, 1)
    expect((await day(second)).weekdays).toEqual([])
    expect((await day(third)).weekdays).toEqual([1])
    expect((await stamps())[third]).not.toBe(before)
    const untouched = (await stamps())[id]
    await diet.toggleWeekday(third, 2)
    expect((await stamps())[id]).toBe(untouched)
  })

  test('armar desde un día anotado crea la dieta, y si ya hay una fila vacía la llena', async () => {
    const meals = { lunch: [{ id: 'o', items: [written('a')] }] }
    const id = await diet.addMeals('new', meals)
    expect(await diet.list()).toMatchObject([{ id, name: 'Mi dieta', meals }])
    await diet.removeItem(id, 'a')
    expect(await diet.addMeals(id, meals)).toBe(id)
    expect(await diet.list()).toHaveLength(1)
  })
})

describe('anotado sin cantidad', () => {
  const RICE = { day: '2026-12-28', meal: 'lunch' as const, foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const }
  const FRUIT = { day: '2026-12-28', meal: 'lunch' as const, name: 'Fruta', itemId: 'a' }

  test('addNoted guarda todo en su orden y lo anota para subir', async () => {
    await food.addNoted([FRUIT, RICE])
    const [mark] = await food.marksForDay('2026-12-28')
    const [entry] = await food.entriesForDay('2026-12-28')
    expect(mark).toMatchObject(FRUIT)
    expect(entry).toMatchObject(RICE)
    expect(mark.createdAt < entry.createdAt).toBe(true)
    expect((await db.outbox.toArray()).map((o) => o.table).sort()).toEqual(['foodEntries', 'foodMarks'])
    expect(await food.marksBetween('2026-12-27', '2026-12-28')).toHaveLength(1)
  })

  test('si falla a mitad no queda nada', async () => {
    await expect(food.addNoted([FRUIT, { ...RICE, grams: (() => 1) as never }])).rejects.toThrow()
    expect(await db.foodMarks.count()).toBe(0)
    expect(await db.outbox.count()).toBe(0)
  })

  test('cuenta como algo anotado y se puede borrar', async () => {
    await food.addNoted([FRUIT])
    expect(await food.hasEntries()).toBe(true)
    const [mark] = await food.marksForDay('2026-12-28')
    await food.removeMark(mark.id)
    expect(await food.hasEntries()).toBe(false)
    expect((await db.outbox.toArray()).map((o) => o.op)).toEqual(['delete'])
  })
})

describe('entre dos dispositivos', () => {
  const server = createFakeServer()
  const a = createDevice('dieta-a', server)
  const b = createDevice('dieta-b', server)
  afterEach(() => {
    a.db.close()
    b.db.close()
  })

  test('la dieta, las pautas y lo anotado sin cantidad llegan al otro, también los borrados', async () => {
    await clearDevice(a)
    await clearDevice(b)
    await connect(a)
    await connect(b)
    const id = await a.diet.addItems('new', 'lunch', 'new', [written('a')])
    await a.diet.setNote('De base: verduras.')
    await a.food.addNoted([{ day: '2026-12-28', meal: 'lunch', name: 'Fruta', itemId: 'a' }])
    expect(await syncNow(a.db, a.api)).toBe('ok')
    expect(await syncNow(b.db, b.api)).toBe('ok')
    expect(await b.diet.list()).toEqual(await a.diet.list())
    expect(await b.diet.note()).toEqual(await a.diet.note())
    expect(await b.db.foodMarks.toArray()).toEqual(await a.db.foodMarks.toArray())
    await b.diet.remove(id)
    expect(await syncNow(b.db, b.api)).toBe('ok')
    expect(await syncNow(a.db, a.api)).toBe('ok')
    expect(await a.diet.list()).toEqual([])
  })
})
