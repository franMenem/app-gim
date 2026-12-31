import { useRef, useState, type FormEvent } from 'react'
import { useRepos } from '../data/ReposProvider'
import { farWeight } from '../domain/bodyweight'
import { formatWeight } from '../domain/text'
import type { BodyWeight } from '../domain/types'
import { formatDayMonth } from '../lib/format'
import { DOUBLE_TAP_MS } from '../lib/touch'
import { parseBodyKg } from './MaxSheet'
import { WeightDoubt } from './WeightDoubt'

/** In a closing proposal, when the last weight is old: today's, either typed or "sigue igual". */
export function ProposalWeight({ used, weights, today, onSaved }: { used: BodyWeight; weights: BodyWeight[]; today: string; onSaved(): void }) {
  const { profile } = useRepos()
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const [doubt, setDoubt] = useState<{ kg: number; near: BodyWeight }>()
  const doubtedAt = useRef(0)

  async function store(kg: number) {
    setError(undefined)
    setDoubt(undefined)
    onSaved()
    try {
      await profile.setWeight(today, kg)
    } catch {
      setError('No se pudo guardar. Probá de nuevo.')
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    const kg = parseBodyKg(text)
    if (kg === undefined) return setError('Escribí tu peso en kilos, entre 20 y 400.')
    const near = farWeight(weights, today, kg)
    if (!near) return void store(kg)
    doubtedAt.current = Date.now()
    setError(undefined)
    setDoubt({ kg, near })
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      {/* noon of that day, so that the time zone does not shift it to the previous one */}
      <p className="m-0 text-sm text-warn">{`Tu último peso es de ${formatWeight(used.kg)} kg, del ${formatDayMonth(`${used.day}T12:00:00`)}: hace más de un mes.`}</p>
      <label className="flex flex-col gap-1.5 text-sm font-semibold text-muted">
        Tu peso de hoy (kg)
        <input value={text} onChange={(e) => { setText(e.target.value); setDoubt(undefined) }} inputMode="decimal" className="h-12 min-w-0 rounded-xl border border-line bg-ground px-3 text-base font-semibold text-fg" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="submit" className="min-h-11 rounded-xl border border-accent font-bold text-accent">Guardar peso</button>
        <button type="button" onClick={() => void store(used.kg)} className="min-h-11 rounded-xl border border-line2 font-semibold">{`Sigue igual: ${formatWeight(used.kg)} kg`}</button>
      </div>
      {doubt && (
        <WeightDoubt near={doubt.near} kg={doubt.kg} onConfirm={() => { if (Date.now() - doubtedAt.current >= DOUBLE_TAP_MS) void store(doubt.kg) }} />
      )}
      {error && <p role="alert" className="m-0 text-sm font-semibold text-warn">{error}</p>}
    </form>
  )
}
