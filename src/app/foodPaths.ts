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

export const barcodePath = (day: string, meal: Meal) => withMeal('/comida/codigo', day, meal)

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

/* La dieta. */

export const DIET_PATH = '/comida/dieta'
export const DIET_NOTES_PATH = '/comida/dieta/pautas'
export const dietDayPath = (id: string) => `/comida/dieta/${encodeURIComponent(id)}`
export const dietItemPath = (dietId: string, itemId: string) => `/comida/dieta/renglon?${new URLSearchParams({ dieta: dietId, item: itemId })}`
export const markPath = (id: string) => `/comida/marca/${encodeURIComponent(id)}`
/** Desde la guía: un renglón sin cantidad, para escribir lo que se comió. */
export const linePath = (day: string, meal: Meal, dietId: string, itemId: string) =>
  withMeal('/comida/renglon', day, meal, { dieta: dietId, item: itemId })
/** Desde la guía: la cantidad de siempre, con la planeada puesta. */
export const plannedAmountPath = (day: string, meal: Meal, foodId: string, dietId: string, itemId: string) =>
  withMeal('/comida/cantidad', day, meal, { alimento: foodId, dieta: dietId, item: itemId })

/**
 * Para qué se busca un alimento: anotarlo en un día o sumarlo a la dieta. En `dietId` y `optionId`, `'new'` es
 * "todavía no existe": se crea al agregar el primer alimento.
 */
export type Target =
  | { kind: 'entry'; day: string; meal: Meal }
  | { kind: 'diet'; dietId: string; meal: Meal; optionId: string }

const withDiet = (path: string, { dietId, meal, optionId }: Extract<Target, { kind: 'diet' }>, more?: Record<string, string>) =>
  `${path}?${new URLSearchParams({ dieta: dietId, comida: MEAL_SLUGS[meal], opcion: optionId, ...more })}`

export const targetAddPath = (target: Target) =>
  (target.kind === 'entry' ? addPath(target.day, target.meal) : withDiet('/comida/dieta/agregar', target))

export const targetAmountPath = (target: Target, foodId: string) => (target.kind === 'entry'
  ? amountPath(target.day, target.meal, foodId)
  : withDiet('/comida/dieta/cantidad', target, { alimento: foodId }))

export const targetCustomPath = (target: Target, id?: string) => (target.kind === 'entry'
  ? customFoodPath(target.day, target.meal, id)
  : withDiet(id === undefined ? '/comida/dieta/alimento' : `/comida/dieta/alimento/${encodeURIComponent(id)}`, target))

/** El destino de agregar, cantidad y alimento, según la dirección. `undefined` si faltan datos o no valen. */
export function readTarget(pathname: string, params: URLSearchParams, today: string): Target | undefined {
  if (!pathname.startsWith(`${DIET_PATH}/`)) {
    const read = readDayMeal(params, today)
    return read && { kind: 'entry', ...read }
  }
  const dietId = params.get('dieta')
  const optionId = params.get('opcion')
  const meal = (Object.keys(MEAL_SLUGS) as Meal[]).find((id) => MEAL_SLUGS[id] === params.get('comida'))
  return dietId && optionId && meal ? { kind: 'diet', dietId, meal, optionId } : undefined
}
