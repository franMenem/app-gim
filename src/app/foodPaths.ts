import { parseDay } from '../domain/food/days'
import type { Meal } from '../domain/food/totals'

/* All the "Comida" addresses come from here. */

export const GOAL_PATH = '/comida/objetivo'
export const CALORIES_PATH = '/comida/calorias'

const MEAL_SLUGS: Record<Meal, string> = { breakfast: 'desayuno', lunch: 'almuerzo', snack: 'merienda', dinner: 'cena' }

/** The day; today goes without `dia`. */
export const dayPath = (day: string, today: string): string => (day === today ? '/comida' : `/comida?dia=${day}`)

const withMeal = (path: string, day: string, meal: Meal, more?: Record<string, string>): string =>
  `${path}?${new URLSearchParams({ dia: day, comida: MEAL_SLUGS[meal], ...more })}`

export const addPath = (day: string, meal: Meal) => withMeal('/comida/agregar', day, meal)

export const amountPath = (day: string, meal: Meal, foodId: string) => withMeal('/comida/cantidad', day, meal, { alimento: foodId })

export const barcodePath = (day: string, meal: Meal) => withMeal('/comida/codigo', day, meal)

/** Custom food: new, or `id` to edit it. */
export const customFoodPath = (day: string, meal: Meal, id?: string) =>
  withMeal(id === undefined ? '/comida/alimento' : `/comida/alimento/${encodeURIComponent(id)}`, day, meal)

export const entryPath = (id: string) => `/comida/anotado/${encodeURIComponent(id)}`

/*
 * Each "Comida" screen opened on top of another carries in the history how many entries it has underneath down to the
 * first one (the day). That way logging unwinds them all, and the back arrows do not add entries.
 */
export const stepsBack = (state: unknown): number => (state as { pasos?: number } | null)?.pasos ?? 0
export const nextStep = (state: unknown) => ({ pasos: stepsBack(state) + 1 })

/** `dia` and `comida` for add, amount and food. `undefined` if missing or invalid: the screen goes to `/comida`. */
export function readDayMeal(params: URLSearchParams, today: string): { day: string; meal: Meal } | undefined {
  const day = params.get('dia')
  const slug = params.get('comida')
  const meal = (Object.keys(MEAL_SLUGS) as Meal[]).find((id) => MEAL_SLUGS[id] === slug)
  return day !== null && parseDay(day) && day <= today && meal ? { day, meal } : undefined
}

/* The diet. */

export const DIET_PATH = '/comida/dieta'
export const DIET_NOTES_PATH = '/comida/dieta/pautas'
export const dietDayPath = (id: string) => `/comida/dieta/${encodeURIComponent(id)}`
export const dietItemPath = (dietId: string, itemId: string) => `/comida/dieta/renglon?${new URLSearchParams({ dieta: dietId, item: itemId })}`
export const markPath = (id: string) => `/comida/marca/${encodeURIComponent(id)}`
/** From the guide: a line without an amount, to write what was eaten. */
export const linePath = (day: string, meal: Meal, dietId: string, itemId: string) =>
  withMeal('/comida/renglon', day, meal, { dieta: dietId, item: itemId })
/** From the guide: the usual amount screen, with the planned amount filled in. */
export const plannedAmountPath = (day: string, meal: Meal, foodId: string, dietId: string, itemId: string) =>
  withMeal('/comida/cantidad', day, meal, { alimento: foodId, dieta: dietId, item: itemId })

/**
 * What a food is being searched for: logging it on a day or adding it to the diet. In `dietId` and `optionId`, `'new'`
 * means "it does not exist yet": it is created on adding the first food.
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

/** The target of add, amount and food, according to the address. `undefined` if data is missing or invalid. */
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
