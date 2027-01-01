import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { NoRoutine } from '../../components/NoRoutine'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { SlashBreaks } from '../../components/SlashBreaks'
import { WeekPicker } from '../../components/WeekPicker'
import { box, outline, primary } from '../../components/accountStyles'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useBody, useExerciseNames, useOpenSession, useReadableMaxes, useRoutineWeek } from '../../data/hooks'
import { moveStep } from '../../domain/editing'
import { rmLine, rmOf, type BodyState } from '../../domain/bodyweight'
import { formatPercent, formatPlannedKg, helpText, plannedLoad } from '../../domain/load'
import { buildUnits } from '../../domain/plan'
import { routineWeek } from '../../domain/schedule'
import type { ExerciseMax, RoutineDay, RoutineItem } from '../../domain/types'
import { formatDose, plural, splitDayTitle } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

const EMPTY_OVERRIDES = { swaps: {}, joins: [] }
const BLOCKED_NOTE_ID = 'session-block'

/** Label within the pair or superset from the file ("A1", "A2") and whether it is the transfer (the second one). */
function groupLabels(items: RoutineItem[]): Map<string, { label: string; transfer: boolean }> {
  const labels = new Map<string, { label: string; transfer: boolean }>()
  const byId = new Map(items.map((i) => [i.id, i]))
  for (const unit of buildUnits(items, EMPTY_OVERRIDES)) {
    if (unit.kind !== 'fileGroup') continue
    unit.itemIds.forEach((id, index) => {
      labels.set(id, { label: `${byId.get(id)?.groupKey ?? ''}${index + 1}`, transfer: index === 1 })
    })
  }
  return labels
}

/** The day's exercises grouped by block, in the order of each block's first appearance. */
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
const iconButton = 'flex h-11 w-11 items-center justify-center rounded-[10px] text-soft disabled:opacity-30'
const icon = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

/** This week's kilos under a percentage load. */
function PlannedLine({ targetLoad, week, max, body }: { targetLoad?: string; week?: number; max?: ExerciseMax; body?: BodyState }) {
  const rm = rmOf(max, body)
  const load = plannedLoad(targetLoad, week, rm.base)
  if (load.state === 'unknown') return <span className="text-[13px] font-semibold text-warn">No se pudo leer tu perfil: no puedo calcular los kilos.</span>
  if (load.state === 'noMax' && body === 'unknown') return <span className="text-[13px] font-semibold text-warn">No se pudo leer tu perfil: por ahora no se puede cargar tu RM.</span>
  if (load.state === 'noMax') return <span className="text-[13px] font-semibold text-warn">Falta tu RM: cargalo en Progreso</span>
  if (load.state !== 'ready') return null
  const line = load.body && rmLine(rm, formatPercent(load.percent))
  const help = load.body && helpText(load)
  return (
    <>
      <span className="text-[13px] font-semibold text-accent">{`${load.weekly ? 'Esta semana' : 'Con tu RM'}: ${formatPlannedKg(load)}`}</span>
      {line && <span className="min-w-0 text-[13px] text-muted"><SlashBreaks text={line} /></span>}
      {help && <span className="text-[13px] font-semibold text-warn">{help}</span>}
    </>
  )
}

export function Routine() {
  const { routines, sessions } = useRepos()
  const navigate = useNavigate()
  const tree = useActiveTree()
  const open = useOpenSession()
  const maxes = useReadableMaxes()
  const names = useExerciseNames()
  const body = useBody()
  const [selectedDayId, setSelectedDayId] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [failed, setFailed] = useState(false)
  const week = useRoutineWeek(tree)
  /** The routine for which "Volver a la semana 1" is being confirmed. */
  const [restarting, setRestarting] = useState<string>()
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  if (tree === undefined || (tree !== null && week === undefined)) {
    return (
      <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
        <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
      </main>
    )
  }
  if (tree === null) return <NoRoutine />

  const { routine, days } = tree
  const totalItems = days.reduce((sum, d) => sum + d.items.length, 0)
  const canRestart = week != null && week.of > 1 && week.week === week.of
  // if the last week was left with the confirmation open, the confirmation goes away
  if (restarting !== undefined && (restarting !== routine.id || !canRestart)) setRestarting(undefined)
  const selected = selectedDayId ?? days[0]?.id
  // Until it is known whether there is an open session, editing stays locked; if one opens, edit mode turns off by
  // itself.
  const blocked = open !== null
  const editMode = editing && !blocked

  function goToDay(day: RoutineDay) {
    setSelectedDayId(day.id)
    document.getElementById(`day-${day.id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  /** One operation at a time and always on the last saved state, so two quick taps do not overwrite the order. */
  function run(operation: () => Promise<void>) {
    const result = queue.current.then(operation)
    queue.current = result.catch(() => undefined)
    setFailed(false)
    return result.catch(() => setFailed(true))
  }

  function changeWeek(delta: -1 | 1) {
    return run(async () => {
      const fresh = await routines.getTree(routine.id)
      if (!fresh) return
      const current = routineWeek(fresh, (await sessions.listFinished(routine.id)).length > 0, new Date())
      if (!current) return
      const next = current.week + delta
      if (next >= 1 && next <= current.of) await routines.setWeek(routine.id, next)
    })
  }

  /** Week 1 again, without counting anything done until now. */
  function restart() {
    setRestarting(undefined)
    return run(() => routines.setWeek(routine.id, 1, new Date().toISOString()))
  }

  function move(dayId: string, itemId: string, direction: -1 | 1) {
    return run(async () => {
      const fresh = (await routines.getTree(routine.id))?.days.find((d) => d.id === dayId)
      const item = fresh?.items.find((i) => i.id === itemId)
      if (!fresh || !item) return
      const step = moveStep(fresh.items, itemId, direction)
      if (!step) return
      if (step.clearGroup) {
        const { groupKey: _group, ...loose } = item
        await routines.updateItem(loose)
      }
      await routines.moveItem(itemId, step.toPosition)
    })
  }

  return (
    <div className="mx-auto max-w-[480px] pb-24">
      <header className="sticky top-0 z-10 flex flex-col gap-3 border-b border-line bg-bar px-4 pb-3 pt-6">
        <div className="flex items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="m-0 font-display text-[30px] font-bold leading-[1.05]">Rutina completa</h1>
            <span className="text-sm text-muted">
              {plural(days.length, 'día', 'días')} · {plural(totalItems, 'ejercicio', 'ejercicios')}
            </span>
          </div>
          <button
            type="button"
            aria-pressed={editMode}
            disabled={blocked}
            aria-describedby={open ? BLOCKED_NOTE_ID : undefined}
            onClick={() => setEditing((v) => !v)}
            className="flex h-11 flex-none items-center gap-1.5 rounded-[10px] border border-line px-3 text-sm font-semibold text-fg disabled:opacity-40"
          >
            <svg {...icon} width={18} height={18}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
            {editMode ? 'Listo' : 'Editar'}
          </button>
        </div>
        {week && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-soft">Semana</span>
            <WeekPicker week={week.week} of={week.of} onChange={(delta) => void changeWeek(delta)} />
          </div>
        )}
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
        {open && <OpenSessionNote dayId={open.dayId} id={BLOCKED_NOTE_ID} />}
        {failed && <p role="alert" className="m-0 rounded-xl bg-warnbg px-3.5 py-3 text-sm font-semibold text-warn">No se pudo guardar el cambio. Probá de nuevo.</p>}

        {canRestart && (restarting === routine.id ? (
          <ConfirmRestart onCancel={() => setRestarting(undefined)} onConfirm={() => void restart()} />
        ) : (
          <button type="button" onClick={() => setRestarting(routine.id)} className={`${outline} flex-none`}>Volver a la semana 1</button>
        ))}

        {days.map((day) => {
          const { head, rest } = splitDayTitle(day.title)
          const labels = groupLabels(day.items)
          const heading = head ? `${day.name} · ${head}` : day.name
          return (
            <section key={day.id} id={`day-${day.id}`} aria-label={heading} className={`flex flex-col gap-3.5 ${week ? 'scroll-mt-56' : 'scroll-mt-40'}`}>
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
                      const canUp = editMode && moveStep(day.items, item.id, -1) !== undefined
                      const canDown = editMode && moveStep(day.items, item.id, 1) !== undefined
                      return (
                        <li
                          key={item.id}
                          data-transfer={transfer ? 'true' : undefined}
                          className={`flex items-center justify-between gap-3 py-2 ${index > 0 ? 'border-t border-line' : ''} ${transfer ? 'pl-4 text-powersoft' : ''}`}
                        >
                          <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]">
                            <span>
                              {group && <b className={`mr-1.5 font-display ${transfer ? '' : 'text-muted'}`}>{group.label}</b>}
                              {item.name}
                            </span>
                            {editMode && <span className={`text-[13px] font-semibold ${transfer ? 'text-power' : ''}`}>{formatDose(item.sets, item.reps)}</span>}
                            {item.targetLoad && <span className="min-w-0 text-[13px] text-muted"><SlashBreaks text={item.targetLoad} /></span>}
                            {maxes && names && body && <PlannedLine targetLoad={item.targetLoad} week={week?.week} max={maxes.get(names.keyOf(item.name))} body={body.of(item.name).body} />}
                          </span>
                          {editMode ? (
                            <span className="-mr-2 flex flex-none items-center">
                              <button type="button" aria-label={`Subir ${item.name}`} disabled={!canUp} onClick={() => void move(day.id, item.id, -1)} className={iconButton}>
                                <svg {...icon}><path d="M6 15l6-6 6 6" /></svg>
                              </button>
                              <button type="button" aria-label={`Bajar ${item.name}`} disabled={!canDown} onClick={() => void move(day.id, item.id, 1)} className={iconButton}>
                                <svg {...icon}><path d="M6 9l6 6 6-6" /></svg>
                              </button>
                              <Link to={`/editar/${item.id}`} aria-label={`Editar ${item.name}`} className={`${iconButton} text-accent`}>
                                <svg {...icon}><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
                              </Link>
                            </span>
                          ) : (
                            <span className={`shrink-0 self-start font-semibold ${transfer ? 'text-power' : ''}`}>{formatDose(item.sets, item.reps)}</span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}

              {editMode && (
                <button
                  type="button"
                  onClick={() => navigate(`/editar/nuevo?dia=${day.id}`)}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-line2 font-semibold text-accent"
                >
                  <svg {...icon} width={18} height={18} strokeWidth={2.5}><path d="M12 5v14M5 12h14" /></svg>
                  Agregar ejercicio
                </button>
              )}
            </section>
          )
        })}
      </main>
    </div>
  )
}

function ConfirmRestart({ onCancel, onConfirm }: { onCancel(): void; onConfirm(): void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => ref.current?.focus(), [])
  // it appears where "Volver a la semana 1" was: the second tap of a double tap cannot confirm
  const shownAt = useRef(Date.now())
  const confirm = () => {
    if (Date.now() - shownAt.current >= DOUBLE_TAP_MS) onConfirm()
  }

  return (
    <div ref={ref} tabIndex={-1} role="group" aria-labelledby="back-to-week-1" className={box}>
      <p id="back-to-week-1" className="m-0 text-sm font-semibold">Los días hechos dejan de contar.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} className={outline}>Cancelar</button>
        <button type="button" onClick={confirm} className={primary}>Sí, volver a la 1</button>
      </div>
    </div>
  )
}
