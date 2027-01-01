import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { DietRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import {
  byPosition, copyName, countItems, DIET_FULL, DIET_GONE, DietError, FIRST_NAME, ITEM_GONE, ITEMS_MAX, newDayName, NOTE_ID, OPTION_GONE,
  toggleWeekday,
} from '../../domain/food/diet'
import type { DietDay, DietNote, DietOption } from '../../domain/types'

const now = () => new Date().toISOString()

/** The same content, regardless of the order in which the keys were built. */
const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]))
}
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))

/** The meal whose options include that one. */
function mealOfOption(day: DietDay, optionId: string) {
  return (Object.keys(day.meals) as Array<keyof DietDay['meals']>).find((meal) => day.meals[meal]!.some((o) => o.id === optionId))
}

/** Without the options left with no foods or the meals left with no options. */
function pruned(meals: DietDay['meals']): DietDay['meals'] {
  return Object.fromEntries(Object.entries(meals)
    .map(([meal, options]) => [meal, options!.filter((o) => o.items.length > 0)] as const)
    .filter(([, options]) => options.length > 0))
}

export function createDietRepo(db: GymDb): DietRepo {
  const write = <T>(work: () => Promise<T>) => db.transaction('rw', db.dietDays, db.dietNotes, db.outbox, db.meta, work)
  const list = async () => (await db.dietDays.toArray()).sort(byPosition)

  async function save(row: DietDay): Promise<void> {
    const saved = { ...row, updatedAt: await nextStamp(db) }
    await db.dietDays.put(saved)
    await trackPut(db, 'dietDays', [saved])
  }

  async function add(fields: Pick<DietDay, 'name' | 'position' | 'weekdays' | 'meals'>): Promise<string> {
    const row: DietDay = { id: newId(), ...fields, createdAt: now(), updatedAt: '' }
    await save(row)
    return row.id
  }

  /** Reads and writes the day type in the same transaction. If it stays the same, nothing is written. */
  function change(id: string, apply: (day: DietDay) => Partial<DietDay>): Promise<void> {
    return write(async () => {
      const stored = await db.dietDays.get(id)
      // deleted from another device: it is not brought back
      if (!stored) throw new DietError(DIET_GONE)
      const next = { ...stored, ...apply(stored) }
      if (same(stored, next)) return
      if (countItems(next) > ITEMS_MAX && countItems(next) > countItems(stored)) throw new DietError(DIET_FULL)
      await save(next)
    })
  }

  /**
   * With `'new'` it is created only if there is no row; if there is (it came from another phone), it goes to the
   * first.
   */
  async function target(dietId: string | 'new'): Promise<DietDay | undefined> {
    if (dietId === 'new') return (await list())[0]
    const stored = await db.dietDays.get(dietId)
    if (!stored) throw new DietError(DIET_GONE)
    return stored
  }

  const addMeals: DietRepo['addMeals'] = (dietId, meals) => write(async () => {
    const stored = await target(dietId)
    const merged: DietDay['meals'] = { ...stored?.meals }
    for (const [meal, options] of Object.entries(meals) as Array<[keyof DietDay['meals'], DietOption[]]>) {
      merged[meal] = [...(merged[meal] ?? []), ...options]
    }
    if (countItems({ meals: merged }) > ITEMS_MAX) throw new DietError(DIET_FULL)
    if (!stored) return add({ name: FIRST_NAME, position: 0, weekdays: [], meals: merged })
    await save({ ...stored, meals: merged })
    return stored.id
  })

  return {
    list,

    get: (id) => db.dietDays.get(id),

    addMeals,

    addItems(dietId, meal, optionId, items) {
      return write(async () => {
        if (optionId === 'new') return addMeals(dietId, { [meal]: [{ id: newId(), items }] })
        const stored = await target(dietId)
        const options = stored?.meals[meal] ?? []
        if (!stored || !options.some((o) => o.id === optionId)) throw new DietError(OPTION_GONE)
        await change(stored.id, () => ({
          meals: { ...stored.meals, [meal]: options.map((o) => (o.id === optionId ? { ...o, items: [...o.items, ...items] } : o)) },
        }))
        return stored.id
      })
    },

    create(copyOf) {
      return write(async () => {
        const days = await list()
        const source = copyOf === undefined ? undefined : days.find((d) => d.id === copyOf)
        if (copyOf !== undefined && !source) throw new DietError(DIET_GONE)
        // the copy has its own ids: each line and each option are named by their own
        const meals = Object.fromEntries(Object.entries(source?.meals ?? {}).map(([meal, options]) =>
          [meal, options!.map((o) => ({ ...o, id: newId(), items: o.items.map((i) => ({ ...i, id: newId() })) }))]))
        const position = days.reduce((max, d) => Math.max(max, d.position + 1), 0)
        return add({ name: source ? copyName(source.name) : newDayName(days), position, weekdays: [], meals })
      })
    },

    updateItem: (id, item) => change(id, (day) => {
      let found = false
      const meals = Object.fromEntries(Object.entries(day.meals).map(([meal, options]) => [meal, options!.map((o) =>
        ({ ...o, items: o.items.map((i) => (i.id === item.id ? (found = true, item) : i)) }))]))
      if (!found) throw new DietError(ITEM_GONE)
      return { meals }
    }),

    removeItem: (id, itemId) => change(id, (day) => ({
      meals: pruned(Object.fromEntries(Object.entries(day.meals).map(([meal, options]) =>
        [meal, options!.map((o) => ({ ...o, items: o.items.filter((i) => i.id !== itemId) }))]))),
    })),

    setOptionName: (id, optionId, name) => change(id, (day) => {
      const meal = mealOfOption(day, optionId)
      if (!meal) throw new DietError(OPTION_GONE)
      return {
        meals: { ...day.meals, [meal]: day.meals[meal]!.map((o) => (o.id !== optionId ? o
          : { id: o.id, ...(name && { name }), items: o.items })) },
      }
    }),

    removeOption: (id, optionId) => change(id, (day) => {
      const meal = mealOfOption(day, optionId)
      if (!meal) return {}
      return { meals: pruned({ ...day.meals, [meal]: day.meals[meal]!.filter((o) => o.id !== optionId) }) }
    }),

    setName: (id, name) => change(id, () => ({ name })),

    toggleWeekday(id, weekday) {
      return write(async () => {
        const days = await list()
        if (!days.some((d) => d.id === id)) throw new DietError(DIET_GONE)
        for (const day of toggleWeekday(days, id, weekday)) await save(day)
      })
    },

    remove(id) {
      return write(async () => {
        if (!(await db.dietDays.get(id))) return
        await db.dietDays.delete(id)
        await trackDelete(db, 'dietDays', [{ id, updatedAt: await nextStamp(db) }])
      })
    },

    note: () => db.dietNotes.get(NOTE_ID),

    setNote(text) {
      return write(async () => {
        const stored = await db.dietNotes.get(NOTE_ID)
        if (stored ? stored.text === text : text === '') return
        const row: DietNote = { id: NOTE_ID, text, createdAt: stored?.createdAt ?? now(), updatedAt: await nextStamp(db) }
        await db.dietNotes.put(row)
        await trackPut(db, 'dietNotes', [row])
      })
    },
  }
}
