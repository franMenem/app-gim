import type { FoodEntry } from '../types'

export type Meal = FoodEntry['meal']

export const MEALS: ReadonlyArray<{ id: Meal; label: string }> = [
  { id: 'breakfast', label: 'Desayuno' },
  { id: 'lunch', label: 'Almuerzo' },
  { id: 'snack', label: 'Merienda' },
  { id: 'dinner', label: 'Cena' },
]

export const entryKcal = (entry: Pick<FoodEntry, 'grams' | 'kcalPer100'>): number =>
  Math.round((entry.grams * entry.kcalPer100) / 100)

/** Without `protein`, no food has the data; with `atLeast`, some are missing it. */
export type Totals = { kcal: number; protein?: { grams: number; atLeast: boolean } }

/** `unknown`: how many things were logged without an amount, which have no data at all. */
export function dayTotals(entries: ReadonlyArray<Pick<FoodEntry, 'grams' | 'kcalPer100' | 'proteinPer100'>>, unknown = 0): Totals {
  // The integers shown are what gets added; protein is rounded only at the end.
  const kcal = entries.reduce((sum, e) => sum + entryKcal(e), 0)
  const known = entries.filter((e) => e.proteinPer100 !== undefined)
  if (known.length === 0) return { kcal }
  const grams = Math.round(known.reduce((sum, e) => sum + (e.grams * e.proteinPer100!) / 100, 0))
  return { kcal, protein: { grams, atLeast: unknown > 0 || known.length < entries.length } }
}

export type MealGroup = { meal: Meal | 'other'; label: string; entries: FoodEntry[] }

/** The four meals in order and, only if there are any, "Otras" with those the app does not know. */
export function byMeal(entries: readonly FoodEntry[]): MealGroup[] {
  const sorted = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const groups: MealGroup[] = MEALS.map(({ id, label }) => ({ meal: id, label, entries: sorted.filter((e) => e.meal === id) }))
  const others = sorted.filter((e) => !MEALS.some(({ id }) => id === e.meal))
  if (others.length > 0) groups.push({ meal: 'other', label: 'Otras', entries: others })
  return groups
}
