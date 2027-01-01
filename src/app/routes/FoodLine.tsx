import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { BackLink } from '../../components/BackLink'
import { FoodPage } from '../../components/food/FoodPage'
import { SaveFooter, useSaving } from '../../components/food/Saving'
import { ScreenHeader } from '../../components/ScreenHeader'
import { useDietDay } from '../../data/dietHooks'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { findItem, ITEM_GONE, LINE_MAX } from '../../domain/food/diet'
import { useGoToNotedDay } from '../foodDay'
import { dayPath, readDayMeal, stepsBack } from '../foodPaths'
import { mealLabel } from '../useTarget'
import { dayTitle } from '../../domain/food/days'
import type { Meal } from '../../domain/food/totals'

/** A line without an amount, from the guide: what was eaten can be recorded. It does not change the diet. */
export function FoodLine() {
  const today = useToday()
  const [params] = useSearchParams()
  const { state } = useLocation()
  const planned = useDietDay(params.get('dieta') ?? '')
  const target = readDayMeal(params, today)
  const itemId = params.get('item')
  if (!target || itemId === null) return <Navigate to="/comida" replace />
  const { day, meal } = target
  const pop = stepsBack(state) > 0
  const item = planned ? findItem(planned, itemId)?.item : undefined

  return (
    <FoodPage>
      <ScreenHeader title={`${dayTitle(day, today)} · ${mealLabel(meal)}`} back={dayPath(day, today)} backLabel="Volver a Comida" pop={pop} />
      {planned === undefined ? (
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      ) : !item ? (
        <>
          <p className="m-0 text-muted">{ITEM_GONE}</p>
          <BackLink to={dayPath(day, today)} pop={pop} className="flex h-12 items-center justify-center font-semibold text-accent">Volver al día</BackLink>
        </>
      ) : (
        <LineForm key={item.id} day={day} meal={meal} itemId={item.id} planned={item.name} />
      )}
    </FoodPage>
  )
}

function LineForm({ day, meal, itemId, planned }: { day: string; meal: Meal; itemId: string; planned: string }) {
  const { food } = useRepos()
  const goToNotedDay = useGoToNotedDay()
  const [text, setText] = useState(planned)
  const saving = useSaving()
  const name = text.trim()

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name) return
    void saving.run(async () => {
      await food.addNoted([{ day, meal, name, itemId }])
      goToNotedDay(day)
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <input
        aria-label="Alimento"
        value={text}
        maxLength={LINE_MAX}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
        className="box-border h-[52px] w-full rounded-xl border border-line bg-surface px-3.5 text-[17px] text-fg focus:border-accent"
      />
      <SaveFooter saving={saving} submitLabel="Anotar" disabled={!name} />
    </form>
  )
}
