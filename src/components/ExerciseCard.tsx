import { useState } from 'react'
import { rmLine } from '../domain/bodyweight'
import { formatPercent, formatPlannedKg, helpText, type PlannedLoad } from '../domain/load'
import type { RoutineItem } from '../domain/types'
import { formatWeight } from '../domain/text'
import { formatDose } from '../lib/format'
import { SlashBreaks } from './SlashBreaks'
import { SetCell, type SetState, type SetValues } from './SetCell'

export type SetView = { setNumber: number; state: SetState; values: SetValues }

export type ExerciseCardProps = {
  item: RoutineItem
  /** Name that is shown and under which the sets are saved (that of the alternative if it was swapped). */
  name: string
  /** Whether it is a different exercise from the routine's; without this, the text is compared. */
  swapped?: boolean
  /** "A1", "B2"… when the exercise is part of a group. */
  label?: string
  /** Explosive transfer style (second exercise of a group from the file). */
  power?: boolean
  sets: SetView[]
  /** Load computed from the percentage and the 1RM; without it the target's text is shown. */
  load?: PlannedLoad
  onLoadMax?: () => void
  /** Only if the exercise is marked as bodyweight. */
  bodyweight?: { needsWeight: boolean; oldRm: boolean; onReview: () => void }
  lastTimeText?: string
  restText?: string
  canJoin: boolean
  onTapSet: (setNumber: number) => void
  onLongPressSet: (setNumber: number) => void
  onHistory: () => void
  onHowTo?: () => void
  onSwap?: () => void
  onJoin?: () => void
  /** Undoes today's swap and goes back to the routine's exercise. */
  onUnswap?: () => void
}

const actionClass =
  'flex h-11 flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-line bg-transparent text-sm font-semibold text-fg'

const icon = (path: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
)

export function ExerciseCard(props: ExerciseCardProps) {
  const { item, name, label, power, sets, load, lastTimeText, restText, canJoin } = props
  const [noteOpen, setNoteOpen] = useState(false)
  const swapped = props.swapped ?? name !== item.name

  // with the computed kilos (or while waiting for the 1RM) the target goes on its own line
  const target = load?.state === 'ready' || load?.state === 'noMax' ? undefined : item.targetLoad && `Objetivo ${item.targetLoad}`
  const { bodyweight } = props
  const help = load?.state === 'ready' && load.body ? helpText(load) : undefined
  // 0 is not prefilled: it would store as data something the person did not say
  const askZero = !!bodyweight && !help && sets.some((set) => set.values.weightKg === undefined)
  const meta = [item.tempo && `Tempo ${item.tempo}`, target, restText].filter(Boolean).join(' · ')
  const metaClass = `text-sm ${power ? 'text-powersoft' : 'text-muted'}`

  return (
    <article aria-label={name} className={`flex flex-col gap-2.5 p-3.5 ${power ? 'bg-powerbg' : ''}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="m-0 min-w-0 text-[19px] font-bold [overflow-wrap:anywhere]">
          {label && <span className={`mr-1.5 font-display text-[15px] ${power ? 'text-powermuted' : 'text-muted'}`}>{label}</span>}
          {name}
        </h3>
        <span className={`font-display text-2xl font-bold ${power ? 'text-power' : 'text-accent'}`}>
          {formatDose(item.sets, item.reps)}
        </span>
      </div>

      {power && (
        <span className="self-start rounded border border-power px-1.5 py-0.5 font-display text-[13px] font-semibold uppercase tracking-[0.07em] text-power">
          Transferencia · explosivo
        </span>
      )}
      {swapped && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted">En lugar de {item.name}</span>
          {props.onUnswap && (
            <button
              type="button"
              aria-label={`Volver a ${item.name}`}
              onClick={props.onUnswap}
              className="flex h-11 items-center rounded-[10px] px-3 text-sm font-semibold text-accent"
            >
              Volver
            </button>
          )}
        </div>
      )}
      {meta && <span className={`min-w-0 ${metaClass}`}><SlashBreaks text={meta} /></span>}
      {load?.state === 'ready' && (
        <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
          <span className={`font-display text-2xl font-bold ${power ? 'text-power' : 'text-fg'}`}>{formatPlannedKg(load)}</span>
          <span className={`min-w-0 ${metaClass}`}>
            <SlashBreaks text={load.body
              ? rmLine({ totalKg: load.body.totalKg, base: load.body }, formatPercent(load.percent))!
              : `${formatPercent(load.percent)} de tu RM de ${formatWeight(load.maxKg)} kg${bodyweight?.oldRm ? ' · Es solo del lastre.' : ''}`} />
          </span>
        </p>
      )}
      {load?.state === 'ready' && bodyweight?.oldRm && (
        <button type="button" onClick={bodyweight.onReview} className={`flex h-11 items-center self-start rounded-[10px] border px-4 text-sm font-semibold ${power ? 'border-power text-power' : 'border-line text-accent'}`}>
          Revisar
        </button>
      )}
      {help && <p className="m-0 text-sm font-semibold text-warn">{help}</p>}
      {bodyweight?.needsWeight && <p className={`m-0 ${metaClass}`}>Cargá tu peso para contar tu cuerpo.</p>}
      {askZero && <p className={`m-0 ${metaClass}`}>Sin lastre, anotá 0 para que cuente.</p>}
      {load?.state === 'unknown' && (
        <p className="m-0 text-sm font-semibold text-warn">No se pudo leer tu perfil: no puedo calcular los kilos.</p>
      )}
      {load?.state === 'noMax' && (
        <div className="flex flex-col items-start gap-2">
          <p className={`m-0 ${metaClass}`}>
            <span><SlashBreaks text={`Objetivo ${item.targetLoad}`} /></span>
            <span aria-hidden="true">{' · '}</span>
            <span>Falta tu RM para calcular los kilos</span>
          </p>
          {props.onLoadMax ? (
            <button
              type="button"
              onClick={props.onLoadMax}
              className={`flex h-11 items-center rounded-[10px] border px-4 text-sm font-semibold ${power ? 'border-power text-power' : 'border-line text-accent'}`}
            >
              Cargar RM
            </button>
          ) : (
            <p className="m-0 text-sm font-semibold text-warn">No se pudo leer tu perfil: por ahora no se puede cargar tu RM.</p>
          )}
        </div>
      )}
      {lastTimeText && <span className="text-sm text-soft">{lastTimeText}</span>}

      <div className="grid grid-cols-4 gap-2">
        {sets.map((set) => (
          <SetCell
            key={set.setNumber}
            setNumber={set.setNumber}
            state={set.state}
            values={set.values}
            onTap={() => props.onTapSet(set.setNumber)}
            onLongPress={() => props.onLongPressSet(set.setNumber)}
          />
        ))}
      </div>

      {noteOpen && item.notes && <p className="m-0 rounded-[10px] bg-surface2 px-3 py-2.5 text-sm text-soft">{item.notes}</p>}

      <button type="button" onClick={props.onHowTo} className="flex h-11 w-full items-center justify-center gap-1.5 rounded-[10px] border border-line bg-transparent text-sm font-semibold text-accent">
        {icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM10 8.5l5.5 3.5-5.5 3.5z')}
        Cómo se hace
      </button>

      <div className="flex gap-2">
        <button type="button" onClick={props.onSwap} className={actionClass}>
          {icon('M7 7h11l-3-3M17 17H6l3 3')}
          Cambiar
        </button>
        <button type="button" onClick={props.onHistory} className={actionClass}>
          {icon('M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2')}
          Historial
        </button>
        {item.notes && (
          <button type="button" aria-expanded={noteOpen} onClick={() => setNoteOpen((v) => !v)} className={actionClass}>
            {icon('M6 4h9l3 3v13H6zM9 11h6M9 15h6')}
            Nota
          </button>
        )}
        {canJoin && (
          <button
            type="button"
            aria-label="Juntar con otro ejercicio"
            onClick={props.onJoin}
            className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] border border-line text-muted"
          >
            {icon('M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1')}
          </button>
        )}
      </div>
    </article>
  )
}
