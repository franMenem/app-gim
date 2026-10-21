import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatWeight, parseWeight } from '../domain/text'
import type { SetValues } from './SetCell'

type Props = {
  title: string
  timed: boolean
  initial: SetValues
  done: boolean
  onSave: (values: SetValues) => void
  onRemove: () => void
  onClose: () => void
}

/** Hoja para escribir el peso y las repeticiones (o la duración) de una serie. El peso acepta coma o punto. */
export function SetEditor({ title, timed, initial, done, onSave, onRemove, onClose }: Props) {
  const [weight, setWeight] = useState(initial.weightKg === undefined ? '' : formatWeight(initial.weightKg))
  const [amount, setAmount] = useState(String(timed ? (initial.durationSeconds ?? '') : (initial.reps ?? '')))
  const [error, setError] = useState<string>()
  const weightInput = useRef<HTMLInputElement>(null)

  useEffect(() => weightInput.current?.focus(), [])

  function submit(event: FormEvent) {
    event.preventDefault()
    const parsedWeight = parseWeight(weight)
    if (parsedWeight === 'invalid') return setError('Escribí el peso con números, por ejemplo 72,5.')
    const trimmed = amount.trim()
    if (trimmed !== '' && !/^\d+$/.test(trimmed)) {
      return setError(timed ? 'Escribí los segundos con números enteros.' : 'Escribí las repeticiones con números enteros.')
    }
    const values: SetValues = {}
    if (parsedWeight !== undefined) values.weightKg = parsedWeight
    if (trimmed !== '') values[timed ? 'durationSeconds' : 'reps'] = Number(trimmed)
    onSave(values)
  }

  const inputClass = 'h-14 rounded-xl border border-line bg-ground px-3 text-xl font-semibold text-fg'

  return (
    <div className="fixed inset-0 z-30 flex items-end bg-black/60" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className="mx-auto flex w-full max-w-[480px] flex-col gap-3 rounded-t-3xl border border-line bg-surface px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4"
      >
        <h2 className="m-0 text-lg font-bold">{title}</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
            Peso (kg)
            <input ref={weightInput} value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" placeholder="Sin peso" className={inputClass} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
            {timed ? 'Duración (segundos)' : 'Repeticiones'}
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className={inputClass} />
          </label>
        </div>
        {error && <p role="alert" className="m-0 text-sm font-semibold text-warn">{error}</p>}
        <button type="submit" className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent">Guardar</button>
        <div className={`grid gap-2 ${done ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {done && (
            <button type="button" onClick={onRemove} className="h-12 rounded-xl border border-line font-semibold text-warn">Destildar</button>
          )}
          <button type="button" onClick={onClose} className="h-12 rounded-xl border border-line font-semibold">Cancelar</button>
        </div>
      </form>
    </div>
  )
}
