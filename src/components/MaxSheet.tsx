import { useEffect, useRef, useState, type FormEvent } from 'react'
import { bodyFrom, farWeight, isStale, rmOf, weightOn } from '../domain/bodyweight'
import { localDay } from '../domain/reminders'
import { proposalFor } from '../domain/rm'
import { useRepos } from '../data/ReposProvider'
import { loadEffects } from '../domain/load'
import { SlashBreaks } from './SlashBreaks'
import type { Estimate } from '../domain/rm'
import { formatWeight, parseWeight } from '../domain/text'
import type { BodyWeight, ExerciseMax, SetLog } from '../domain/types'
import { formatDayMonth } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { useVisibleArea } from '../lib/useVisibleArea'
import { WeightDoubt } from './WeightDoubt'

type Props = {
  exerciseName: string
  /** Current 1RM, if any. */
  currentKg?: number
  /**
   * If given, the field starts with this value and it shows which set it comes from. For "Cambiar" it is not passed.
   */
  estimate?: Estimate
  /** The `carga` column of the items with this exercise, to count which kilos change. */
  targetLoads: Array<string | undefined>
  week?: number
  /** Only in a bodyweight exercise; then `currentKg` is today's added weight. */
  bodyweight?: {
    weights: BodyWeight[]
    current?: ExerciseMax
    /** The exercise's sets, to recompute the estimate with the weight. */
    logs: SetLog[]
    /** It was opened with "Revisar": turn a 1RM of added weight only into one that counts the body. */
    review?: boolean
  }
  /** On cancelling and also after saving. */
  onClose: () => void
}

export const ROUGH_ESTIMATE = 'Con más de 10 repeticiones el cálculo es menos preciso.'
const INVALID = 'Escribí el RM con números, por ejemplo 72,5.'
const INVALID_WEIGHT = 'Escribí tu peso en kilos, entre 20 y 400.'
const NEEDS_WEIGHT = 'Poné tu peso de hoy o marcá que sigue igual.'
const SAVE_FAILED = 'No se pudo guardar el RM. Probá de nuevo.'
const MAX_KG = 1000

/** Counting the body, 0 is valid: it is one's own weight. */
function parseMax(text: string, zero: boolean): number | undefined {
  const kg = parseWeight(text)
  return typeof kg === 'number' && (kg > 0 || (zero && kg === 0)) && kg <= MAX_KG ? kg : undefined
}

export function parseBodyKg(text: string): number | undefined {
  const kg = parseWeight(text)
  return typeof kg === 'number' && kg >= 20 && kg <= 400 ? kg : undefined
}

/** Sheet to enter or change the 1RM of an exercise. Anchored at the top, like `SetEditor`. */
export function MaxSheet({ exerciseName, currentKg, estimate: offered, targetLoads, week, bodyweight, onClose }: Props) {
  const { maxes, profile } = useRepos()
  const [now] = useState(() => new Date())
  // if it was opened with no weight entered, it can be typed here
  const [asksWeight] = useState(() => bodyweight !== undefined && bodyweight.weights.length === 0)
  const [weightText, setWeightText] = useState('')
  // the weight it was opened with: if it is old, today's is asked for before saving
  const [used] = useState(() => weightOn(bodyweight?.weights ?? [], localDay(now)))
  const [stale] = useState(() => used !== undefined && isStale(used, localDay(now)))
  const [keeps, setKeeps] = useState(false)
  const writesWeight = asksWeight || stale
  const typedKg = keeps ? used?.kg : writesWeight ? parseBodyKg(weightText) : undefined
  const body = bodyweight && bodyFrom(
    typedKg === undefined
      ? bodyweight.weights
      : [...bodyweight.weights, { id: localDay(now), day: localDay(now), kg: typedKg, createdAt: '', updatedAt: '' }],
    now,
  )
  const current = bodyweight?.current
  const review = !!bodyweight?.review && current !== undefined
  // with the just-typed weight, the estimate changes
  const estimate = typedKg !== undefined && (offered || !current) ? proposalFor(bodyweight!.logs, undefined, now, body) : offered
  // what it is compared against: with "Revisar", what is seen today, which is the added weight only
  const shown = review ? rmOf(current, undefined) : rmOf(current, body)
  const beforeKg = bodyweight ? (review ? current.weightKg : (shown.addedKg ?? currentKg)) : currentKg
  /** "Revisar" of an estimated 1RM: the same calculation with the sets of the last 90 days, counting the body. */
  const again = review && current.source === 'estimated' && body ? proposalFor(bodyweight!.logs, undefined, now, body) : undefined
  const [usedAgain, setUsedAgain] = useState(false)
  const initialKg = estimate?.kg ?? (review ? current.weightKg : beforeKg)
  const initial = initialKg === undefined ? '' : formatWeight(initialKg)
  const [typed, setText] = useState<string>()
  const text = typed ?? initial
  const untouched = typed === undefined && weightText === '' && !keeps
  const near = bodyweight && !keeps && typedKg !== undefined ? farWeight(bodyweight.weights, localDay(now), typedKg) : undefined
  /** `asked`: the question is shown. A weight that was already confirmed is not asked about again. */
  const [asked, setAsked] = useState(false)
  const [sure, setSure] = useState<number>()
  const askedAt = useRef(0)
  const [error, setError] = useState<string>()
  const saving = useRef(false)
  // it appears under the finger: the second tap of a double tap can neither save nor close
  const shownAt = useRef(Date.now())
  const justOpened = () => Date.now() - shownAt.current < DOUBLE_TAP_MS
  const input = useRef<HTMLInputElement>(null)
  const area = useVisibleArea()
  const title = `Tu RM de ${exerciseName}`
  const kg = parseMax(text, body !== undefined)
  /** "Cambiar" and saving the same adds no row, unless assistance is needed: 0 says the max is one's own weight. */
  const same = !estimate && !review && kg === beforeKg && shown.missingKg === undefined
  const before = bodyweight ? shown.base : currentKg
  const after = kg === undefined ? undefined : body ? { totalKg: kg + body.nowKg, bodyKg: body.nowKg } : kg
  const effects = after === undefined || same ? [] : loadEffects(targetLoads, week, before, after)

  // what had the focus before the sheet takes it
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useEffect(() => {
    input.current?.focus()
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [opener])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (justOpened()) return
    if (writesWeight && !keeps && weightText.trim() !== '' && typedKg === undefined) return setError(INVALID_WEIGHT)
    if (stale && typedKg === undefined) return setError(NEEDS_WEIGHT)
    if (kg === undefined) return setError(INVALID)
    // with an estimate, saving that number is indeed a decision
    if (same && typedKg === undefined) return onClose()
    if (near && sure !== typedKg) {
      askedAt.current = Date.now()
      setError(undefined)
      return setAsked(true)
    }
    // a double tap does not create two rows: it is only allowed again if it failed
    if (saving.current) return
    saving.current = true
    setError(undefined)
    const source = review && kg === current.weightKg ? current.source
      : kg === estimate?.kg || (usedAgain && kg === again?.kg) ? 'estimated' : 'manual'
    try {
      // the weight is saved even if the 1RM does not change
      if (typedKg !== undefined) await profile.setWeight(localDay(now), typedKg)
      if (!same) await maxes.add({ exerciseName, weightKg: kg, source, countsBody: body !== undefined })
    } catch {
      saving.current = false
      return setError(SAVE_FAILED)
    }
    onClose()
  }

  return (
    <div
      className="fixed inset-x-0 top-0 z-30 flex h-dvh items-start bg-black/60"
      style={area}
      onClick={() => { if (!justOpened() && untouched) onClose() }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(e) => void submit(e)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className="mx-auto flex max-h-full w-full max-w-[480px] flex-col gap-3 rounded-b-3xl border border-line bg-surface px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))]"
      >
        <div data-scroll className="-m-1 flex min-h-0 flex-col gap-3 overflow-y-auto p-1">
          <h2 className="m-0 font-display text-[26px] font-bold leading-[1.1]">{title}</h2>
          <p className="m-0 text-[15px] text-muted">
            {bodyweight
              ? 'Escribí solo el lastre del máximo que podés levantar una vez. Con 0, es tu propio peso.'
              : 'Es el peso máximo que podés levantar una sola vez. Usá los mismos kilos que anotás en las series. Si no lo sabés, usá el estimado: no hace falta probar tu máximo.'}
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
            {bodyweight ? 'RM de lastre (kg)' : 'RM (kg)'}
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" className="h-14 rounded-xl border border-line bg-ground px-3 text-xl font-semibold text-fg" />
          </label>
          {!review && shown.missingKg !== undefined && (
            <p className="m-0 text-sm text-soft">Guardar 0 quiere decir que tu máximo de hoy es tu propio peso.</p>
          )}
          {used && !writesWeight && (
            <p className="m-0 text-sm text-soft">{`Calculo con tu peso de ${formatWeight(used.kg)} kg, del ${formatDayMonth(`${used.day}T12:00:00`)}.`}</p>
          )}
          {stale && used && (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-sm text-warn">{`Tu último peso es de ${formatWeight(used.kg)} kg, del ${formatDayMonth(`${used.day}T12:00:00`)}: hace más de un mes.`}</p>
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
                Tu peso de hoy (kg)
                <input value={keeps ? formatWeight(used.kg) : weightText} disabled={keeps} onChange={(e) => { setWeightText(e.target.value); setAsked(false) }} inputMode="decimal" className="h-14 rounded-xl border border-line bg-ground px-3 text-xl font-semibold text-fg disabled:opacity-40" />
              </label>
              <label className="flex min-h-11 items-center gap-2.5 text-[15px] font-semibold">
                <input type="checkbox" checked={keeps} onChange={(e) => { setKeeps(e.target.checked); setAsked(false) }} className="h-5 w-5 text-base" />
                {`Sigue igual: ${formatWeight(used.kg)} kg`}
              </label>
            </div>
          )}
          {asksWeight && (
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
                Tu peso (kg)
                <input value={weightText} onChange={(e) => { setWeightText(e.target.value); setAsked(false) }} inputMode="decimal" aria-describedby="weight-help" className="h-14 rounded-xl border border-line bg-ground px-3 text-xl font-semibold text-fg" />
              </label>
              <span id="weight-help" className="text-sm text-muted">Opcional. Se guarda también en tu perfil.</span>
            </div>
          )}
          {again && (
            <button
              type="button"
              onClick={() => { setText(formatWeight(again.kg)); setUsedAgain(true) }}
              className="min-h-12 rounded-xl border border-accent px-3 py-2 text-sm font-bold text-accent"
            >
              {`Usar ${formatWeight(again.kg)} kg · estimado con ${formatWeight(again.weightKg)} kg × ${again.reps}`}
            </button>
          )}
          {estimate && (
            <div className="flex flex-col gap-1 rounded-xl bg-surface2 px-3.5 py-3 text-sm text-soft">
              <span>{`Estimado con ${formatWeight(estimate.weightKg)} kg × ${estimate.reps}`}</span>
              {estimate.rough && <span className="text-warn">{ROUGH_ESTIMATE}</span>}
            </div>
          )}
          {effects.length > 0 && (
            <div aria-live="polite" className="flex flex-col gap-1 rounded-xl border border-accent px-3.5 py-3 text-[15px] font-semibold">
              {effects.map((line) => <p key={line} className="m-0 min-w-0"><SlashBreaks text={line} /></p>)}
            </div>
          )}
          {asked && near && sure !== typedKg && (
            <WeightDoubt near={near} kg={typedKg!} onConfirm={() => { if (Date.now() - askedAt.current >= DOUBLE_TAP_MS) setSure(typedKg) }} />
          )}
          {error && <p role="alert" className="m-0 text-sm font-semibold text-warn">{error}</p>}
        </div>
        <div className="flex flex-none flex-col gap-2">
          <button type="submit" className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent">Guardar RM</button>
          <button type="button" onClick={onClose} className="h-12 rounded-xl border border-line font-semibold">Cancelar</button>
        </div>
      </form>
    </div>
  )
}
