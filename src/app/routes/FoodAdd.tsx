import { Navigate, useSearchParams } from 'react-router-dom'
import { ScreenHeader } from '../../components/ScreenHeader'
import { dayTitle } from '../../domain/food/days'
import { MEALS } from '../../domain/food/totals'
import { useToday } from '../foodDay'
import { dayPath, readDayMeal } from '../foodPaths'

export function FoodAdd() {
  const today = useToday()
  const [params] = useSearchParams()
  const target = readDayMeal(params, today)
  if (!target) return <Navigate to="/comida" replace />
  const meal = MEALS.find(({ id }) => id === target.meal)!

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pb-8 pt-6">
      <ScreenHeader title={`${dayTitle(target.day, today)} · ${meal.label}`} back={dayPath(target.day, today)} backLabel="Volver a Comida" />
    </main>
  )
}
