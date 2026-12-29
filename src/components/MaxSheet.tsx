import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRepos } from '../data/ReposProvider'
import { loadEffects } from '../domain/load'
import { SlashBreaks } from './SlashBreaks'
import type { Estimate } from '../domain/rm'
import { formatWeight, parseWeight } from '../domain/text'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { useVisibleArea } from '../lib/useVisibleArea'

type Props = {
  exerciseName: string
  /** RM vigente, si hay. */
  currentKg?: number
  /** Si viene, el campo arranca con este valor y se muestra de qué serie sale. Para "Cambiar" no se pasa. */
  estimate?: Estimate
  /** Columna `carga` de los ítems con este ejercicio, para contar qué kilos cambian. */
  targetLoads: Array<string | undefined>
  week?: number
  /** Al cancelar y también después de guardar. */
  onClose: () => void
}

export const ROUGH_ESTIMATE = 'Con más de 10 repeticiones el cálculo es menos preciso.'
const INVALID = 'Escribí el RM con números, por ejemplo 72,5.'
const SAVE_FAILED = 'No se pudo guardar el RM. Probá de nuevo.'
const MAX_KG = 1000

function parseMax(text: string): number | undefined {
  const kg = parseWeight(text)
  return typeof kg === 'number' && kg > 0 && kg <= MAX_KG ? kg : undefined
}

/** Hoja para cargar o cambiar el RM de un ejercicio. Anclada arriba, como `SetEditor`. */
export function MaxSheet({ exerciseName, currentKg, estimate, targetLoads, week, onClose }: Props) {
  const { maxes } = useRepos()
  const [initial] = useState(() => {
    const kg = estimate?.kg ?? currentKg
    return kg === undefined ? '' : formatWeight(kg)
  })
  const [text, setText] = useState(initial)
  const [error, setError] = useState<string>()
  const saving = useRef(false)
  // aparece bajo el dedo: el segundo toque de un toque doble no puede guardar ni cerrar
  const shownAt = useRef(Date.now())
  const justOpened = () => Date.now() - shownAt.current < DOUBLE_TAP_MS
  const input = useRef<HTMLInputElement>(null)
  const area = useVisibleArea()
  const title = `Tu RM de ${exerciseName}`
  const kg = parseMax(text)
  const effects = kg === undefined ? [] : loadEffects(targetLoads, week, currentKg, kg)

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
    if (kg === undefined) return setError(INVALID)
    // "Cambiar" y guardar lo mismo no suma una fila; con estimado, guardar ese número sí es una decisión
    if (!estimate && kg === currentKg) return onClose()
    // un toque doble no crea dos filas: solo se vuelve a permitir si falló
    if (saving.current) return
    saving.current = true
    setError(undefined)
    try {
      await maxes.add({ exerciseName, weightKg: kg, source: kg === estimate?.kg ? 'estimated' : 'manual' })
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
      onClick={() => { if (!justOpened() && text === initial) onClose() }}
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
            Es el peso máximo que podés levantar una sola vez. Usá los mismos kilos que anotás en las series. Si no lo sabés, usá el estimado: no hace falta probar tu máximo.
          </p>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
            RM (kg)
            <input ref={input} value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" className="h-14 rounded-xl border border-line bg-ground px-3 text-xl font-semibold text-fg" />
          </label>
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
