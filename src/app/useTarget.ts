import { useNavigate, useLocation } from 'react-router-dom'
import { dayTitle } from '../domain/food/days'
import { MEALS } from '../domain/food/totals'
import { DIET_PATH, dayPath, stepsBack, type Target } from './foodPaths'

export const mealLabel = (meal: string): string => MEALS.find(({ id }) => id === meal)?.label ?? 'Otras'

/** "Hoy · Almuerzo" o "Tu dieta · Almuerzo". */
export const targetTitle = (target: Target, today: string): string =>
  `${target.kind === 'entry' ? dayTitle(target.day, today) : 'Tu dieta'} · ${mealLabel(target.meal)}`

/** A dónde vuelve la búsqueda. */
export const targetBack = (target: Target, today: string): { to: string; label: string } => (target.kind === 'entry'
  ? { to: dayPath(target.day, today), label: 'Volver a Comida' }
  : { to: DIET_PATH, label: 'Volver a tu dieta' })

/** Dentro de la dieta, `pasos` cuenta desde el editor: agregar o guardar vuelve a él. */
export function useLeaveDiet(): () => void {
  const navigate = useNavigate()
  const { state } = useLocation()
  return () => {
    const steps = stepsBack(state)
    if (steps > 0) navigate(-steps)
    else navigate(DIET_PATH, { replace: true })
  }
}
