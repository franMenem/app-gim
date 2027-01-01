import { useNavigate, useLocation } from 'react-router-dom'
import { dayTitle } from '../domain/food/days'
import { MEALS } from '../domain/food/totals'
import { DIET_PATH, dayPath, stepsBack, type Target } from './foodPaths'

export const mealLabel = (meal: string): string => MEALS.find(({ id }) => id === meal)?.label ?? 'Otras'

/** "Hoy · Almuerzo" or "Tu dieta · Almuerzo". */
export const targetTitle = (target: Target, today: string): string =>
  `${target.kind === 'entry' ? dayTitle(target.day, today) : 'Tu dieta'} · ${mealLabel(target.meal)}`

/** Where the search goes back to. */
export const targetBack = (target: Target, today: string): { to: string; label: string } => (target.kind === 'entry'
  ? { to: dayPath(target.day, today), label: 'Volver a Comida' }
  : { to: DIET_PATH, label: 'Volver a tu dieta' })

/** Inside the diet, `pasos` counts from the editor: adding or saving returns to it. */
export function useLeaveDiet(): () => void {
  const navigate = useNavigate()
  const { state } = useLocation()
  return () => {
    const steps = stepsBack(state)
    if (steps > 0) navigate(-steps)
    else navigate(DIET_PATH, { replace: true })
  }
}
