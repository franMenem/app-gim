/** "Perfil": the injuries, the body weight and the exercises that count it. */
import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { InjurySheet } from '../../components/InjurySheet'
import { ListCard, ListRow } from '../../components/ListCard'
import { parseBodyKg } from '../../components/MaxSheet'
import { WeightDoubt } from '../../components/WeightDoubt'
import { ScreenHeader } from '../../components/ScreenHeader'
import { box, outline, primary, warnBox } from '../../components/accountStyles'
import { useCloudContext } from '../../data/cloudContext'
import { useBody, useExerciseNames, useInjuries, useToday } from '../../data/hooks'
import { useRepos } from '../../data/ReposProvider'
import { farWeight } from '../../domain/bodyweight'
import type { InjuryEntry } from '../../domain/pains'
import { formatWeight } from '../../domain/text'
import type { BodyWeight } from '../../domain/types'
import { formatShortDate } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'
import { useLiveQuery } from 'dexie-react-hooks'

const sectionTitle = 'm-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted'
const inputClass = 'h-12 min-w-0 rounded-xl border border-line bg-ground px-3 text-base font-semibold text-fg'
const FAILED = 'No se pudo guardar. Probá de nuevo.'

/** Noon of that day, so that the time zone does not shift it to the previous one. */
const dayLabel = (day: string) => formatShortDate(`${day}T12:00:00`)

export function Profile() {
  const { account } = useCloudContext()
  const injuries = useInjuries()

  return (
    <main className="mx-auto flex max-w-[480px] flex-col gap-6 px-5 pb-10 pt-6">
      <ScreenHeader title="Perfil" back="/cuenta" backLabel="Volver a Cuenta" pop={false} />
      <p className="m-0 text-sm text-muted">
        {account
          ? 'Son datos de salud. Se guardan en tu cuenta; quien administra la app puede verlos.'
          : 'Son datos de salud. Se guardan solo en este teléfono.'}
      </p>
      {injuries && <Injuries injuries={injuries} />}
      <Weights />
      <Marked />
    </main>
  )
}

function Injuries({ injuries }: { injuries: InjuryEntry[] }) {
  /** The one being edited; `null`, a new one. */
  const [editing, setEditing] = useState<InjuryEntry | null>()
  const active = injuries.filter((i) => i.isActive)
  const stopped = injuries.filter((i) => !i.isActive)

  return (
    <section aria-label="Lesiones" className="flex flex-col gap-2">
      <h2 className={sectionTitle}>Lesiones</h2>
      {injuries.length === 0 && <p className="m-0 text-sm text-muted">Si cargás una lesión, al terminar de entrenar te pregunto cómo quedó.</p>}
      {injuries.length > 0 && (
        <ListCard>
          {active.map((injury) => <ListRow key={injury.id} label={injury.name} chevron onClick={() => setEditing(injury)} />)}
          {stopped.map((injury) => <ListRow key={injury.id} label={`Sin preguntar: ${injury.name}`} chevron onClick={() => setEditing(injury)} />)}
        </ListCard>
      )}
      <button type="button" onClick={() => setEditing(null)} className={outline}>+ Agregar lesión</button>
      {editing !== undefined && <InjurySheet injury={editing ?? undefined} onClose={() => setEditing(undefined)} />}
    </section>
  )
}

function Weights() {
  const { profile } = useRepos()
  const today = useToday()
  const body = useBody()
  const marks = useLiveQuery(() => profile.marks(), [profile])
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<string>()
  const day = chosen ?? today
  const [error, setError] = useState<string>()
  const [showOlder, setShowOlder] = useState(false)
  /** The day about to be deleted, or all of them. */
  const [asking, setAsking] = useState<string>()
  const askedAt = useRef(0)
  /** The typed weight differs a lot from the closest one: it is asked about before saving. */
  const [doubt, setDoubt] = useState<{ day: string; kg: number; near: BodyWeight }>()
  const doubtedAt = useRef(0)

  if (!body) return null
  const [latest, ...older] = body.weights

  async function store(at: string, kg: number) {
    setDoubt(undefined)
    try {
      await profile.setWeight(at, kg)
      setText('')
      setChosen(undefined)
    } catch {
      setError(FAILED)
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const kg = parseBodyKg(text)
    if (kg === undefined) return setError('Escribí tu peso en kilos, entre 20 y 400.')
    if (!day || day > today) return setError('Elegí hoy o un día pasado.')
    setError(undefined)
    const near = farWeight(body!.weights, day, kg)
    if (!near) return store(day, kg)
    doubtedAt.current = Date.now()
    setDoubt({ day, kg, near })
  }

  /** The question appears under the finger: a double tap does not answer it. */
  const confirmWeight = () => {
    if (doubt && Date.now() - doubtedAt.current >= DOUBLE_TAP_MS) void store(doubt.day, doubt.kg)
  }

  const ask = (which: string) => {
    askedAt.current = Date.now()
    setAsking(which)
  }
  async function remove() {
    if (Date.now() - askedAt.current < DOUBLE_TAP_MS) return
    setAsking(undefined)
    try {
      await (asking === 'all' ? profile.removeAllWeights() : profile.removeWeight(asking!))
    } catch {
      setError(FAILED)
    }
  }

  const none = asking === 'all' || body.weights.length === 1
  const warning = !marks?.length
    ? (asking === 'all' ? '¿Borrar todos tus pesos?' : '¿Borrar este peso?')
    : none
      ? 'Los porcentajes vuelven a calcularse solo sobre el lastre: los kilos van a cambiar, y los RM de 0 kg dejan de contar.'
      : 'Pueden cambiar los kilos de tus ejercicios con peso corporal.'

  const row = (weight: BodyWeight) => (
    <li key={weight.id} className="flex min-h-14 items-center justify-between gap-3 py-1.5 pl-4 pr-1.5">
      <span className="font-semibold tabular-nums">{`${formatWeight(weight.kg)} kg · ${dayLabel(weight.day)}`}</span>
      <button type="button" aria-label={`Borrar el peso de ${formatWeight(weight.kg)} kg`} onClick={() => ask(weight.day)} className="h-11 flex-none px-3 text-sm font-semibold text-muted">
        Borrar
      </button>
    </li>
  )

  return (
    <section aria-label="Peso corporal" className="flex flex-col gap-2">
      <h2 className={sectionTitle}>Peso corporal</h2>
      {latest && <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-surface p-0">{row(latest)}{showOlder && older.map(row)}</ul>}
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-muted">
            Peso (kg)
            <input value={text} onChange={(e) => { setText(e.target.value); setDoubt(undefined) }} inputMode="decimal" className={inputClass} />
          </label>
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold text-muted">
            Fecha
            <input type="date" value={day} max={today} onChange={(e) => { setChosen(e.target.value); setDoubt(undefined) }} className={inputClass} />
          </label>
        </div>
        <button type="submit" className={primary}>Guardar peso</button>
      </form>
      {doubt && <WeightDoubt near={doubt.near} kg={doubt.kg} onConfirm={confirmWeight} />}
      {error && <p role="alert" className={warnBox}>{error}</p>}
      {older.length > 0 && (
        <button type="button" aria-expanded={showOlder} onClick={() => setShowOlder((v) => !v)} className={outline}>{`Anteriores (${older.length})`}</button>
      )}
      {latest && <button type="button" onClick={() => ask('all')} className="min-h-11 text-sm font-semibold text-warn">Borrar todos mis pesos</button>}
      {asking !== undefined && (
        <div role="group" aria-label="Confirmar el borrado" className={box}>
          <p className="m-0 text-sm font-semibold">{warning}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" autoFocus onClick={() => setAsking(undefined)} className={outline}>Cancelar</button>
            <button type="button" onClick={() => void remove()} className={primary}>Sí, borrar</button>
          </div>
        </div>
      )}
    </section>
  )
}

/** One row per exercise, with its current name. */
function Marked() {
  const { profile } = useRepos()
  const names = useExerciseNames()
  const marks = useLiveQuery(() => profile.marks(), [profile])
  if (!names || !marks) return null
  const rows = [...new Map(marks.map((m) => [names.keyOf(m.exerciseName), names.show(m.exerciseName)]))]
    .sort((a, b) => a[1].localeCompare(b[1], 'es'))

  return (
    <section aria-label="Ejercicios con peso corporal" className="flex flex-col gap-2">
      <h2 className={sectionTitle}>Ejercicios con peso corporal</h2>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-muted">Marcalos en la pantalla de cada ejercicio, desde Progreso.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-line rounded-2xl bg-surface p-0">
          {rows.map(([key, name]) => (
            <li key={key}>
              <Link to={`/historial/${encodeURIComponent(key)}`} state={{ name }} className="flex min-h-14 min-w-0 items-center px-4 py-2.5 font-semibold [overflow-wrap:anywhere]">{name}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
