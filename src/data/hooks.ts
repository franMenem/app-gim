import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { exerciseNames, NO_NAMES, type ExerciseNames } from '../domain/aliases'
import { bodyResolver, unreadBody, type BodyResolver } from '../domain/bodyweight'
import type { InjuryEntry } from '../domain/pains'
import { byName, localDay, reminderLogId, remindersForDay } from '../domain/reminders'
import { currentMaxes } from '../domain/rm'
import { routineWeek, type RoutineWeek } from '../domain/schedule'
import type { BodyWeight, ExerciseMax, Reminder, ReminderLog, Routine, RoutineTree, Run, Session, SetLog, StockEvent } from '../domain/types'
import type { LabDraftState, ReminderView } from './repositories'
import type { LabReport } from '../domain/labs/types'
import { prepareBackup } from './backupActions'
import { backupReminderDue, countData, type DataCounts } from './backupService'
import { readNotes } from './sync/outbox'
import { useCloudContext } from './cloudContext'
import { findOpenSession } from './db'
import type { PhoneState } from './reminders/phone'
import { useRepos } from './ReposProvider'
import { isSyncing, subscribeSyncing } from './sync/engine'
import type { SyncOutcome } from './sync/protocol'
import { useLiveQuery } from 'dexie-react-hooks'

/*
 * Reactive hooks for the screens. All return `undefined` while loading; those that may
 * have no result return `null` once they have loaded and there is nothing, so both cases can be told apart.
 */

export function useActiveTree(): RoutineTree | null | undefined {
  const { routines } = useRepos()
  return useLiveQuery(async () => (await routines.getActiveTree()) ?? null, [routines])
}

export function useOpenSession(): Session | null | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(async () => (await sessions.getOpen()) ?? null, [sessions])
}

/**
 * A session's routine, which does not have to be the active one (another can be activated from another device).
 * `null` without a session or if its routine no longer exists. `undefined` while unknown: `useLiveQuery` keeps the
 * previous result when a dependency changes, so only the one that matches the requested routine counts.
 */
export function useSessionTree(session: Session | null | undefined): RoutineTree | null | undefined {
  const { routines } = useRepos()
  const routineId = session?.routineId
  const result = useLiveQuery(
    async () => ({ routineId, tree: routineId === undefined ? null : ((await routines.getTree(routineId)) ?? null) }),
    [routines, routineId],
  )
  if (session === undefined) return undefined
  if (session === null) return null
  return result && result.routineId === routineId ? result.tree : undefined
}

/**
 * A session's sets. Without `sessionId` (which one is not yet known) it returns `undefined`, same as while loading.
 * Sync can change the open session with the screen on view: it never returns another one's.
 */
export function useSessionLogs(sessionId: string | undefined): SetLog[] | undefined {
  const { sessions } = useRepos()
  const result = useLiveQuery(
    async () => ({ sessionId, logs: sessionId ? await sessions.logsForSession(sessionId) : undefined }),
    [sessions, sessionId],
  )
  return result && result.sessionId === sessionId ? result.logs : undefined
}

export function useFinishedSessions(routineId?: string): Session[] | undefined {
  const { sessions } = useRepos()
  return useLiveQuery(() => sessions.listFinished(routineId), [sessions, routineId])
}

/**
 * A routine's finished sessions; without a routine, none. When the routine changes it never returns the previous one's.
 */
export function useRoutineSessions(routineId: string | undefined): Session[] | undefined {
  const { sessions } = useRepos()
  const result = useLiveQuery(
    async () => ({ routineId, finished: routineId === undefined ? [] : await sessions.listFinished(routineId) }),
    [sessions, routineId],
  )
  return result && result.routineId === routineId ? result.finished : undefined
}

/**
 * The week shown for a routine: the same on every screen and the one that gets written when a session is
 * finished. `null` if there is no routine or it does not use weeks; `undefined` while unknown.
 */
export function useRoutineWeek(tree: RoutineTree | null | undefined): RoutineWeek | null | undefined {
  const finished = useRoutineSessions(tree?.routine.id)
  if (tree === undefined) return undefined
  if (tree === null) return null
  return finished && (routineWeek(tree, finished.length > 0, new Date()) ?? null)
}

export function useRoutines(): Routine[] | undefined {
  const { routines } = useRepos()
  return useLiveQuery(() => routines.list(), [routines])
}

export function useDayCounts(): Record<string, number> | undefined {
  const { routines } = useRepos()
  return useLiveQuery(() => routines.countDays(), [routines])
}

/** All reminders, paused ones too, by time and then name. */
export function useReminders(): Reminder[] | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(() => reminders.list(), [reminders])
}

/** All with their times and what is left, by the first time and then name. */
export function useReminderViews(): ReminderView[] | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(() => reminders.views(), [reminders])
}

/**
 * A reminder with its times and its count; `null` if it does not exist. When `stamp` changes it is read again, and
 * `fresh` says whether what is returned is already from that read: it serves to avoid deciding with pre-sync data.
 */
export function useReminderView(id: string, stamp = false): { view: ReminderView | null | undefined; fresh: boolean } {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ id, stamp, view: (await reminders.view(id)) ?? null }), [reminders, id, stamp])
  const own = result?.id === id ? result : undefined
  return { view: own?.view, fresh: own?.stamp === stamp }
}

/** The movements of a reminder's count, latest first. */
export function useStockEvents(id: string): StockEvent[] | undefined {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ id, events: await reminders.stockEvents(id) }), [reminders, id])
  return result && result.id === id ? result.events : undefined
}

/** One row per reminder and time. */
export type DayReminder = { reminder: Reminder; slot: string; time: string; view: ReminderView; log?: ReminderLog }

/** Those due on `day` ("AAAA-MM-DD"), with what was taken. Never returns another day's (see `useSessionTree`). */
export function useDayReminders(day: string): DayReminder[] | undefined {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => {
    const [views, logs] = await Promise.all([reminders.views(), reminders.logsForDay(day)])
    const taken = new Map(logs.map(log => [log.id, log]))
    const today = new Set(remindersForDay(views.map(v => v.reminder), day).map(r => r.id))
    const items = views.filter(v => today.has(v.reminder.id))
      .flatMap(view => view.times.map(({ slot, time }): DayReminder => {
        const log = taken.get(reminderLogId(view.reminder.id, day, slot))
        return { reminder: view.reminder, slot, time, view, ...(log && { log }) }
      }))
      .sort((a, b) => a.time.localeCompare(b.time) || byName(a.reminder.name, b.reminder.name))
    return { day, items }
  }, [reminders, day])
  return result && result.day === day ? result.items : undefined
}

export function useReminder(id: string): Reminder | null | undefined {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ id, reminder: (await reminders.get(id)) ?? null }), [reminders, id])
  return result && result.id === id ? result.reminder : undefined
}

/** What was taken in a month ("AAAA-MM"). Summarized with `monthSummary`. */
export function useMonthReminderLogs(month: string): ReminderLog[] | undefined {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ month, logs: await reminders.logsForMonth(month) }), [reminders, month])
  return result && result.month === month ? result.logs : undefined
}

/** Ids of the reminders with something not uploaded. */
export function useUnsyncedReminders(): string[] | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(() => reminders.unsyncedIds(), [reminders])
}

const LINGER_MS = 3000

/** The reminders not uploaded for more than 3 seconds: sooner, the notice would blink on every tap. */
export function useLingeringUnsynced(): ReadonlySet<string> {
  const ids = useUnsyncedReminders()
  const [late, setLate] = useState<ReadonlySet<string>>(new Set())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  useEffect(() => {
    if (!ids) return
    for (const [id, timer] of timers.current) {
      if (ids.includes(id)) continue
      clearTimeout(timer)
      timers.current.delete(id)
    }
    for (const id of ids) {
      if (!timers.current.has(id)) timers.current.set(id, setTimeout(() => setLate(before => new Set(before).add(id)), LINGER_MS))
    }
    setLate(before => ([...before].every(id => ids.includes(id)) ? before : new Set([...before].filter(id => ids.includes(id)))))
  }, [ids])

  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach(clearTimeout)
      pending.clear()
    }
  }, [])

  return late
}

/**
 * The phone's current day ("AAAA-MM-DD"). iOS usually resumes the app without reloading it: it is checked again on
 * return and at midnight.
 */
export function useToday(): string {
  const [day, setDay] = useState(() => localDay(new Date()))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      clearTimeout(timer)
      const now = new Date()
      setDay(localDay(now))
      timer = setTimeout(update, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime())
    }
    update()
    document.addEventListener('visibilitychange', update)
    window.addEventListener('pageshow', update)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('pageshow', update)
    }
  }, [])

  return day
}

/**
 * Reminders on this phone: the state to show and the actions (see `reminders/phone.ts`). `enable` is called
 * directly from the tap.
 */
export function usePhoneReminders() {
  const { phone } = useCloudContext()
  const state: PhoneState = useSyncExternalStore(phone.subscribe, phone.getState)
  const actions = useMemo(() => ({
    loadKey: () => phone.loadKey(),
    enable: () => phone.enable(),
    disable: () => phone.disable(),
    sendTest: () => phone.sendTest(),
    hideNotice: () => phone.hideNotice(),
  }), [phone])
  return { ...state, ...actions }
}

/** `undefined` while loading. Does not throw: it is used outside the screens, where nothing would catch the error. */
export function useHasActiveReminders(): boolean | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(async () => {
    try {
      return (await reminders.list()).some(r => r.isActive)
    } catch {
      return false
    }
  }, [reminders])
}

/** What is in the page's database, to show before signing in. */
export type GuestSpace = { hasData: boolean; open?: { id: string; dayName?: string; sets: number } }

/** `undefined` while reading, or if it could not be read. */
export function useGuestSpace(): GuestSpace | undefined {
  const { db } = useCloudContext()
  return useLiveQuery(async (): Promise<GuestSpace | undefined> => {
    // `useLiveQuery` rethrows the error on render and would leave the screen without a form
    try {
      const counts = await Promise.all([db.routines.count(), db.sessions.count(), db.setLogs.count()])
      const hasData = counts.some(count => count > 0)
      const session = await findOpenSession(db)
      if (!session) return { hasData }
      const sets = await db.setLogs.where('sessionId').equals(session.id).count()
      const day = await db.routineDays.get(session.dayId)
      return { hasData, open: { id: session.id, sets, ...(day ? { dayName: day.name } : {}) } }
    } catch {
      return undefined
    }
  }, [db])
}

/** Value stored in `meta` under `key`: `undefined` while loading, `null` if there is nothing. */
export function useMetaValue(key: string): string | null | undefined {
  const { meta } = useRepos()
  return useLiveQuery(async () => (await meta.get(key)) ?? null, [meta, key])
}

/**
 * `undefined` while loading; `null` if there is no need to remind about the backup; if there is,
 * the date of the last backup (`lastBackupAt` absent = there never was one).
 */
export function useBackupReminder(): { lastBackupAt?: string } | null | undefined {
  const { meta } = useRepos()
  return useLiveQuery(async () => {
    if (!(await backupReminderDue(new Date()))) return null
    const lastBackupAt = await meta.get('lastBackupAt')
    return lastBackupAt === undefined ? {} : { lastBackupAt }
  }, [meta])
}

/** All the logged sets of an exercise (by its key), in any session. */
export function useExerciseLogs(key: string): SetLog[] | undefined {
  const { history } = useRepos()
  return useLiveQuery(() => history.logsForExercise(key), [history, key])
}

/** All the sets of all exercises. */
export function useAllLogs(): SetLog[] | undefined {
  const { history } = useRepos()
  return useLiveQuery(() => history.allLogs(), [history])
}

/** What each exercise is called today. If it cannot be read, as if none had been renamed. */
export function useExerciseNames(): ExerciseNames | undefined {
  const { aliases } = useRepos()
  return useLiveQuery(async () => {
    try {
      return exerciseNames(await aliases.list())
    } catch {
      return NO_NAMES
    }
  }, [aliases])
}

const NO_MAXES = new Map<string, ExerciseMax>()

/** The current 1RM of each exercise, by its key. If they cannot be read, as if there were none. */
export function useCurrentMaxes(): Map<string, ExerciseMax> | undefined {
  const current = useReadableMaxes()
  return current === null ? NO_MAXES : current
}

/**
 * Like `useCurrentMaxes`, but `null` if they could not be read: so as not to say or offer anything about the unknown.
 */
export function useReadableMaxes(): Map<string, ExerciseMax> | null | undefined {
  const { maxes } = useRepos()
  return useLiveQuery(async () => {
    // `useLiveQuery` rethrows the error on render: without a 1RM the screen still has to open, without computed kilos
    try {
      return currentMaxes(await maxes.list())
    } catch {
      return null
    }
  }, [maxes])
}

/**
 * An exercise's 1RMs, the current one first; `null` if they could not be read. While the key changes it never returns
 * the previous one's.
 */
export function useExerciseMaxes(key: string): ExerciseMax[] | null | undefined {
  const { maxes } = useRepos()
  // `useLiveQuery` rethrows the error on render: without a 1RM the history still has to show
  const result = useLiveQuery(
    async () => ({ key, rows: await maxes.forExercise(key).catch(() => null) }),
    [maxes, key],
  )
  return result && result.key === key ? result.rows : undefined
}

/** Alternatives done instead of the exercise `name`, with how many times. */
export function useDoneInstead(name: string | undefined): Array<{ name: string; count: number }> | undefined {
  const { history } = useRepos()
  return useLiveQuery(async () => (name === undefined ? [] : history.doneInstead(name)), [history, name])
}

/** How much is on the phone today. `undefined` while loading. */
export function useDataCounts(): DataCounts | undefined {
  return useLiveQuery(() => countData(), [])
}

/**
 * The backup file, built in advance and built again every time the data changes, so that it can be
 * shared in the same tap. `undefined` while it is being prepared; `null` if it could not be built.
 */
export function useBackupFile(): File | null | undefined {
  return useLiveQuery(async () => {
    try {
      return await prepareBackup()
    } catch {
      return null
    }
  }, [])
}

export type CloudStatus = {
  /** There is an active account. */
  connected: boolean
  syncing: boolean
  /** Recorded changes not yet uploaded. */
  pending: number
  /** Changes the server did not accept. */
  blocked: number
  lastSyncAt?: string
  problem?: SyncOutcome
}

export function useCloudStatus(): CloudStatus | undefined {
  const { db, account } = useCloudContext()
  const connected = account !== undefined
  const syncing = useSyncExternalStore(subscribeSyncing, () => isSyncing(db))
  const stored = useLiveQuery(async () => {
    const [lastSyncAt, problem] = await db.meta.bulkGet(['lastSyncAt', 'syncProblem'])
    const outbox = await readNotes(db)
    const blocked = outbox.filter(o => o.blocked !== undefined).length
    return {
      pending: outbox.length - blocked,
      blocked,
      ...(lastSyncAt ? { lastSyncAt: lastSyncAt.value } : {}),
      ...(problem ? { problem: problem.value as SyncOutcome } : {}),
    }
  }, [db])
  return stored && { ...stored, connected, syncing }
}

/** Whether the local database already received the account's data: `waiting` while the first time can still arrive. */
export type FirstSync = 'waiting' | 'failed' | 'done'

const GRACE_MS = 10_000 // since the page loaded: `performance.now()` counts from then

/** `arrived` false: there was a sync but it has not yet brought what is expected (see `useDietSync`). */
export function useFirstSync(arrived = true): FirstSync | undefined {
  const status = useCloudStatus()
  const [inGrace, setInGrace] = useState(() => performance.now() < GRACE_MS)

  useEffect(() => {
    if (!inGrace) return
    const timer = setTimeout(() => setInGrace(false), GRACE_MS - performance.now())
    return () => clearTimeout(timer)
  }, [inGrace])

  if (!status) return undefined
  if (!status.connected || (status.lastSyncAt !== undefined && arrived)) return 'done'
  // even if it is retrying; unless something is missing that this attempt may be bringing
  if (status.problem && (arrived || !status.syncing)) return 'failed'
  return status.syncing || inGrace ? 'waiting' : 'failed'
}

const STALE_AFTER_MS = 24 * 60 * 60 * 1000

/** With an account and with some change recorded more than a day ago (by the real time it was recorded). */
export function useStalePending(): boolean {
  const { db } = useCloudContext()
  return useLiveQuery(async () => {
    if (!(await db.meta.get('cloudConnectedAt'))) return false
    const limit = Date.now() - STALE_AFTER_MS
    const notes = await db.transaction('r', db.tables, () => readNotes(db))
    return notes.some(o => Date.parse(o.queuedAt) < limit)
  }, [db]) ?? false
}

/**
 * The last copy from before adding the data, as a file built in advance (see `useBackupFile`). `null` if there is none.
 */
export function useSnapshotFile(): File | null | undefined {
  const { db } = useCloudContext()
  return useLiveQuery(async () => {
    // "Entrar" also looks for it, and with an unreadable database it has to show the form anyway
    try {
      const copies = await db.snapshots.toArray()
      const [copy] = copies.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      if (!copy) return null
      return new File([copy.json], `respaldo-antes-de-sumar-${copy.createdAt.slice(0, 10)}.json`, { type: 'application/json' })
    } catch {
      return null
    }
  }, [db])
}

/** The runs, most recent first. */
export function useRuns(): Run[] | undefined {
  const { runs } = useRepos()
  return useLiveQuery(() => runs.list(), [runs])
}

export type BodyData = { weights: BodyWeight[]; of: BodyResolver }

/** Bodyweight and which exercises count it. If unreadable, the 1RMs that count the body are left uncalculated. */
export function useBody(): BodyData | undefined {
  const { profile, aliases } = useRepos()
  const today = useToday()
  const stored = useLiveQuery(async () => {
    try {
      const [weights, marks, renames] = await Promise.all([profile.weights(), profile.marks(), aliases.list()])
      return { weights, marks, names: exerciseNames(renames) }
    } catch {
      return { unread: true as const }
    }
  }, [profile, aliases])
  return useMemo(
    () => stored && ('unread' in stored
      ? { weights: [], of: unreadBody }
      : { weights: stored.weights, of: bodyResolver(stored.weights, stored.marks, stored.names, new Date()) }),
    // `today` changes the current weight even if nothing stored changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stored, today],
  )
}

/** The injuries, also the ones not asked about. If they cannot be read, none: you can close anyway. */
export function useInjuries(): InjuryEntry[] | undefined {
  const { profile } = useRepos()
  return useLiveQuery(async () => profile.injuries().catch(() => []), [profile])
}

/** The lab reports by sample date, newest first. */
export function useLabReports(): LabReport[] | undefined {
  const { labs } = useRepos()
  return useLiveQuery(() => labs.list(), [labs])
}

/** One lab report; `null` if it is not there (or was deleted on screen). On `id` change it does not return the last. */
export function useLabReport(id: string | undefined): LabReport | null | undefined {
  const { labs } = useRepos()
  const result = useLiveQuery(
    async () => ({ id, report: id === undefined ? null : ((await labs.get(id)) ?? null) }),
    [labs, id],
  )
  return result && result.id === id ? result.report : undefined
}

/** The unfinished entry, or `null`. */
export function useLabDraft(): LabDraftState | null | undefined {
  const { labs } = useRepos()
  return useLiveQuery(async () => (await labs.draft()) ?? null, [labs])
}

/** The lab reports the server rejected: the last thing entered is only on this phone. */
export function useBlockedLabReports(): ReadonlySet<string> | undefined {
  const { labs } = useRepos()
  return useLiveQuery(async () => new Set(await labs.blockedIds()), [labs])
}
