import { useState } from 'react'
import type { RoutineItem } from '../domain/types'
import { formatDose } from '../lib/format'
import { cancelButton, primaryButton, Sheet } from './Sheet'

export type JoinCandidate = { item: RoutineItem; blockedReason?: string }

type Props = {
  baseName: string
  candidates: JoinCandidate[]
  /** Name under which each exercise is shown today. */
  nameOf: (item: RoutineItem) => string
  onJoin: (itemIds: string[]) => void
  onClose: () => void
}

/** "Juntar con…" sheet: choose with which of today's exercises to build a superset only for this session. */
export function JoinSheet({ baseName, candidates, nameOf, onJoin, onClose }: Props) {
  const [chosen, setChosen] = useState<string[]>([])
  const available = candidates.filter((c) => !c.blockedReason)
  const blocked = candidates.filter((c) => c.blockedReason)

  const toggle = (id: string) => setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  const detail = (item: RoutineItem) => `${formatDose(item.sets, item.reps)} · ${item.block}`

  return (
    <Sheet
      label="Juntar con otro ejercicio"
      title={`Juntar ${baseName} con…`}
      description="Alternás serie a serie y descansás al final de cada vuelta. Vale solo para hoy."
      footer={
        <>
          <button type="button" disabled={chosen.length === 0} onClick={() => onJoin(chosen)} className={primaryButton}>
            {chosen.length === 0 ? 'Elegí con qué juntarlo' : `Juntar los ${chosen.length + 1} ejercicios`}
          </button>
          <button type="button" onClick={onClose} className={cancelButton}>Cancelar</button>
        </>
      }
      onClose={onClose}
    >
      {available.length === 0 && <p className="m-0 text-[15px] text-soft">No hay otros ejercicios de hoy para juntar.</p>}
      {available.map(({ item }) => {
        const on = chosen.includes(item.id)
        return (
          <button
            key={item.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(item.id)}
            className={`flex min-h-[60px] items-center gap-3 rounded-[14px] px-3.5 py-2.5 text-left ${on ? 'border-2 border-accent bg-ground' : 'border border-line'}`}
          >
            <span className={`flex h-6 w-6 flex-none items-center justify-center rounded-md ${on ? 'bg-accent text-onaccent' : 'border-2 border-line2'}`}>
              {on && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              )}
            </span>
            <span className="flex flex-1 flex-col gap-0.5">
              <span className="text-base font-bold">{nameOf(item)}</span>
              <span className="text-sm text-muted">{detail(item)}</span>
            </span>
          </button>
        )
      })}
      {blocked.map(({ item, blockedReason }) => (
        <div
          key={item.id}
          aria-disabled="true"
          className="flex min-h-[60px] items-center gap-3 rounded-[14px] border border-line px-3.5 py-2.5 text-muted opacity-60"
        >
          <span className="h-6 w-6 flex-none rounded-md border-2 border-line" />
          <span className="flex flex-1 flex-col gap-0.5">
            <span className="text-base font-semibold">{nameOf(item)}</span>
            <span className="text-sm">{blockedReason}</span>
          </span>
        </div>
      ))}
      <span className="text-[13px] text-muted">Solo se pueden juntar los ejercicios de hoy que todavía no empezaste.</span>
    </Sheet>
  )
}
