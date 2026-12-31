import { useRef } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { FoodPage } from '../../components/food/FoodPage'
import { useSaving } from '../../components/food/Saving'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useFoodMark } from '../../data/foodHooks'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { dayTitle } from '../../domain/food/days'
import type { FoodMark as Mark } from '../../domain/types'
import { useGoToNotedDay } from '../foodDay'
import { dayPath, stepsBack } from '../foodPaths'
import { mealLabel } from '../useTarget'

/** Something logged without an amount: it can be viewed and deleted. */
export function FoodMark() {
  const { id = '' } = useParams()
  const today = useToday()
  const { state } = useLocation()
  const { food } = useRepos()
  const goToNotedDay = useGoToNotedDay()
  const saving = useSaving()
  const found = useFoodMark(id)
  // while it is deleted and we leave, do not say that "ya no está"
  const removing = useRef<Mark>()
  const mark = found === null ? removing.current : found
  const pop = stepsBack(state) > 0

  const header = (title: string, day: string) => <ScreenHeader title={title} back={dayPath(day, today)} backLabel="Volver a Comida" pop={pop} />

  if (!mark) {
    return (
      <FoodPage>
        {header('Anotado', today)}
        {found === undefined ? (
          <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
        ) : (
          <>
            <p className="m-0 text-muted">Ese alimento ya no está.</p>
            <BackLink to="/comida" pop={pop} className="flex h-12 items-center justify-center font-semibold text-accent">Volver al día</BackLink>
          </>
        )}
      </FoodPage>
    )
  }

  const remove = () => saving.run(async () => {
    removing.current = mark
    try {
      await food.removeMark(mark.id)
    } catch (error) {
      removing.current = undefined
      throw error
    }
    goToNotedDay(mark.day)
  })

  return (
    <FoodPage>
      {header(`${dayTitle(mark.day, today)} · ${mealLabel(mark.meal)}`, mark.day)}
      <p className="m-0 break-words text-lg">{mark.name}</p>
      <p className="m-0 text-sm text-muted">Anotado sin calorías.</p>
      <div className="mt-auto flex flex-col gap-2">
        {saving.failure && <p role="alert" className="m-0 text-sm font-semibold text-warn">{saving.failure}</p>}
        <button type="button" onClick={() => (saving.confirming ? void remove() : saving.setConfirming(true))} className="flex h-12 items-center justify-center font-semibold text-warn">
          {saving.confirming ? 'Tocá otra vez para borrar' : 'Borrar'}
        </button>
      </div>
    </FoodPage>
  )
}
