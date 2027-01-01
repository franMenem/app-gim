import { useEffect, useRef, useState } from 'react'
import { SlashBreaks } from '../../components/SlashBreaks'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useRepos } from '../../data/ReposProvider'
import { useBody, useCurrentMaxes, useExerciseNames, useMetaValue, useOpenSession, useRoutineWeek, useSessionLogs, useSessionTree } from '../../data/hooks'
import type { ExerciseNames } from '../../domain/aliases'
import { rmLine, rmOf } from '../../domain/bodyweight'
import { formatPercent, helpText, plannedLoad } from '../../domain/load'
import { effectiveName } from '../../domain/overrides'
import { buildUnits, nextSet, unitSetOrder, type Unit } from '../../domain/plan'
import { prefillFor, type Prefill } from '../../domain/prefill'
import { formatWeight } from '../../domain/text'
import { remainingSeconds, shiftEnd } from '../../domain/timer'
import type { RoutineItem, SessionOverrides, SetLog } from '../../domain/types'
import { formatClock, minutesSince, splitDayTitle } from '../../lib/format'
import { useWakeLock } from '../../lib/wakeLock'

const TICK_MS = 250
/** How long "¡A la serie!" is shown before going back to the day. */
const FINISH_GRACE_MS = 2000
const RING_RADIUS = 120
/** The ring measures 280 px, but shrinks on low screens so that everything fits without scrolling. */
const RING_SIZE = 'min(280px, 36dvh)'
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

function useNow(everyMs: number): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), everyMs)
    return () => window.clearInterval(id)
  }, [everyMs])
  return now
}

/** "72,5 kg × 5", "× 15" (no weight), "60 s" (timed); undefined if there is no prefill. */
function describePrefill({ weightKg, reps, durationSeconds }: Prefill): string | undefined {
  const amount = durationSeconds !== undefined ? `${durationSeconds} s` : reps !== undefined ? String(reps) : undefined
  if (weightKg === undefined) {
    if (amount === undefined) return undefined
    return durationSeconds !== undefined ? amount : `× ${amount}`
  }
  return amount === undefined ? `${formatWeight(weightKg)} kg` : `${formatWeight(weightKg)} kg × ${amount}`
}

/** Label of the exercise within its group ("A1"); groups built during the session carry no label. */
function labelOf(unit: Unit | undefined, item: RoutineItem): string | undefined {
  if (unit?.kind !== 'fileGroup') return undefined
  return `${item.groupKey ?? ''}${unit.itemIds.indexOf(item.id) + 1}`
}

/** "Par A · vuelta 3 de 4 completa" for groups; "Press Militar · serie 1 de 3 hecha" for standalone exercises. */
function describeJustDone(
  last: SetLog, units: Unit[], itemsById: Map<string, RoutineItem>, overrides: SessionOverrides, done: Set<string>, names: ExerciseNames,
): string | undefined {
  const item = last.itemId === undefined ? undefined : itemsById.get(last.itemId)
  const unit = item && units.find((u) => u.itemIds.includes(item.id))
  if (!item || !unit) return undefined
  if (unit.kind === 'single') return `${effectiveName(item, overrides, names)} · serie ${last.setNumber} de ${item.sets} hecha`

  const members = unit.itemIds.map((id) => itemsById.get(id)).filter((m): m is RoutineItem => m !== undefined)
  const rounds = Math.max(...members.map((m) => m.sets))
  const complete = unitSetOrder(unit, itemsById).filter((s) => s.setNumber === last.setNumber).every((s) => done.has(`${s.itemId}#${s.setNumber}`))
  const title = unit.kind === 'fileGroup'
    ? `${members.length === 2 ? 'Par' : 'Superserie'} ${members[0].groupKey ?? ''}`.trim()
    : 'Superserie'
  return `${title} · vuelta ${last.setNumber} de ${rounds}${complete ? ' completa' : ''}`
}

export function Rest() {
  const navigate = useNavigate()
  const location = useLocation()
  const { meta, history } = useRepos()
  const endAt = useMetaValue('restEndAt')
  const restFor = useMetaValue('restFor')
  const session = useOpenSession()
  const tree = useSessionTree(session)
  const shownWeek = useRoutineWeek(tree)
  const logs = useSessionLogs(session?.id)
  const currentMax = useCurrentMaxes()
  const names = useExerciseNames()
  const body = useBody()
  const now = useNow(TICK_MS)
  const leaving = useRef(false)
  const vibrated = useRef(false)
  const [lastSession, setLastSession] = useState<{ key: string; logs: SetLog[] }>()

  useWakeLock(session != null)

  const day = session ? tree?.days.find((d) => d.id === session.dayId) : undefined
  const items = day?.items ?? []
  const itemsById = new Map(items.map((i) => [i.id, i]))
  const units = session && day ? buildUnits(items, session.overrides) : []
  const next = session && logs ? nextSet(units, itemsById, logs) : null
  const nextItem = next ? itemsById.get(next.itemId) : undefined
  const nextName = nextItem && session && names ? effectiveName(nextItem, session.overrides, names) : undefined
  // with the group's keys: a rename that arrives during the rest changes which history is read
  const nextKey = next && nextName && names ? `${next.itemId}#${next.setNumber}#${nextName}#${names.keysOf(nextName).join()}` : undefined

  useEffect(() => {
    if (!nextKey || !nextItem || !next || !nextName || !session) return
    let cancelled = false
    history.lastValuedLogs(names!.keyOf(nextName), session.id).then(
      (last) => { if (!cancelled) setLastSession({ key: nextKey, logs: last }) },
      () => undefined,
    )
    return () => { cancelled = true }
    // `nextKey` summarizes exercise, set and name; the rest does not change while resting
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextKey, session?.id, history])

  const dayPath = session ? `/dia/${session.dayId}` : '/'
  const sessionKnown = session !== undefined
  const remaining = endAt ? remainingSeconds(endAt, now) : 0

  /** Deletes the rest and goes back to the day; if arrived from the day, it goes back to that same history entry. */
  function leave() {
    if (leaving.current) return
    leaving.current = true
    void Promise.all([meta.set('restEndAt', undefined), meta.set('restFor', undefined)]).catch(() => undefined)
    if (session && location.key !== 'default') navigate(-1)
    else navigate(dayPath, { replace: true })
  }

  useEffect(() => {
    if (!endAt) return
    if (remaining > 0) vibrated.current = false
    if (now.getTime() - Date.parse(endAt) >= FINISH_GRACE_MS) {
      // without the session yet it is unknown which day to go back to
      if (sessionKnown) leave()
      return
    }
    if (remaining === 0 && !vibrated.current) {
      vibrated.current = true
      navigator.vibrate?.([200, 100, 200])
    }
    // `leave` only depends on values that are stable during the rest
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, endAt, sessionKnown])

  async function shift(deltaSeconds: number) {
    if (!endAt) return
    try {
      await meta.set('restEndAt', shiftEnd(endAt, deltaSeconds, new Date()))
    } catch {
      // if it could not be saved, the timer goes on with the previous end
    }
  }

  const loading = (
    <main className="mx-auto max-w-[480px] px-4 pb-24 pt-6">
      <p aria-busy="true" className="m-0 text-muted">Cargando…</p>
    </main>
  )
  if (endAt === undefined || restFor === undefined || session === undefined || tree === undefined) return loading
  if (session === null || !day) return <Navigate to="/" replace />
  if (logs === undefined || names === undefined) return loading
  if (endAt === null) return <Navigate to={dayPath} replace />

  const total = Math.max(Number(restFor) || 0, remaining, 1)
  const finished = remaining === 0
  const done = new Set(logs.flatMap((l) => (l.itemId === undefined ? [] : [`${l.itemId}#${l.setNumber}`])))
  const lastLog = logs.filter((l) => l.itemId !== undefined).reduce<SetLog | undefined>((a, l) => (!a || l.doneAt >= a.doneAt ? l : a), undefined)
  const context = lastLog && describeJustDone(lastLog, units, itemsById, session.overrides, done, names)
  const nextUnit = nextItem && units.find((u) => u.itemIds.includes(nextItem.id))
  const nextLabel = nextItem && labelOf(nextUnit, nextItem)
  // computed on render: a 1RM that arrives during the rest changes the kilos
  let nextValues: string | undefined
  let nextBody: { line?: string; help?: string } = {}
  // without knowing the week, no kilos are announced: they could be another week's
  if (next && nextItem && nextName && currentMax && body && shownWeek !== undefined && lastSession && lastSession.key === nextKey) {
    const rm = rmOf(currentMax.get(names.keyOf(nextName)), body.of(nextName).body)
    const load = plannedLoad(nextItem.targetLoad, shownWeek?.week, rm.base)
    if (load.state === 'unknown') nextBody = { help: 'No se pudo leer tu perfil: no puedo calcular los kilos.' }
    if (load.state === 'ready' && load.body) nextBody = { line: rmLine(rm, formatPercent(load.percent)), help: helpText(load) }
    nextValues = describePrefill(prefillFor(nextItem.reps, next.setNumber, lastSession.logs, load))
  }
  const head = splitDayTitle(day.title).head

  return (
    <div className="mx-auto flex min-h-dvh max-w-[480px] flex-col gap-4 px-4 pb-5 pt-4 [@media(min-height:760px)]:gap-6">
      <div className="flex items-center justify-between gap-3">
        <button type="button" aria-label="Volver al día" onClick={leave} className="flex h-11 w-11 items-center justify-center rounded-xl text-fg">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <span className="text-sm text-muted">{day.name}{head ? ` · ${head}` : ''} · {minutesSince(session.startedAt, now)} min</span>
        <span className="w-11" />
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <span className="font-display text-base font-semibold uppercase tracking-[0.1em] text-muted">Descanso</span>
        {context && <span className="text-[15px] text-soft">{context}</span>}
      </div>

      <div className="relative self-center" style={{ width: RING_SIZE, height: RING_SIZE }}>
        <svg width="100%" height="100%" viewBox="0 0 280 280" aria-hidden="true">
          <circle cx="140" cy="140" r={RING_RADIUS} fill="none" strokeWidth="14" className="stroke-surface2" />
          <circle
            cx="140" cy="140" r={RING_RADIUS} fill="none" strokeWidth="14" strokeLinecap="round"
            strokeDasharray={RING_LENGTH} strokeDashoffset={RING_LENGTH * (1 - Math.min(1, remaining / total))}
            transform="rotate(-90 140 140)" className={finished ? 'stroke-done' : 'stroke-accent'}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
          <span role="timer" className="font-display font-bold leading-none tabular-nums" style={{ fontSize: 'min(88px, 12.5dvh)' }}>{formatClock(remaining)}</span>
          {finished
            ? <span role="status" className="text-lg font-bold text-done">¡A la serie!</span>
            : <span className="text-[15px] text-muted">de {formatClock(total)}</span>}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <button type="button" onClick={() => void shift(-15)} className="h-14 rounded-xl border border-line bg-surface text-[17px] font-bold">−15 s</button>
        <button type="button" onClick={() => void shift(15)} className="h-14 rounded-xl border border-line bg-surface text-[17px] font-bold">+15 s</button>
        <button type="button" onClick={leave} className="h-14 rounded-xl bg-accent text-[17px] font-bold text-onaccent">Saltar</button>
      </div>

      <section aria-label="Lo que sigue" className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-3.5">
        <span className="text-sm font-semibold text-muted">Lo que sigue</span>
        {next && nextItem && nextName ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 text-lg font-bold [overflow-wrap:anywhere]">{nextLabel ? `${nextLabel} ` : ''}{nextName} · serie {next.setNumber}</span>
              {nextValues && <span className="shrink-0 font-display text-[22px] font-bold text-accent">{nextValues}</span>}
            </div>
            {nextBody.line && <span className="min-w-0 text-sm text-muted"><SlashBreaks text={nextBody.line} /></span>}
            {nextBody.help && <span className="text-sm font-semibold text-warn">{nextBody.help}</span>}
            {nextItem.notes && <span className="text-sm text-muted">{nextItem.notes}</span>}
          </>
        ) : (
          <span className="text-[17px] font-bold">Era la última serie. Podés terminar la sesión.</span>
        )}
      </section>

      {'wakeLock' in navigator && (
        <p className="m-0 mt-auto flex items-center justify-center gap-2 text-[13px] text-muted">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2" /><path d="M11 18h2" /></svg>
          La pantalla queda encendida durante la sesión
        </p>
      )}
    </div>
  )
}
