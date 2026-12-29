import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { NoRoutine } from '../../components/NoRoutine'
import { OpenSessionNote } from '../../components/OpenSessionNote'
import { useRepos } from '../../data/ReposProvider'
import { useActiveTree, useOpenSession, useReadableMaxes } from '../../data/hooks'
import { moveStep } from '../../domain/editing'
import { formatPlannedKg, plannedLoad } from '../../domain/load'
import { buildUnits } from '../../domain/plan'
import { routineWeek } from '../../domain/schedule'
import { exerciseKey } from '../../domain/text'
import type { RoutineDay, RoutineItem, RoutineTree } from '../../domain/types'
import { formatDose, plural, splitDayTitle } from '../../lib/format'

const EMPTY_OVERRIDES = { swaps: {}, joins: [] }
const BLOCKED_NOTE_ID = 'bloqueo-sesion'

/** Etiqueta dentro del par o superserie del archivo ("A1", "A2") y si es la transferencia (el segundo). */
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
const iconButton = 'flex h-11 w-11 items-center justify-center rounded-[10px] text-soft disabled:opacity-30'
const icon = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
const weekButton = 'flex h-[46px] w-12 items-center justify-center disabled:opacity-40'

type WeekStart = { routineId: string; week: number; startedAt: string }

/** La semana mostrada y cuándo empezó. Sin ningún comienzo guardado cuentan todas las sesiones, igual que desde 1970. */
const weekStartOf = ({ routine }: RoutineTree, week: number): WeekStart => (
  { routineId: routine.id, week, startedAt: routine.weekStartedAt ?? routine.activatedAt ?? new Date(0).toISOString() }
)
const sameStart = (a: WeekStart, b: WeekStart) => a.routineId === b.routineId && a.week === b.week && a.startedAt === b.startedAt

/** Los kilos de esta semana bajo una carga por porcentaje. */
function PlannedLine({ targetLoad, week, maxKg }: { targetLoad?: string; week?: number; maxKg?: number }) {
  const load = plannedLoad(targetLoad, week, maxKg)
  if (load.state === 'noMax') return <span className="text-[13px] font-semibold text-warn">Falta tu RM: cargalo en Progreso</span>
  if (load.state !== 'ready') return null
  return <span className="text-[13px] font-semibold text-accent">{`${load.weekly ? 'Esta semana' : 'Con tu RM'}: ${formatPlannedKg(load)}`}</span>
}

export function Routine() {
  const { routines } = useRepos()
  const navigate = useNavigate()
  const tree = useActiveTree()
  const open = useOpenSession()
  const maxes = useReadableMaxes()
  const [selectedDayId, setSelectedDayId] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [failed, setFailed] = useState(false)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  // `opened`: la semana con la que se abrió la pantalla, para recuperar su comienzo si se vuelve a ella después de un
  // toque equivocado. `left`: lo último que dejó esta pantalla; si lo guardado es otra cosa, cambió desde otro lado.
  const weekMemory = useRef<{ opened: WeekStart; left: WeekStart }>()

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
  const week = routineWeek(tree)
  if (week && weekMemory.current?.opened.routineId !== routine.id) {
    const shown = weekStartOf(tree, week.week)
    weekMemory.current = { opened: shown, left: shown }
  }
  const selected = selectedDayId ?? days[0]?.id
  // Hasta saber si hay una sesión abierta, editar queda bloqueado; si se abre una, el modo edición se apaga solo.
  const blocked = open !== null
  const editMode = editing && !blocked

  function goToDay(day: RoutineDay) {
    setSelectedDayId(day.id)
    document.getElementById(`dia-${day.id}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
  }

  /** Una operación por vez y siempre sobre lo último guardado, así dos toques seguidos no pisan el orden. */
  function run(operation: () => Promise<void>) {
    const result = queue.current.then(operation)
    queue.current = result.catch(() => undefined)
    setFailed(false)
    return result.catch(() => setFailed(true))
  }

  function changeWeek(delta: -1 | 1) {
    return run(async () => {
      const fresh = await routines.getTree(routine.id)
      const current = fresh && routineWeek(fresh)
      const memory = weekMemory.current
      if (!fresh || !current || !memory) return
      const next = current.week + delta
      if (next < 1 || next > current.of) return
      const stored = weekStartOf(fresh, current.week)
      // un comienzo recordado de antes de ese cambio ya no corresponde
      if (!sameStart(stored, memory.left)) memory.opened = stored
      const startedAt = next === memory.opened.week ? memory.opened.startedAt : new Date().toISOString()
      await routines.setWeek(routine.id, next, startedAt)
      memory.left = { routineId: routine.id, week: next, startedAt }
    })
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
            <span id="rutina-semana" className="text-sm font-semibold text-soft">Semana</span>
            <div role="group" aria-labelledby="rutina-semana" className="flex h-12 items-center rounded-xl border border-line bg-surface">
              <button type="button" aria-label="Una semana menos" disabled={week.week <= 1} onClick={() => void changeWeek(-1)} className={weekButton}>
                <svg {...icon} width={18} height={18} strokeWidth={2.5}><path d="M5 12h14" /></svg>
              </button>
              <span className="min-w-[72px] text-center text-sm text-muted tabular-nums">
                <span aria-live="polite" className="font-display text-[22px] font-bold text-fg">{week.week}</span>
                {` de ${week.of}`}
              </span>
              <button type="button" aria-label="Una semana más" disabled={week.week >= week.of} onClick={() => void changeWeek(1)} className={weekButton}>
                <svg {...icon} width={18} height={18} strokeWidth={2.5}><path d="M12 5v14M5 12h14" /></svg>
              </button>
            </div>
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

        {days.map((day) => {
          const { head, rest } = splitDayTitle(day.title)
          const labels = groupLabels(day.items)
          const heading = head ? `${day.name} · ${head}` : day.name
          return (
            <section key={day.id} id={`dia-${day.id}`} aria-label={heading} className={`flex flex-col gap-3.5 ${week ? 'scroll-mt-56' : 'scroll-mt-40'}`}>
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
                          <span className="flex min-w-0 flex-col">
                            <span>
                              {group && <b className={`mr-1.5 font-display ${transfer ? '' : 'text-muted'}`}>{group.label}</b>}
                              {item.name}
                            </span>
                            {editMode && <span className={`text-[13px] font-semibold ${transfer ? 'text-power' : ''}`}>{formatDose(item.sets, item.reps)}</span>}
                            {item.targetLoad && <span className="text-[13px] text-muted">{item.targetLoad}</span>}
                            {maxes && <PlannedLine targetLoad={item.targetLoad} week={week?.week} maxKg={maxes.get(exerciseKey(item.name))?.weightKg} />}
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
