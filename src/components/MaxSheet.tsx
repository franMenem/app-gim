import { useEffect, useRef, useState, type FormEvent } from 'react'
import { bodyFrom, farWeight, isStale, rmOf } from '../domain/bodyweight'
import { localDay } from '../domain/reminders'
import { proposalFor } from '../domain/rm'
import { useRepos } from '../data/ReposProvider'
import { loadEffects } from '../domain/load'
import type { Estimate } from '../domain/rm'
import { formatWeight, parseWeight } from '../domain/text'
import type { BodyWeight, ExerciseMax, SetLog } from '../domain/types'
import { formatDayMonth } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { useVisibleArea } from '../lib/useVisibleArea'
import { WeightDoubt } from './WeightDoubt'

type Props = {
  exerciseName: string
  /** RM vigente, si hay. */
  currentKg?: number
  /** Si viene, el campo arranca con este valor y se muestra de qué serie sale. Para "Cambiar" no se pasa. */
  estimate?: Estimate
  /** Columna `carga` de los ítems con este ejercicio, para contar qué kilos cambian. */
  targetLoads: Array<string | undefined>
  week?: number
  /** Solo en un ejercicio con peso corporal; entonces `currentKg` es el lastre de hoy. */
  bodyweight?: {
    weights: BodyWeight[]
    current?: ExerciseMax
    /** Las series del ejercicio, para recalcular el estimado con el peso. */
    logs: SetLog[]
    /** Se abrió con "Revisar": pasar un RM solo de lastre a uno que cuenta el cuerpo. */
    review?: boolean
  }
  /** Al cancelar y también después de guardar. */
  onClose: () => void
}

export const ROUGH_ESTIMATE = 'Con más de 10 repeticiones el cálculo es menos preciso.'
const INVALID = 'Escribí el RM con números, por ejemplo 72,5.'
const INVALID_WEIGHT = 'Escribí tu peso en kilos, entre 20 y 400.'
const NEEDS_WEIGHT = 'Poné tu peso de hoy o marcá que sigue igual.'
const SAVE_FAILED = 'No se pudo guardar el RM. Probá de nuevo.'
const MAX_KG = 1000

/** Contando el cuerpo, 0 vale: es el propio peso. */
function parseMax(text: string, zero: boolean): number | undefined {
  const kg = parseWeight(text)
  return typeof kg === 'number' && (kg > 0 || (zero && kg === 0)) && kg <= MAX_KG ? kg : undefined
}

export function parseBodyKg(text: string): number | undefined {
  const kg = parseWeight(text)
  return typeof kg === 'number' && kg >= 20 && kg <= 400 ? kg : undefined
}

/** Hoja para cargar o cambiar el RM de un ejercicio. Anclada arriba, como `SetEditor`. */
export function MaxSheet({ exerciseName, currentKg, estimate: offered, targetLoads, week, bodyweight, onClose }: Props) {
  const { maxes, profile } = useRepos()
  const [now] = useState(() => new Date())
  // si se abrió sin ningún peso cargado, se puede escribir acá
  const [asksWeight] = useState(() => bodyweight !== undefined && bodyweight.weights.length === 0)
  const [weightText, setWeightText] = useState('')
  // el peso con el que se abrió: si es viejo, antes de guardar se pide el de hoy
  const [used] = useState(() => {
    const today = localDay(now)
    const weights = [...(bodyweight?.weights ?? [])].sort((a, b) => a.day.localeCompare(b.day))
    return weights.filter((w) => w.day <= today).pop() ?? weights[0]
  })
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
  // con el peso recién escrito, el estimado cambia
  const estimate = typedKg !== undefined && (offered || !current) ? proposalFor(bodyweight!.logs, undefined, now, body) : offered
  // contra qué se compara: con "Revisar", lo que se ve hoy, que es solo el lastre
  const shown = review ? rmOf(current, undefined) : rmOf(current, body)
  const beforeKg = bodyweight ? (review ? current.weightKg : (shown.lastreKg ?? currentKg)) : currentKg
  /** "Revisar" de un RM estimado: el mismo cálculo con las series de los últimos 90 días, contando el cuerpo. */
  const again = review && current.source === 'estimated' && body ? proposalFor(bodyweight!.logs, undefined, now, body) : undefined
  const [usedAgain, setUsedAgain] = useState(false)
  const initialKg = estimate?.kg ?? (review ? current.weightKg : beforeKg)
  const initial = initialKg === undefined ? '' : formatWeight(initialKg)
  const [typed, setText] = useState<string>()
  const text = typed ?? initial
  const untouched = typed === undefined && weightText === '' && !keeps
  const near = bodyweight && !keeps && typedKg !== undefined ? farWeight(bodyweight.weights, localDay(now), typedKg) : undefined
  /** `asked`: se muestra la pregunta. El peso que ya se confirmó no se vuelve a preguntar. */
  const [asked, setAsked] = useState(false)
  const [sure, setSure] = useState<number>()
  const askedAt = useRef(0)
  const [error, setError] = useState<string>()
  const saving = useRef(false)
  // aparece bajo el dedo: el segundo toque de un toque doble no puede guardar ni cerrar
  const shownAt = useRef(Date.now())
  const justOpened = () => Date.now() - shownAt.current < DOUBLE_TAP_MS
  const input = useRef<HTMLInputElement>(null)
  const area = useVisibleArea()
  const title = `Tu RM de ${exerciseName}`
  const kg = parseMax(text, body !== undefined)
  /** "Cambiar" y guardar lo mismo no suma una fila, salvo que falte ayuda: 0 dice que el máximo es el propio peso. */
  const same = !estimate && !review && kg === beforeKg && shown.missingKg === undefined
  const before = bodyweight ? shown.base : currentKg
  const after = kg === undefined ? undefined : body ? { totalKg: kg + body.nowKg, bodyKg: body.nowKg } : kg
  const effects = after === undefined || same ? [] : loadEffects(targetLoads, week, before, after)

  // quién tenía el foco antes de que la hoja se lo lleve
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
    // con estimado, guardar ese número sí es una decisión
    if (same && typedKg === undefined) return onClose()
    if (near && sure !== typedKg) {
      askedAt.current = Date.now()
      setError(undefined)
      return setAsked(true)
    }
    // un toque doble no crea dos filas: solo se vuelve a permitir si falló
    if (saving.current) return
    saving.current = true
    setError(undefined)
    const source = review && kg === current.weightKg ? current.source
      : kg === estimate?.kg || (usedAgain && kg === again?.kg) ? 'estimated' : 'manual'
    try {
      // el peso se guarda aunque el RM no cambie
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
                <input value={weightText} onChange={(e) => { setWeightText(e.target.value); setAsked(false) }} inputMode="decimal" aria-describedby="ayuda-peso" className="h-14 rounded-xl border border-line bg-ground px-3 text-xl font-semibold text-fg" />
              </label>
              <span id="ayuda-peso" className="text-sm text-muted">Opcional. Se guarda también en tu perfil.</span>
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
              {effects.map((line) => <p key={line} className="m-0">{line}</p>)}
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
