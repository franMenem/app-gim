import type { Meal } from '../domain/food/totals'

/*
 * Qué comidas tienen la guía abierta durante la visita a un día. En memoria: se conserva al ir a la cantidad, al
 * buscador o al editor y volver; se vuelve a calcular al cambiar de fecha, de sección o de tipo de día, y al volver
 * de segundo plano después de un rato largo.
 */
let view: { key: string; open: Map<Meal, boolean> } | undefined

export const clearDietView = (): void => void (view = undefined)

/** `initial` es como queda cada comida la primera vez que se mira ese día. */
export function openMeals(key: string, initial: () => Map<Meal, boolean>): Map<Meal, boolean> {
  if (view?.key !== key) view = { key, open: initial() }
  return view.open
}
