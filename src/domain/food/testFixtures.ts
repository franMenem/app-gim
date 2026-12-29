import type { CalorieGoal, CustomFood, FoodEntry } from '../types'
import type { Food } from './types'

/** Datos inventados: las pruebas no dependen de la tabla que viaja con la app. */
const stamp = '2026-01-01T00:00:00.000Z'

export function entry(over: Partial<FoodEntry> = {}): FoodEntry {
  return { id: 'e', createdAt: stamp, updatedAt: stamp, day: '2026-12-28', meal: 'lunch', foodId: 'arroz', name: 'Arroz',
    grams: 100, kcalPer100: 100, measure: 'g', ...over }
}

export function goal(day: string, kcal?: number): CalorieGoal {
  return { id: day, createdAt: stamp, updatedAt: stamp, day, kcal }
}

export function custom(over: Partial<CustomFood> = {}): CustomFood {
  return { id: 'c', createdAt: stamp, updatedAt: stamp, name: 'Barrita', basis: 'portion', kcal: 132, portionGrams: 30,
    measure: 'g', ...over }
}

export function food(id: string, name: string, over: Partial<Food> = {}): Food {
  return { id, name, origin: 'direct', kcal: 100, protein: 5, measure: 'g', ...over }
}
