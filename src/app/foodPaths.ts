import { parseDay } from '../domain/food/days'
import type { Meal } from '../domain/food/totals'

/* Todas las direcciones de Comida salen de acá. */

export const GOAL_PATH = '/comida/objetivo'
export const CALORIES_PATH = '/comida/calorias'

const MEAL_SLUGS: Record<Meal, string> = { breakfast: 'desayuno', lunch: 'almuerzo', snack: 'merienda', dinner: 'cena' }

/** El día; hoy va sin `dia`. */
export const dayPath = (day: string, today: string): string => (day === today ? '/comida' : `/comida?dia=${day}`)

const withMeal = (path: string, day: string, meal: Meal, more?: Record<string, string>): string =>
  `${path}?${new URLSearchParams({ dia: day, comida: MEAL_SLUGS[meal], ...more })}`

export const addPath = (day: string, meal: Meal) => withMeal('/comida/agregar', day, meal)

export const amountPath = (day: string, meal: Meal, foodId: string) => withMeal('/comida/cantidad', day, meal, { alimento: foodId })

/** Alimento propio: nuevo, o `id` para editarlo. */
export const customFoodPath = (day: string, meal: Meal, id?: string) =>
  withMeal(id === undefined ? '/comida/alimento' : `/comida/alimento/${encodeURIComponent(id)}`, day, meal)

export const entryPath = (id: string) => `/comida/anotado/${encodeURIComponent(id)}`

/*
 * Cada pantalla de Comida que se abre encima de otra lleva en el historial cuántas entradas tiene debajo hasta la
 * primera (el día). Así al anotar se desarman todas, y las flechas de volver no suman entradas.
 */
export const stepsBack = (state: unknown): number => (state as { pasos?: number } | null)?.pasos ?? 0
export const nextStep = (state: unknown) => ({ pasos: stepsBack(state) + 1 })

/** `dia` y `comida` de agregar, cantidad y alimento. `undefined` si faltan o no valen: la pantalla va a `/comida`. */
export function readDayMeal(params: URLSearchParams, today: string): { day: string; meal: Meal } | undefined {
  const day = params.get('dia')
  const slug = params.get('comida')
  const meal = (Object.keys(MEAL_SLUGS) as Meal[]).find((id) => MEAL_SLUGS[id] === slug)
  return day !== null && parseDay(day) && day <= today && meal ? { day, meal } : undefined
}
