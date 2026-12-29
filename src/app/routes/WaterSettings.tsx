import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { FETCHING_TEXT } from '../../components/cloudTexts'
import { FoodPage } from '../../components/food/FoodPage'
import { SaveFooter, useSaving } from '../../components/food/Saving'
import { StepButton } from '../../components/food/StepButton'
import { NotFetchedNotice } from '../../components/NotFetchedNotice'
import { ScreenHeader } from '../../components/ScreenHeader'
import { cancelButton } from '../../components/Sheet'
import { useFirstSync, useToday } from '../../data/hooks'
import type { WaterSettingsChange } from '../../data/repositories'
import { useRepos } from '../../data/ReposProvider'
import { useWaterGoals } from '../../data/waterHooks'
import { localDay } from '../../domain/food/days'
import { formatInt } from '../../domain/food/numbers'
import {
  GOAL_ERROR, parseSize, parseWaterGoal, SIZE_ERROR, sizesOf, stepWaterGoal, waterGoalFor, type Sizes,
} from '../../domain/water'
import { stepsBack } from '../foodPaths'
import { WATER_PATH } from '../waterPaths'

export function WaterSettings() {
  const today = useToday()
  const { state } = useLocation()
  const goals = useWaterGoals()

  return (
    <FoodPage>
      <ScreenHeader title="Ajustes de agua" back={WATER_PATH} backLabel="Volver" pop={stepsBack(state) > 0} />
      {goals
        ? <SettingsForm goal={waterGoalFor(goals, today)} sizes={sizesOf(goals)} />
        : <p aria-busy="true" className="m-0 text-muted">Cargando…</p>}
    </FoodPage>
  )
}

type Field = 'objetivo' | 'vaso' | 'botella'

function SettingsForm({ goal, sizes }: { goal?: number; sizes: Sizes }) {
  const repo = useRepos().water
  const navigate = useNavigate()
  const { state } = useLocation()
  const saving = useSaving()
  // sin traer la cuenta, "vacío" podría querer decir "todavía no llegó": guardar pisaría lo de la cuenta
  const firstSync = useFirstSync()
  const blocked = firstSync !== 'done'
  // sin tocar, cada campo muestra lo vigente; lo que llegue de otro lado no pisa lo escrito
  const [typed, setTyped] = useState<Partial<Record<Field, string>>>({})
  const [invalid, setInvalid] = useState<Field>()
  const goalText = typed.objetivo ?? (goal === undefined ? '' : formatInt(goal))
  const glassText = typed.vaso ?? String(sizes.glassMl)
  const bottleText = typed.botella ?? String(sizes.bottleMl)
  const [less, more] = [stepWaterGoal(goalText, -1), stepWaterGoal(goalText, 1)]

  const change = (field: Field, text: string) => {
    setTyped((t) => ({ ...t, [field]: text }))
    setInvalid(undefined)
  }

  const store = (settings: WaterSettingsChange) =>
    saving.run(async () => {
      await repo.saveSettings(localDay(new Date()), settings)
      return () => (stepsBack(state) > 0 ? navigate(-1) : navigate(WATER_PATH, { replace: true }))
    })

  function fail(form: HTMLFormElement, field: Field) {
    setInvalid(field)
    ;(form.elements.namedItem(field) as HTMLInputElement).focus()
  }

  /** Lo que haya que guardar de los tamaños; si uno no vale, lo marca y devuelve `undefined`. */
  function readSizes(form: HTMLFormElement): Pick<WaterSettingsChange, 'sizes'> | undefined {
    const glassMl = parseSize(glassText)
    if (glassMl === undefined) return void fail(form, 'vaso')
    const bottleMl = parseSize(bottleText)
    if (bottleMl === undefined) return void fail(form, 'botella')
    return glassMl !== sizes.glassMl || bottleMl !== sizes.bottleMl ? { sizes: { glassMl, bottleMl } } : {}
  }

  /** Quita el objetivo y guarda los tamaños que se hayan cambiado. */
  function removeGoal(form: HTMLFormElement) {
    saving.clearFailure()
    const changed = readSizes(form)
    if (changed) void store({ goal: null, ...changed })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (blocked) return
    saving.clearFailure()
    const form = event.currentTarget
    // sin objetivo vigente, vacío es "sigue sin objetivo"; con uno, para quitarlo está el otro botón
    const nextGoal = goal === undefined && goalText.trim() === '' ? undefined : parseWaterGoal(goalText)
    if (nextGoal === undefined && !(goal === undefined && goalText.trim() === '')) return fail(form, 'objetivo')
    const changed = readSizes(form)
    if (!changed) return

    // solo lo que se cambió: guardar el vaso no tiene que reescribir el objetivo
    void store({
      ...(typed.objetivo !== undefined && nextGoal !== undefined && nextGoal !== goal && { goal: nextGoal }),
      ...changed,
    })
  }

  const sizeField = (name: 'vaso' | 'botella', label: string, text: string) => (
    <div className="flex flex-col gap-1">
      <label className="flex items-center justify-between gap-3">
        <span className="font-semibold">{label}</span>
        <input
          name={name}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={(e) => change(name, e.target.value)}
          onFocus={(e) => e.target.select()}
          aria-invalid={invalid === name}
          className="h-12 w-28 rounded-xl border border-line bg-ground text-center text-lg font-bold text-fg aria-[invalid=true]:border-warn"
        />
      </label>
      {invalid === name && <p role="alert" className="m-0 text-sm text-warn">{SIZE_ERROR}</p>}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface px-4 py-5">
        <div className="flex items-center gap-2">
          <StepButton label="250 menos" disabled={less === undefined} onClick={() => change('objetivo', less!)} />
          <div className="flex min-w-0 flex-1 flex-col items-center">
            <input
              name="objetivo"
              aria-label="Objetivo por día (ml)"
              inputMode="numeric"
              autoComplete="off"
              value={goalText}
              onChange={(e) => change('objetivo', e.target.value)}
              onFocus={(e) => e.target.select()}
              aria-invalid={invalid === 'objetivo'}
              className="w-full min-w-0 border-b-2 border-line2 bg-transparent text-center font-display text-[56px] font-bold leading-none text-fg aria-[invalid=true]:border-warn"
            />
            <span aria-hidden="true" className="text-muted">ml por día</span>
          </div>
          <StepButton label="250 más" more disabled={more === undefined} onClick={() => change('objetivo', more!)} />
        </div>
        {invalid === 'objetivo' && <p role="alert" className="m-0 text-center text-sm text-warn">{GOAL_ERROR}</p>}
      </div>
      <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
        {sizeField('vaso', 'Vaso (ml)', glassText)}
        {sizeField('botella', 'Botella (ml)', bottleText)}
      </div>
      <p className="m-0 text-[15px] text-soft">Poné el objetivo que te hayan indicado o el que quieras seguir. La app no lo calcula ni lo recomienda.</p>
      <p className="m-0 text-[15px] text-muted">Vale desde hoy. Los días anteriores quedan como estaban.</p>
      {firstSync === 'waiting' && <p aria-busy="true" className="m-0 text-muted">{FETCHING_TEXT}</p>}
      {firstSync === 'failed' && <NotFetchedNotice />}

      <SaveFooter saving={saving} submitLabel="Guardar" disabled={blocked}>
        {goal !== undefined && (
          <button type="button" disabled={blocked} onClick={(e) => removeGoal(e.currentTarget.form!)} className={`${cancelButton} disabled:opacity-40`}>
            Usar sin objetivo
          </button>
        )}
      </SaveFooter>
    </form>
  )
}
