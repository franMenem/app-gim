import type { Meal } from '../domain/food/totals'

/*
 * Which meals have the guide open during a visit to a day. In memory: it is kept when going to the amount, the
 * search or the editor and coming back; it is computed again on changing date, section or day type, and on coming
 * back from the background after a long while.
 */
let view: { key: string; open: Map<Meal, boolean> } | undefined

export const clearDietView = (): void => void (view = undefined)

/** `initial` is how each meal starts the first time that day is looked at. */
export function openMeals(key: string, initial: () => Map<Meal, boolean>): Map<Meal, boolean> {
  if (view?.key !== key) view = { key, open: initial() }
  return view.open
}
