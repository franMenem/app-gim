import type { GymDb } from '../db'
import { newId } from '../../lib/id'
import type { FoodRepo } from '../repositories'
import { nextStamp, trackDelete, trackPut } from '../sync/track'
import { addDays } from '../../domain/food/days'
import { eanId } from '../../domain/food/barcode'
import { isMark } from '../../domain/food/diet'
import type { CustomFoodData } from '../../domain/food/customFood'
import { RECENT_DAYS } from '../../domain/food/search'
import type { CalorieGoal, CustomFood, FoodEntry, FoodMark } from '../../domain/types'

const now = () => new Date().toISOString()

export function createFoodRepo(db: GymDb): FoodRepo {
  async function remove(table: 'foodEntries' | 'customFoods' | 'foodMarks', id: string): Promise<void> {
    await db.transaction('rw', db.table(table), db.outbox, db.meta, async () => {
      if (!(await db.table(table).get(id))) return
      await db.table(table).delete(id)
      await trackDelete(db, table, [{ id, updatedAt: await nextStamp(db) }])
    })
  }

  /** Inside a transaction. `stored` is the row being replaced, if any. */
  async function putCustomFood(data: CustomFoodData, id: string, stored: CustomFood | undefined): Promise<CustomFood> {
    const row: CustomFood = { ...data, id, createdAt: stored?.createdAt ?? now(), updatedAt: await nextStamp(db) }
    await db.customFoods.put(row)
    await trackPut(db, 'customFoods', [row])
    return row
  }

  return {
    entriesForDay: day => db.foodEntries.where('day').equals(day).toArray(),

    entriesBetween: (from, to) => db.foodEntries.where('day').between(from, to, true, true).toArray(),

    entry: id => db.foodEntries.get(id),

    recentEntries: today => db.foodEntries.where('day').aboveOrEqual(addDays(today, 1 - RECENT_DAYS)).toArray(),

    async entriesOf(foodIds) {
      if (foodIds.length === 0) return []
      const ids = new Set(foodIds)
      // `foodId` is not indexed: the whole table is scanned
      return db.foodEntries.filter(e => ids.has(e.foodId)).toArray()
    },

    async hasEntries() {
      return (await db.foodEntries.count()) > 0 || (await db.foodMarks.count()) > 0
    },

    marksForDay: day => db.foodMarks.where('day').equals(day).toArray(),

    marksBetween: (from, to) => db.foodMarks.where('day').between(from, to, true, true).toArray(),

    mark: id => db.foodMarks.get(id),

    removeMark: id => remove('foodMarks', id),

    async addNoted(noted) {
      await db.transaction('rw', db.foodEntries, db.foodMarks, db.outbox, db.meta, async () => {
        // one millisecond for each: that way they are shown in the order they came
        const start = Date.now()
        for (const [index, data] of noted.entries()) {
          const row = { ...data, id: newId(), createdAt: new Date(start + index).toISOString(), updatedAt: await nextStamp(db) }
          const table = isMark(data) ? 'foodMarks' : 'foodEntries'
          await db.table<FoodEntry | FoodMark>(table).add(row as FoodEntry | FoodMark)
          await trackPut(db, table, [row])
        }
      })
    },

    async addEntry(data) {
      return db.transaction('rw', db.foodEntries, db.outbox, db.meta, async () => {
        const row: FoodEntry = { ...data, id: newId(), createdAt: now(), updatedAt: await nextStamp(db) }
        await db.foodEntries.add(row)
        await trackPut(db, 'foodEntries', [row])
        return row
      })
    },

    async updateEntry(id, data) {
      await db.transaction('rw', db.foodEntries, db.outbox, db.meta, async () => {
        const stored = await db.foodEntries.get(id)
        if (!stored) throw new Error('La anotación no existe')
        // built from scratch: the optional fields that no longer apply do not remain in the row
        const { day, meal, createdAt } = stored
        const row: FoodEntry = { ...data, id, day, meal, createdAt, updatedAt: await nextStamp(db) }
        await db.foodEntries.put(row)
        await trackPut(db, 'foodEntries', [row])
      })
    },

    removeEntry: id => remove('foodEntries', id),

    customFoods: () => db.customFoods.toArray(),

    customFood: id => db.customFoods.get(id),

    async saveCustomFood(data, id) {
      return db.transaction('rw', db.customFoods, db.outbox, db.meta, async () => {
        const stored = id === undefined ? undefined : await db.customFoods.get(id)
        // deleted from another device while being edited: it is not brought back
        if (id !== undefined && !stored) throw new Error('El alimento no existe')
        return putCustomFood(data, stored?.id ?? newId(), stored)
      })
    },

    async saveFoodForCode(data, code) {
      // unlike `saveCustomFood`, if it had been deleted it is created again: the barcode is being entered anew
      return db.transaction('rw', db.customFoods, db.outbox, db.meta, async () => {
        const id = eanId(code)
        return putCustomFood(data, id, await db.customFoods.get(id))
      })
    },

    removeCustomFood: id => remove('customFoods', id),

    goals: () => db.calorieGoals.toArray(),

    async setGoal(day, kcal) {
      await db.transaction('rw', db.calorieGoals, db.outbox, db.meta, async () => {
        const stored = await db.calorieGoals.get(day)
        const row: CalorieGoal = {
          id: day, day, ...(kcal !== undefined && { kcal }), createdAt: stored?.createdAt ?? now(), updatedAt: await nextStamp(db),
        }
        await db.calorieGoals.put(row)
        await trackPut(db, 'calorieGoals', [row])
      })
    },
  }
}
