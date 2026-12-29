import type { Unit } from '../domain/plan'
import { formatDose } from '../lib/format'
import { ExerciseCard, type ExerciseCardProps } from './ExerciseCard'

type Props = {
  unit: Unit
  /** Una entrada por ejercicio de la unidad, en el orden del grupo. */
  members: ExerciseCardProps[]
  /** La unidad que contiene la serie que sigue: borde `accent`. */
  highlighted: boolean
  expanded: boolean
  /** Vuelta que se está haciendo y total de vueltas (solo para grupos). */
  round: number
  rounds: number
  doneSets: number
  totalSets: number
  onExpand: () => void
  /** Solo para superseries armadas en la sesión: las deshace. */
  onSeparate?: () => void
  anchorRef?: (el: HTMLElement | null) => void
}

const OUTER = 'overflow-hidden rounded-2xl bg-surface'

export function groupTitle(unit: Unit, groupKey: string | undefined, count: number): string {
  if (unit.kind === 'sessionGroup') return 'SUPERSERIE'
  return `${count === 2 ? 'PAR' : 'SUPERSERIE'} ${groupKey ?? ''}`.trim()
}

export function UnitCard({ unit, members, highlighted, expanded, round, rounds, doneSets, totalSets, onExpand, onSeparate, anchorRef }: Props) {
  const isGroup = unit.kind !== 'single'
  const title = isGroup ? groupTitle(unit, members[0]?.item.groupKey, members.length) : undefined
  const complete = totalSets > 0 && doneSets === totalSets

  if (!expanded) {
    return (
      <button
        type="button"
        aria-expanded="false"
        onClick={onExpand}
        ref={anchorRef}
        className="flex w-full flex-col gap-2 rounded-[14px] border border-line bg-surface px-3.5 py-3 text-left"
      >
        {title && <span className="font-display text-[15px] font-bold tracking-[0.04em] text-muted">{title}</span>}
        {members.map((m, i) => (
          <span key={m.item.id} className="flex items-baseline justify-between gap-3">
            <span className={`min-w-0 font-semibold [overflow-wrap:anywhere] ${m.power ? 'text-powersoft' : ''}`}>
              {m.label && <span className="mr-1.5 font-display text-[15px] text-muted">{m.label}</span>}
              {m.name}
            </span>
            <span className={`shrink-0 font-display text-[19px] font-bold ${m.power ? 'text-power' : ''}`}>
              {formatDose(m.item.sets, m.item.reps)}
              {i === 0 && complete && <span className="ml-2 text-done" aria-label="Hecho">✓</span>}
            </span>
          </span>
        ))}
      </button>
    )
  }

  const body = members.map((m, i) => (
    <div key={m.item.id} className={i > 0 ? 'border-t border-line' : ''}>
      <ExerciseCard {...m} />
    </div>
  ))

  if (unit.kind === 'sessionGroup') {
    return (
      <div ref={anchorRef} className={`flex flex-col gap-2 rounded-[14px] border border-dashed p-2.5 ${highlighted ? 'border-2 border-accent' : 'border-accent'}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-accent">Superserie de hoy · solo esta sesión</span>
          {onSeparate && (
            <button type="button" onClick={onSeparate} className="flex h-11 items-center rounded-lg bg-surface2 px-3 text-[13px] font-semibold">
              Separar
            </button>
          )}
        </div>
        <div className={OUTER}>
          <div className="flex items-center justify-between bg-surface2 px-3.5 py-2.5">
            <span className="font-display text-[17px] font-bold tracking-[0.04em]">{title} · VUELTA {round} DE {rounds}</span>
            <span className="text-[13px] text-muted">Alternás serie a serie</span>
          </div>
          {body}
        </div>
      </div>
    )
  }

  return (
    <div ref={anchorRef} className={`${OUTER} ${highlighted ? 'border-2 border-accent' : 'border border-line'}`}>
      {isGroup && (
        <div className="flex items-center justify-between bg-surface2 px-3.5 py-2.5">
          <span className="font-display text-[17px] font-bold tracking-[0.04em]">{title} · VUELTA {round} DE {rounds}</span>
          <span className="text-[13px] text-muted">Alternás serie a serie</span>
        </div>
      )}
      {body}
    </div>
  )
}
