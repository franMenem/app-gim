import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FoodPage } from '../../components/food/FoodPage'
import { SaveFooter, useSaving } from '../../components/food/Saving'
import { StepButton } from '../../components/food/StepButton'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton } from '../../components/Sheet'
import { useGoals } from '../../data/foodHooks'
import { useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { localDay } from '../../domain/food/days'
import { GOAL_ERROR, goalFor, parseGoal, stepGoal } from '../../domain/food/goal'
import { formatInt } from '../../domain/food/numbers'
import { stepsBack } from '../foodPaths'

export function FoodGoal() {
  const today = useToday()
  const { state } = useLocation()
  const goals = useGoals()

  return (
    <FoodPage>
      <ScreenHeader title="Objetivo del día" back="/comida" backLabel="Volver a Comida" pop={stepsBack(state) > 0} />
      {goals ? <GoalForm current={goalFor(goals, today)} /> : <p aria-busy="true" className="m-0 text-muted">Cargando…</p>}
    </FoodPage>
  )
}

function GoalForm({ current }: { current?: number }) {
  const repo = useRepos().food
  const navigate = useNavigate()
  const { state } = useLocation()
  const saving = useSaving()
  // untouched, it shows the current one; what arrives from elsewhere does not overwrite what was typed
  const [typed, setTyped] = useState<string>()
  const [invalid, setInvalid] = useState(false)
  const text = typed ?? (current === undefined ? '' : formatInt(current))
  const [less, more] = [stepGoal(text, -1), stepGoal(text, 1)]

  const change = (next: string) => {
    setTyped(next)
    setInvalid(false)
  }

  /** It applies from the day it is saved. Without `kcal`, no goal. */
  const save = (kcal?: number) =>
    saving.run(async () => {
      await repo.setGoal(localDay(new Date()), kcal)
      // like the arrow: the goal is not a log entry, so if it is time to go back to today, we go back
      return () => (stepsBack(state) > 0 ? navigate(-1) : navigate('/comida', { replace: true }))
    })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    saving.clearFailure()
    const kcal = parseGoal(text)
    if (kcal !== undefined) return void save(kcal)
    setInvalid(true)
    ;(event.currentTarget.elements.namedItem('kcal') as HTMLInputElement).focus()
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface px-4 py-5">
        <div className="flex items-center gap-2">
          <StepButton label="50 menos" disabled={less === undefined} onClick={() => change(less!)} />
          <div className="flex min-w-0 flex-1 flex-col items-center">
            <input
              name="kcal"
              aria-label="kcal por día"
              inputMode="numeric"
              autoComplete="off"
              value={text}
              onChange={(e) => change(e.target.value)}
              onFocus={(e) => e.target.select()}
              aria-invalid={invalid}
              aria-describedby={invalid ? 'goal-error' : undefined}
              // the underline shows where to type when it is empty
              className="w-full min-w-0 border-b-2 border-line2 bg-transparent text-center font-display text-[56px] font-bold leading-none text-fg aria-[invalid=true]:border-warn"
            />
            <span aria-hidden="true" className="text-muted">kcal por día</span>
          </div>
          <StepButton label="50 más" more disabled={more === undefined} onClick={() => change(more!)} />
        </div>
        {invalid && <p id="goal-error" role="alert" className="m-0 text-center text-sm text-warn">{GOAL_ERROR}</p>}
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
