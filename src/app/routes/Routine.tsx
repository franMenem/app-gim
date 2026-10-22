import { useState } from 'react'
import { NoRoutine } from '../../components/NoRoutine'
import { useActiveTree } from '../../data/hooks'
import { buildUnits } from '../../domain/plan'
import { planWeek } from '../../domain/schedule'
import type { RoutineDay, RoutineItem } from '../../domain/types'
import { formatDose, plural, splitDayTitle } from '../../lib/format'

const EMPTY_OVERRIDES = { swaps: {}, joins: [] }

/** Etiqueta dentro del par o superserie del archivo ("A1", "A2") y si es la transferencia (el segundo). */
function groupLabels(items: RoutineItem[]): Map<string, { label: string; transfer: boolean }> {
  const labels = new Map<string, { label: string; transfer: boolean }>()
  for (const unit of buildUnits(items, EMPTY_OVERRIDES)) {
    if (unit.kind !== 'fileGroup') continue
    const byId = new Map(items.map((i) => [i.id, i]))
    unit.itemIds.forEach((id, index) => {
      labels.set(id, { label: `${byId.get(id)?.groupKey ?? ''}${index + 1}`, transfer: index === 1 })
    })
  }
  return labels
}

/** Ejercicios del día agrupados por bloque, en el orden de la primera aparición de cada bloque. */
function blocksOf(items: RoutineItem[]): Array<{ name: string; items: RoutineItem[] }> {
  const blocks: Array<{ name: string; items: RoutineItem[] }> = []
  for (const item of [...items].sort((a, b) => a.position - b.position)) {
    const block = blocks.find((b) => b.name === item.block)
    if (block) block.items.push(item)
    else blocks.push({ name: item.block, items: [item] })
  }
  return blocks
}

const blockTitle = 'm-0 font-display text-sm font-semibold uppercase tracking-[0.09em] text-muted'

export function Routine() {
  const tree = useActiveTree()
  const [selectedDayId, setSelectedDayId] = useState<string>()
  const [editing, setEditing] = useState(false)

  if (tree === undefined) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }
  if (tree === null) return <NoRoutine />

  const { routine, days } = tree
  const totalItems = days.reduce((sum, d) => sum + d.items.length, 0)
  const week = planWeek(routine, new Date())
  const selected = selectedDayId ?? days[0]?.id

  function goToDay(day: RoutineDay) {
    setSelectedDayId(day.id)
    document.getElementById(`dia-${day.id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="mx-auto max-w-[480px] pb-24">
      <header className="sticky top-0 z-10 flex flex-col gap-3 border-b border-line bg-bar px-4 pb-3 pt-6">
        <div className="flex items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="m-0 font-display text-[30px] font-bold leading-[1.05]">Rutina completa</h1>
            <span className="text-sm text-muted">
              {plural(days.length, 'día', 'días')} · {plural(totalItems, 'ejercicio', 'ejercicios')}
              {week ? ` · semana ${week.week} de ${week.of}` : ''}
            </span>
          </div>
          <button
            type="button"
            aria-pressed={editing}
            onClick={() => setEditing((v) => !v)}
            className="flex h-11 flex-none items-center gap-1.5 rounded-[10px] border border-line px-3 text-sm font-semibold text-fg"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
            {editing ? 'Listo' : 'Editar'}
          </button>
        </div>
        <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(0, 1fr))` }}>
          {days.map((day) => (
            <button
              key={day.id}
              type="button"
              aria-current={day.id === selected ? 'true' : undefined}
              onClick={() => goToDay(day)}
              className={`h-11 rounded-[10px] font-display text-base font-bold ${
                day.id === selected ? 'bg-accent text-onaccent' : 'border border-line text-soft'
              }`}
            >
              {day.name.slice(0, 3).toUpperCase()}
            </button>
          ))}
        </div>
      </header>

      <main className="flex flex-col gap-5 px-4 pt-4">
        {days.map((day) => {
          const { head, rest } = splitDayTitle(day.title)
          const labels = groupLabels(day.items)
          const heading = head ? `${day.name} · ${head}` : day.name
          return (
            <section key={day.id} id={`dia-${day.id}`} aria-label={heading} className="flex scroll-mt-40 flex-col gap-3.5">
              <div className="flex flex-col gap-0.5">
                <h2 className="m-0 font-display text-[26px] font-bold leading-[1.1]">{heading}</h2>
                {rest && <span className="text-sm text-muted">{rest}</span>}
              </div>

              {blocksOf(day.items).map((block) => (
                <div key={block.name} className="flex flex-col gap-1.5">
                  <h3 className={blockTitle}>{block.name}</h3>
                  <ul className="m-0 flex list-none flex-col rounded-xl border border-line bg-surface px-3.5 py-1 text-[15px]">
                    {block.items.map((item, index) => {
                      const group = labels.get(item.id)
                      const transfer = group?.transfer === true
                      return (
                        <li
                          key={item.id}
                          data-transfer={transfer ? 'true' : undefined}
                          className={`flex justify-between gap-3 py-2 ${index > 0 ? 'border-t border-line' : ''} ${transfer ? 'pl-4 text-powersoft' : ''}`}
                        >
                          <span className="flex min-w-0 flex-col">
                            <span>
                              {group && <b className={`mr-1.5 font-display ${transfer ? '' : 'text-muted'}`}>{group.label}</b>}
                              {item.name}
                            </span>
                            {item.targetLoad && <span className="text-[13px] text-muted">{item.targetLoad}</span>}
                          </span>
                          <span className={`shrink-0 font-semibold ${transfer ? 'text-power' : ''}`}>{formatDose(item.sets, item.reps)}</span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </section>
          )
        })}
      </main>
    </div>
  )
}
