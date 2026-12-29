import { useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { FoodPage } from '../../components/food/FoodPage'
import { SaveFooter, useSaving } from '../../components/food/Saving'
import { StepButton } from '../../components/food/StepButton'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton } from '../../components/Sheet'
import { useGoals } from '../../data/foodHooks'
import { useRepos } from '../../data/ReposProvider'
import { localDay } from '../../domain/food/days'
import { GOAL_ERROR, goalFor, parseGoal, stepGoal } from '../../domain/food/goal'
import { formatInt } from '../../domain/food/numbers'
import { useGoToNotedDay, useToday } from '../foodDay'
import { dayPath, stepsBack } from '../foodPaths'

export function FoodGoal() {
  const today = useToday()
  const { state } = useLocation()
  const goals = useGoals()
  // el día que se estaba mirando; sin él, hoy, aunque pase la medianoche
  const day = (state as { dia?: string } | null)?.dia

  return (
    <FoodPage>
      <ScreenHeader title="Objetivo del día" back={dayPath(day ?? today, today)} backLabel="Volver a Comida" pop={stepsBack(state) > 0} />
      {goals ? <GoalForm current={goalFor(goals, today)} day={day} /> : <p aria-busy="true" className="m-0 text-muted">Cargando…</p>}
    </FoodPage>
  )
}

function GoalForm({ current, day }: { current?: number; day?: string }) {
  const repo = useRepos().food
  const goToDay = useGoToNotedDay()
  const saving = useSaving()
  // sin tocar, muestra el vigente; lo que llegue de otro lado no pisa lo escrito
  const [typed, setTyped] = useState<string>()
  const [invalid, setInvalid] = useState(false)
  const text = typed ?? (current === undefined ? '' : formatInt(current))
  const [less, more] = [stepGoal(text, -1), stepGoal(text, 1)]

  const change = (next: string) => {
    setTyped(next)
    setInvalid(false)
  }

  /** Vale desde el día en que se guarda. Sin `kcal`, sin objetivo. */
  const save = (kcal?: number) =>
    saving.run(async () => {
      await repo.setGoal(localDay(new Date()), kcal)
      return () => goToDay(day ?? localDay(new Date()))
    })

  function submit(event: FormEvent) {
    event.preventDefault()
    saving.clearFailure()
    const kcal = parseGoal(text)
    if (kcal === undefined) return setInvalid(true)
    void save(kcal)
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface px-4 py-5">
        <div className="flex items-center gap-2">
          <StepButton label="50 menos" disabled={less === undefined} onClick={() => change(less!)} />
          <div className="flex min-w-0 flex-1 flex-col items-center">
            <input
              aria-label="kcal por día"
              inputMode="numeric"
              autoComplete="off"
              value={text}
              onChange={(e) => change(e.target.value)}
              onFocus={(e) => e.target.select()}
              aria-invalid={invalid}
              aria-describedby={invalid ? 'objetivo-error' : undefined}
              // la línea dice dónde escribir cuando está vacío
              className="w-full min-w-0 border-b-2 border-line2 bg-transparent text-center font-display text-[56px] font-bold leading-none text-fg aria-[invalid=true]:border-warn"
            />
            <span aria-hidden="true" className="text-muted">kcal por día</span>
          </div>
          <StepButton label="50 más" more disabled={more === undefined} onClick={() => change(more!)} />
        </div>
        {invalid && <p id="objetivo-error" role="alert" className="m-0 text-center text-sm text-warn">{GOAL_ERROR}</p>}
      </div>
      <p className="m-0 text-[15px] text-soft">Poné el número que te dio tu nutricionista o el que ya venís usando. La app no lo calcula ni lo recomienda.</p>
      <p className="m-0 text-[15px] text-muted">Vale desde hoy. Los días anteriores quedan con el objetivo que tenían.</p>

      <SaveFooter saving={saving} submitLabel="Guardar">
        {current !== undefined && (
          <button type="button" onClick={() => void save()} className={cancelButton}>Usar sin objetivo</button>
        )}
      </SaveFooter>
    </form>
  )
}
