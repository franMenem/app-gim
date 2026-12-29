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

/** Sin `protein`, ningún alimento tiene el dato; con `atLeast`, a alguno le falta. */
export type Totals = { kcal: number; protein?: { grams: number; atLeast: boolean } }

/** `unknown`: cuántas cosas anotadas sin cantidad hay, que no tienen ningún dato. */
export function dayTotals(entries: ReadonlyArray<Pick<FoodEntry, 'grams' | 'kcalPer100' | 'proteinPer100'>>, unknown = 0): Totals {
  // Se suman los enteros que se ven; las proteínas se redondean recién al final.
  const kcal = entries.reduce((sum, e) => sum + entryKcal(e), 0)
  const known = entries.filter((e) => e.proteinPer100 !== undefined)
  if (known.length === 0) return { kcal }
  const grams = Math.round(known.reduce((sum, e) => sum + (e.grams * e.proteinPer100!) / 100, 0))
  return { kcal, protein: { grams, atLeast: unknown > 0 || known.length < entries.length } }
}

export type MealGroup = { meal: Meal | 'other'; label: string; entries: FoodEntry[] }

/** Las cuatro comidas en orden y, solo si hay, "Otras" con las que la app no conoce. */
export function byMeal(entries: readonly FoodEntry[]): MealGroup[] {
  const sorted = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const groups: MealGroup[] = MEALS.map(({ id, label }) => ({ meal: id, label, entries: sorted.filter((e) => e.meal === id) }))
  const others = sorted.filter((e) => !MEALS.some(({ id }) => id === e.meal))
  if (others.length > 0) groups.push({ meal: 'other', label: 'Otras', entries: others })
  return groups
}
