import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import type { ExerciseCardProps, SetView } from '../../components/ExerciseCard'
import type { SetValues } from '../../components/SetCell'
import { AddRunLink } from '../../components/AddRunLink'
import { JoinSheet } from '../../components/JoinSheet'
import { MaxSheet } from '../../components/MaxSheet'
import { SetEditor } from '../../components/SetEditor'
import { SwapSheet } from '../../components/SwapSheet'
import { UnitCard } from '../../components/UnitCard'
import { useRepos } from '../../data/ReposProvider'
import { useBody, useCurrentMaxes, useExerciseNames, useOpenSession, useRoutineWeek, useSessionLogs, useSessionTree } from '../../data/hooks'
import type { ExerciseNames } from '../../domain/aliases'
import { rmOf } from '../../domain/bodyweight'
import { DONE_WITHOUT_VALUES, haveNoValues } from '../../domain/history'
import { plannedLoad, type RmBase } from '../../domain/load'
import { effectiveName, join, joinCandidates, separate, swap, unswap } from '../../domain/overrides'
import { buildUnits, nextSet, restAfter, unitSetOrder, type Unit } from '../../domain/plan'
import { prefillFor } from '../../domain/prefill'
import { proposalFor, type Estimate } from '../../domain/rm'
import { formatWeight, parseReps } from '../../domain/text'
import { restEndAt } from '../../domain/timer'
import type { RoutineItem, SessionOverrides, SetLog } from '../../domain/types'
import { useWakeLock } from '../../lib/wakeLock'
import { formatRest, formatShortDate, minutesSince, splitDayTitle } from '../../lib/format'
import { DOUBLE_TAP_MS } from '../../lib/touch'

// The figure catalog goes in a separate file; the service worker stores it with the rest of the app.
const HowToSheet = lazy(() => import('../../components/HowToSheet'))

const SAVE_FAILED = 'No se pudo guardar la serie. Probá de nuevo.'
const SWAP_FAILED = 'No se pudo cambiar el ejercicio'
const JOIN_FAILED = 'No se pudieron juntar los ejercicios'
const SEPARATE_FAILED = 'No se pudo separar la superserie'
const DISCARD_FAILED = 'No se pudo descartar la sesión'

const keyOf = (itemId: string, setNumber: number) => `${itemId}#${setNumber}`
const unitKey = (unit: Unit) => unit.itemIds.join('+')
const valuesOfLog = (l: SetLog): SetValues => ({
  ...(l.weightKg !== undefined ? { weightKg: l.weightKg } : {}),
  ...(l.reps !== undefined ? { reps: l.reps } : {}),
  ...(l.durationSeconds !== undefined ? { durationSeconds: l.durationSeconds } : {}),
})

function useNow(everyMs: number): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), everyMs)
    return () => window.clearInterval(id)
  }, [everyMs])
  return now
}

/** Sets of each exercise's most recent previous session (under the name being done today). */
/** For each exercise, the last time (to report it) and the last one with values (to prefill). */
function useLastLogs(
  items: RoutineItem[] | undefined, overrides: SessionOverrides | undefined, sessionId: string | undefined, names: ExerciseNames | undefined,
) {
  const { history } = useRepos()
  const [loaded, setLoaded] = useState<Map<string, { last: SetLog[]; valued: SetLog[] }>>()
  // with the keys of each group: a rename that arrives with the session open changes which history is read
  const signature = overrides && items && names
    ? items.map((i) => `${i.id}=${names.keysOf(effectiveName(i, overrides, names)).join()}`).join('\n')
    : ''

  useEffect(() => {
    if (!overrides || !sessionId || !items || !names) return
    let cancelled = false
    Promise.all(
      items.map(async (i) => {
        const key = names.keyOf(effectiveName(i, overrides, names))
        const [last, valued] = await Promise.all([history.lastSessionLogs(key, sessionId), history.lastValuedLogs(key, sessionId)])
        return [i.id, { last, valued }] as const
      }),
    )
      .then((entries) => new Map(entries))
      // if the history cannot be read, the day still opens and prefills from `reps`
      .catch(() => new Map<string, { last: SetLog[]; valued: SetLog[] }>())
      .then((result) => { if (!cancelled) setLoaded(result) })
    return () => { cancelled = true }
    // `signature` summarizes the exercises and their names; the rest of the inputs do not change during the session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, sessionId, history])

  return loaded
}

/** "72,5 kg × 5 · 5 · 5": groups consecutive sets with the same weight. */
function describeLastTime(logs: SetLog[]): string {
  if (haveNoValues(logs)) return DONE_WITHOUT_VALUES
  const sorted = [...logs].sort((a, b) => a.setNumber - b.setNumber || a.doneAt.localeCompare(b.doneAt))
  const segments: Array<{ weight?: number; values: string[] }> = []
  for (const log of sorted) {
    const value = log.durationSeconds !== undefined ? `${log.durationSeconds} s` : log.reps !== undefined ? String(log.reps) : '–'
    const last = segments[segments.length - 1]
    if (last && last.weight === log.weightKg) last.values.push(value)
    else segments.push({ weight: log.weightKg, values: [value] })
  }
  return segments
    .map((s) => `${s.weight !== undefined ? `${formatWeight(s.weight)} kg × ` : ''}${s.values.join(' · ')}`)
    .join('; ')
}

export function Day() {
  const { dayId } = useParams()
  const navigate = useNavigate()
  const { sessions, meta, history } = useRepos()
  const session = useOpenSession()
  const tree = useSessionTree(session)
  const shownWeek = useRoutineWeek(tree)
  const logs = useSessionLogs(session?.id)
  const currentMax = useCurrentMaxes()
  const names = useExerciseNames()
  const body = useBody()
  const now = useNow(30_000)

  useWakeLock(session != null)

  const day = session ? tree?.days.find((d) => d.id === session.dayId) : undefined
  const items = day?.items ?? []
  const lastLogs = useLastLogs(day?.items, session?.overrides, session?.id, names)

  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const activeCard = useRef<HTMLElement | null>(null)
  const [editing, setEditing] = useState<{ sessionId: string; itemId: string; setNumber: number }>()
  const [expandedUnits, setExpandedUnits] = useState<Set<string>>(() => new Set())
  const [openBlocks, setOpenBlocks] = useState<Set<string>>(() => new Set())
  const [problem, setProblem] = useState<string>()
  const [sheet, setSheet] = useState<
    { sessionId: string; itemId: string } & ({ kind: 'swap' | 'join' | 'howto' } | { kind: 'max'; name: string; estimate?: Estimate; review?: boolean; logs: SetLog[] })
  >()

  const itemsById = new Map(items.map((i) => [i.id, i]))
  const units = session && day && logs ? buildUnits(items, session.overrides) : []
  const next = logs ? nextSet(units, itemsById, logs) : null
  const activeKey = next ? unitKey(units.find((u) => u.itemIds.includes(next.itemId))!) : undefined

  // The sync can change the open session: what had been opened for the previous one is closed.
  if (editing && session && editing.sessionId !== session.id) setEditing(undefined)
  if (sheet && session && sheet.sessionId !== session.id) setSheet(undefined)

  // When the current unit changes (and on reopening the session) it is brought to the center of the screen.
  useEffect(() => {
    activeCard.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [activeKey])

  const loading = (
    <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
      <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
    </main>
  )
  if (tree === undefined || session === undefined) return loading
  if (session === null || !day) return <Navigate to="/" replace />
  if (dayId !== session.dayId) return <Navigate to={`/dia/${session.dayId}`} replace />
  if (logs === undefined || lastLogs === undefined || currentMax === undefined || shownWeek === undefined || names === undefined || body === undefined) return loading
  const previousLogs = lastLogs
  const bodyData = body

  const doneByKey = new Map<string, SetLog>()
  for (const l of logs) {
    if (l.itemId !== undefined && !doneByKey.has(keyOf(l.itemId, l.setNumber))) doneByKey.set(keyOf(l.itemId, l.setNumber), l)
  }
  const isItemDone = (item: RoutineItem) => Array.from({ length: item.sets }, (_, i) => i + 1).every((n) => doneByKey.has(keyOf(item.id, n)))
  const doneItems = items.filter(isItemDone).length
  const nameOf = (item: RoutineItem) => effectiveName(item, session.overrides, names)
  const keyOfName = names.keyOf
  const sameExercise = (a: string, b: string) => keyOfName(a) === keyOfName(b)
  // the week is that of the session's routine
  const week = shownWeek?.week
  const maxOf = (item: RoutineItem) => currentMax.get(keyOfName(nameOf(item)))
  const rmFor = (item: RoutineItem) => rmOf(maxOf(item), bodyData.of(nameOf(item)).body)
  const loadOf = (item: RoutineItem, base: RmBase | undefined = rmFor(item).base) => plannedLoad(item.targetLoad, week, base)
  const prefillOf = (item: RoutineItem, setNumber: number, lastSession: SetLog[]) =>
    prefillFor(item.reps, setNumber, lastSession, loadOf(item))

  const shownValues = (item: RoutineItem, setNumber: number): SetValues => {
    const log = doneByKey.get(keyOf(item.id, setNumber))
    return log ? valuesOfLog(log) : prefillOf(item, setNumber, previousLogs.get(item.id)?.valued ?? [])
  }

  /**
   * Everything that touches the database goes through this queue: one operation at a time, so a double tap never
   * duplicates a set.
   */
  function run(operation: () => Promise<void>, failure = SAVE_FAILED): Promise<void> {
    const result = queue.current.then(operation)
    queue.current = result.catch(() => undefined)
    // the previous notice stays while the operation runs and is cleared only if it finishes well
    return result.then(() => setProblem(undefined), () => setProblem(failure))
  }

  function tick(item: RoutineItem, setNumber: number, chosen?: SetValues): Promise<void> {
    const unit = units.find((u) => u.itemIds.includes(item.id))!
    return run(async () => {
      const fresh = await sessions.logsForSession(session!.id)
      if (fresh.some((l) => l.itemId === item.id && l.setNumber === setNumber)) return

      const name = nameOf(item)
      // the 1RM is the one the cell shows (already in `prefillOf`); the history is read from the database on ticking
      const values = chosen ?? prefillOf(item, setNumber, await history.lastValuedLogs(keyOfName(name), session!.id))
      await sessions.logSet({ sessionId: session!.id, itemId: item.id, exerciseName: name, setNumber, ...values, doneAt: new Date().toISOString() })

      const rest = restAfter({ itemId: item.id, setNumber }, unit, itemsById)
      if (rest !== undefined && rest > 0) {
        await Promise.all([meta.set('restEndAt', restEndAt(new Date(), rest)), meta.set('restFor', String(rest))])
        navigate('/descanso')
      }
    })
  }

  /** Changes the session's `overrides` starting from what was last saved, not from what is seen on screen. */
  function changeOverrides(change: (o: SessionOverrides) => SessionOverrides, failure: string) {
    const shown = session!.id
    return run(async () => {
      const fresh = await sessions.getOpen()
      // if the open session changed meanwhile, the change was for the one that was on screen
      if (fresh?.id === shown) await sessions.setOverrides(fresh.id, change(fresh.overrides))
    }, failure)
  }

  function discardSession() {
    return run(async () => {
      await sessions.discard(session!.id)
      await Promise.all([meta.set('restEndAt', undefined), meta.set('restFor', undefined)])
      navigate('/', { replace: true })
    }, DISCARD_FAILED)
  }

  function openEditor(item: RoutineItem, setNumber: number) {
    setEditing({ sessionId: session!.id, itemId: item.id, setNumber })
  }

  function tapSet(item: RoutineItem, setNumber: number) {
    const log = doneByKey.get(keyOf(item.id, setNumber))
    if (!log) return void tick(item, setNumber)
    // an almost immediate second tap on the just-ticked set does not open the editor
    if (Date.now() - Date.parse(log.doneAt) < DOUBLE_TAP_MS) return
    openEditor(item, setNumber)
  }

  async function openMaxSheet(item: RoutineItem, review = false) {
    const shown = session!.id
    const name = nameOf(item)
    // without history the sheet still opens, with no proposal
    const all = await history.logsForExercise(keyOfName(name)).catch(() => [])
    const estimate = review ? undefined : proposalFor(all, undefined, new Date(), bodyData.of(name).body)
    setSheet({ sessionId: shown, itemId: item.id, kind: 'max', name, estimate, review, logs: all })
  }

  function updateLog(log: SetLog, values: SetValues) {
    const { weightKg: _w, reps: _r, durationSeconds: _d, ...rest } = log
    return run(() => sessions.updateSet({ ...rest, ...values }))
  }

  const blocks: Array<{ name: string; units: Unit[] }> = []
  for (const unit of units) {
    const last = blocks[blocks.length - 1]
    if (last && last.name === unit.block) last.units.push(unit)
    else blocks.push({ name: unit.block, units: [unit] })
  }

  function membersOf(unit: Unit): ExerciseCardProps[] {
    const list = unit.itemIds.map((id) => itemsById.get(id)).filter((i): i is RoutineItem => i !== undefined)
    const groupKey = list[0]?.groupKey
    return list.map((item, index) => {
      const last = index === list.length - 1
      const label =
        unit.kind === 'fileGroup' ? `${groupKey ?? ''}${index + 1}` : unit.kind === 'sessionGroup' ? String(index + 1) : undefined

      let restText: string | undefined
      if (unit.kind === 'sessionGroup') {
        const rests = list.flatMap((m) => (m.restSeconds ? [m.restSeconds] : []))
        if (last && rests.length) restText = `${formatRest(Math.max(...rests))} de descanso al cerrar la vuelta`
      } else if (item.restSeconds) {
        restText = !last && unit.kind === 'fileGroup'
          ? `${formatRest(item.restSeconds)} y pasás al ${`${groupKey ?? ''}${index + 2}`}`
          : `${formatRest(item.restSeconds)} de descanso`
      }

      const previous = previousLogs.get(item.id)?.last ?? []
      const sets: SetView[] = Array.from({ length: item.sets }, (_, i) => {
        const setNumber = i + 1
        const done = doneByKey.has(keyOf(item.id, setNumber))
        const isNext = next?.itemId === item.id && next.setNumber === setNumber
        return { setNumber, state: done ? 'done' : isNext ? 'next' : 'pending', values: shownValues(item, setNumber) }
      })

      return {
        item,
        name: nameOf(item),
        swapped: !sameExercise(nameOf(item), item.name),
        label,
        power: unit.kind === 'fileGroup' && index === 1,
        sets,
        load: loadOf(item),
        // without being able to read the profile it is unknown whether the 1RM would be of added weight or the total
        onLoadMax: bodyData.of(nameOf(item)).body === 'unknown' ? undefined : () => void openMaxSheet(item),
        bodyweight: bodyData.of(nameOf(item)).marked
          ? { needsWeight: bodyData.weights.length === 0, oldRm: rmFor(item).old, onReview: () => void openMaxSheet(item, true) }
          : undefined,
        lastTimeText: previous.length
          ? `La vez anterior (${formatShortDate(previous.reduce((min, l) => (l.doneAt < min ? l.doneAt : min), previous[0].doneAt))}): ${describeLastTime(previous)}`
          : undefined,
        restText,
        canJoin: unit.kind === 'single' && !sets.some((s) => s.state === 'done'),
        onTapSet: (n: number) => tapSet(item, n),
        onLongPressSet: (n: number) => openEditor(item, n),
        onHowTo: () => setSheet({ sessionId: session!.id, kind: 'howto', itemId: item.id }),
        onSwap: () => setSheet({ sessionId: session!.id, kind: 'swap', itemId: item.id }),
        onJoin: () => setSheet({ sessionId: session!.id, kind: 'join', itemId: item.id }),
        onUnswap: () => void changeOverrides((o) => unswap(o, item.id), SWAP_FAILED),
        onHistory: () => navigate(`/historial/${encodeURIComponent(keyOfName(nameOf(item)))}`, { state: { name: nameOf(item) } }),
      }
    })
  }

  const headTitle = day.title ? splitDayTitle(day.title) : undefined
  const sheetItem = sheet?.sessionId === session.id ? itemsById.get(sheet.itemId) : undefined
  const editingItem = editing?.sessionId === session.id ? itemsById.get(editing.itemId) : undefined
  const editingLog = editing ? doneByKey.get(keyOf(editing.itemId, editing.setNumber)) : undefined

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col">
      <header className="sticky top-0 z-10 flex flex-col gap-2.5 border-b border-line bg-bar px-4 pb-3 pt-4">
        <div className="flex items-center gap-2.5">
          <Link to="/" aria-label="Volver al inicio" className="flex h-11 w-11 flex-none items-center justify-center rounded-xl text-fg">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
          </Link>
          <div className="flex min-w-0 flex-1 flex-col">
            <h1 className="m-0 line-clamp-2 font-display text-[24px] font-bold leading-[1.1]">{headTitle ? `${day.name} · ${headTitle.head}` : day.name}</h1>
            {headTitle?.rest && <span className="truncate text-[13px] text-muted">{headTitle.rest}</span>}
            <span className="text-sm text-muted">{minutesSince(session.startedAt, now)} min · {doneItems} de {items.length} ejercicios</span>
          </div>
        </div>
        <div
          role="progressbar"
          aria-label="Progreso de la sesión"
          aria-valuemin={0}
          aria-valuemax={items.length}
          aria-valuenow={doneItems}
          className="h-1.5 overflow-hidden rounded-[3px] bg-line"
        >
          <div className="h-1.5 bg-accent" style={{ width: `${items.length ? (doneItems / items.length) * 100 : 0}%` }} />
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-4 px-4 py-4">
        {day.notice && (
          <p className="m-0 flex items-start gap-2.5 rounded-xl bg-warnbg px-3.5 py-3 text-[15px] font-medium text-warn">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-px flex-none"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17h.01" /></svg>
            {day.notice}
          </p>
        )}
        {problem && (
          <p role="alert" className="m-0 rounded-xl bg-warnbg px-3.5 py-3 text-[15px] font-semibold text-warn">
            {problem}
          </p>
        )}

        {blocks.map((block) => {
          const blockItems = block.units.flatMap((u) => u.itemIds.map((id) => itemsById.get(id)).filter((i): i is RoutineItem => !!i))
          const blockDone = blockItems.length > 0 && blockItems.every(isItemDone)
          const isOpen = openBlocks.has(block.name)

          return (
            <section key={block.name} aria-label={block.name} className="flex flex-col gap-2.5">
              {blockDone ? (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenBlocks((prev) => { const s = new Set(prev); if (!s.delete(block.name)) s.add(block.name); return s })}
                  className="flex min-h-12 items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 text-left"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-donebg text-done">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  </span>
                  <span className="flex-1 font-semibold">{block.name}</span>
                  <span className="text-sm text-muted">{blockItems.length} de {blockItems.length}</span>
                </button>
              ) : (
                <h2 className="m-0 font-display text-[15px] font-semibold uppercase tracking-[0.09em] text-muted">{block.name}</h2>
              )}

              {(!blockDone || isOpen) &&
                block.units.map((unit) => {
                  const key = unitKey(unit)
                  const planned = unitSetOrder(unit, itemsById)
                  const doneSets = planned.filter((s) => doneByKey.has(keyOf(s.itemId, s.setNumber))).length
                  const containsNext = key === activeKey
                  const rounds = Math.max(0, ...unit.itemIds.map((id) => itemsById.get(id)?.sets ?? 0))
                  const pending = planned.find((s) => !doneByKey.has(keyOf(s.itemId, s.setNumber)))
                  return (
                    <UnitCard
                      key={key}
                      unit={unit}
                      members={membersOf(unit)}
                      highlighted={containsNext}
                      expanded={containsNext || (doneSets > 0 && doneSets < planned.length) || expandedUnits.has(key)}
                      round={pending?.setNumber ?? rounds}
                      rounds={rounds}
                      doneSets={doneSets}
                      totalSets={planned.length}
                      onExpand={() => setExpandedUnits((prev) => new Set(prev).add(key))}
                      onSeparate={unit.kind === 'sessionGroup' ? () => void changeOverrides((o) => unit.itemIds.reduce(separate, o), SEPARATE_FAILED) : undefined}
                      anchorRef={containsNext ? (el) => { activeCard.current = el } : undefined}
                    />
                  )
                })}
            </section>
          )
        })}
      </main>

      <div className="sticky bottom-0 border-t border-line bg-bar px-4 pb-5 pt-3">
        <div className="mb-2 flex flex-col"><AddRunLink to="/correr/nueva?de=dia" /></div>
        <Link to="/cierre" className="flex h-[52px] items-center justify-center rounded-xl border border-line2 text-base font-bold text-fg">
          Terminar sesión
        </Link>
        {logs.length === 0 && (
          <button type="button" onClick={() => void discardSession()} className="mt-1 flex h-11 w-full items-center justify-center text-sm text-muted underline">
            Descartar sesión
          </button>
        )}
      </div>

      {editing && editingItem && (
        <SetEditor
          key={`${editing.itemId}#${editing.setNumber}`}
          title={`Serie ${editing.setNumber} · ${nameOf(editingItem)}`}
          timed={parseReps(editingItem.reps).kind === 'time'}
          initial={shownValues(editingItem, editing.setNumber)}
          done={editingLog !== undefined}
          onClose={() => setEditing(undefined)}
          onRemove={() => {
            setEditing(undefined)
            if (editingLog) void run(() => sessions.removeSet(editingLog.id))
          }}
          onSave={(values) => {
            setEditing(undefined)
            if (editingLog) void updateLog(editingLog, values)
            else void tick(editingItem, editing.setNumber, values)
          }}
        />
      )}

      {sheet?.kind === 'howto' && sheetItem && (
        <Suspense fallback={null}>
          <HowToSheet
            name={nameOf(sheetItem)}
            names={names}
            note={sheetItem.notes}
            noteFor={sameExercise(nameOf(sheetItem), sheetItem.name) ? undefined : sheetItem.name}
            onClose={() => setSheet(undefined)}
          />
        </Suspense>
      )}
      {sheet?.kind === 'swap' && sheetItem && (
        <SwapSheet
          item={sheetItem}
          currentName={nameOf(sheetItem)}
          names={names}
          onClose={() => setSheet(undefined)}
          onChoose={(name) => {
            setSheet(undefined)
            void changeOverrides((o) => (sameExercise(name, sheetItem.name) ? unswap(o, sheetItem.id) : swap(o, sheetItem.id, name)), SWAP_FAILED)
          }}
        />
      )}
      {sheet?.kind === 'max' && sheetItem && sameExercise(nameOf(sheetItem), sheet.name) && (
        <MaxSheet
          exerciseName={sheet.name}
          currentKg={rmFor(sheetItem).addedKg}
          bodyweight={bodyData.of(sheet.name).marked ? { weights: bodyData.weights, current: maxOf(sheetItem), review: sheet.review, logs: sheet.logs } : undefined}
          estimate={sheet.estimate}
          targetLoads={items.filter((i) => sameExercise(nameOf(i), sheet.name)).map((i) => i.targetLoad)}
          week={week}
          onClose={() => setSheet(undefined)}
        />
      )}
      {sheet?.kind === 'join' && sheetItem && (
        <JoinSheet
          baseName={nameOf(sheetItem)}
          candidates={joinCandidates(sheetItem, items, session.overrides, logs)}
          nameOf={nameOf}
          onClose={() => setSheet(undefined)}
          onJoin={(ids) => {
            setSheet(undefined)
            void changeOverrides((o) => join(o, [sheetItem.id, ...ids]), JOIN_FAILED)
          }}
        />
      )}
    </div>
  )
}
