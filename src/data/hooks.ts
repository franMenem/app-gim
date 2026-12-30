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
 * Hooks reactivos para las pantallas. Todos devuelven `undefined` mientras cargan; los que pueden
 * no tener resultado devuelven `null` cuando ya cargaron y no hay nada, para poder distinguir ambos casos.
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
 * La rutina de una sesión, que no tiene por qué ser la activa (se puede activar otra desde otro dispositivo).
 * `null` sin sesión o si su rutina ya no existe. `undefined` mientras no se sabe: `useLiveQuery` conserva el
 * resultado anterior al cambiar de dependencia, así que solo vale el que corresponde a la rutina pedida.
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
 * Series de una sesión. Sin `sessionId` (todavía no se sabe cuál es) devuelve `undefined`, igual que mientras carga.
 * La sincronización puede cambiar la sesión abierta con la pantalla a la vista: nunca devuelve las de otra.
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
 * Las sesiones terminadas de una rutina; sin rutina, ninguna. Al cambiar de rutina nunca devuelve las de la anterior.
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
 * La semana que se muestra para una rutina: la misma en todas las pantallas y la que queda escrita al terminar una
 * sesión. `null` si no hay rutina o no usa semanas; `undefined` mientras no se sabe.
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

/** Todos los avisos, también los pausados, por hora y después nombre. */
export function useReminders(): Reminder[] | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(() => reminders.list(), [reminders])
}

/** Todos con sus horas y lo que queda, por la primera hora y después nombre. */
export function useReminderViews(): ReminderView[] | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(() => reminders.views(), [reminders])
}

/**
 * Un aviso con sus horas y su cuenta; `null` si no existe. Al cambiar `stamp` se vuelve a leer, y `fresh` dice si lo que
 * se devuelve ya es de esa lectura: sirve para no decidir con datos de antes de sincronizar.
 */
export function useReminderView(id: string, stamp = false): { view: ReminderView | null | undefined; fresh: boolean } {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ id, stamp, view: (await reminders.view(id)) ?? null }), [reminders, id, stamp])
  const own = result?.id === id ? result : undefined
  return { view: own?.view, fresh: own?.stamp === stamp }
}

/** Los movimientos de la cuenta de un aviso, lo último primero. */
export function useStockEvents(id: string): StockEvent[] | undefined {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ id, events: await reminders.stockEvents(id) }), [reminders, id])
  return result && result.id === id ? result.events : undefined
}

/** Una fila por aviso y hora. */
export type DayReminder = { reminder: Reminder; slot: string; time: string; view: ReminderView; log?: ReminderLog }

/** Los que tocan `day` ("AAAA-MM-DD"), con lo tomado. Nunca devuelve los de otro día (ver `useSessionTree`). */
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

/** Lo tomado en un mes ("AAAA-MM"). Se resume con `monthSummary`. */
export function useMonthReminderLogs(month: string): ReminderLog[] | undefined {
  const { reminders } = useRepos()
  const result = useLiveQuery(async () => ({ month, logs: await reminders.logsForMonth(month) }), [reminders, month])
  return result && result.month === month ? result.logs : undefined
}

/** Ids de los avisos con algo sin subir. */
export function useUnsyncedReminders(): string[] | undefined {
  const { reminders } = useRepos()
  return useLiveQuery(() => reminders.unsyncedIds(), [reminders])
}

const LINGER_MS = 3000

/** Los avisos sin subir hace más de 3 segundos: antes, el cartel parpadearía en cada toque. */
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
 * El día de hoy ("AAAA-MM-DD") del teléfono. iOS suele retomar la app sin recargarla: se mira de nuevo al volver y a la
 * medianoche.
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
 * Los avisos en este teléfono: el estado para mostrar y las acciones (ver `reminders/phone.ts`). `enable` se llama
 * directo desde el toque.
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

/** `undefined` mientras carga. No lanza: se usa por fuera de las pantallas, donde nada atajaría el error. */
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

/** Lo que hay en la base de la página, para mostrar antes de entrar. */
export type GuestSpace = { hasData: boolean; open?: { id: string; dayName?: string; sets: number } }

/** `undefined` mientras lee, o si no se pudo leer. */
export function useGuestSpace(): GuestSpace | undefined {
  const { db } = useCloudContext()
  return useLiveQuery(async (): Promise<GuestSpace | undefined> => {
    // `useLiveQuery` relanza el error al dibujar y dejaría la pantalla sin formulario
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

/** Valor guardado en `meta` bajo `key`: `undefined` mientras carga, `null` si no hay nada. */
export function useMetaValue(key: string): string | null | undefined {
  const { meta } = useRepos()
  return useLiveQuery(async () => (await meta.get(key)) ?? null, [meta, key])
}

/**
 * `undefined` mientras carga; `null` si no hace falta recordar el respaldo; si hace falta,
 * la fecha del último respaldo (`lastBackupAt` ausente = nunca hubo uno).
 */
export function useBackupReminder(): { lastBackupAt?: string } | null | undefined {
  const { meta } = useRepos()
  return useLiveQuery(async () => {
    if (!(await backupReminderDue(new Date()))) return null
    const lastBackupAt = await meta.get('lastBackupAt')
    return lastBackupAt === undefined ? {} : { lastBackupAt }
  }, [meta])
}

/** Todas las series registradas de un ejercicio (por su clave), en cualquier sesión. */
export function useExerciseLogs(key: string): SetLog[] | undefined {
  const { history } = useRepos()
  return useLiveQuery(() => history.logsForExercise(key), [history, key])
}

/** Todas las series de todos los ejercicios. */
export function useAllLogs(): SetLog[] | undefined {
  const { history } = useRepos()
  return useLiveQuery(() => history.allLogs(), [history])
}

/** Cómo se llama hoy cada ejercicio. Si no se puede leer, como si ninguno hubiera cambiado de nombre. */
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

/** El RM vigente de cada ejercicio, por su clave. Si no se pueden leer, como si no hubiera ninguno. */
export function useCurrentMaxes(): Map<string, ExerciseMax> | undefined {
  const current = useReadableMaxes()
  return current === null ? NO_MAXES : current
}

/** Como `useCurrentMaxes`, pero `null` si no se pudieron leer: para no decir ni proponer nada sobre lo que no se sabe. */
export function useReadableMaxes(): Map<string, ExerciseMax> | null | undefined {
  const { maxes } = useRepos()
  return useLiveQuery(async () => {
    // `useLiveQuery` relanza el error al dibujar: sin RM la pantalla tiene que abrir igual, sin kilos calculados
    try {
      return currentMaxes(await maxes.list())
    } catch {
      return null
    }
  }, [maxes])
}

/**
 * Los RM de un ejercicio, el vigente primero; `null` si no se pudieron leer. Mientras cambia la clave nunca devuelve
 * los de la anterior.
 */
export function useExerciseMaxes(key: string): ExerciseMax[] | null | undefined {
  const { maxes } = useRepos()
  // `useLiveQuery` relanza el error al dibujar: sin RM el historial se tiene que ver igual
  const result = useLiveQuery(
    async () => ({ key, rows: await maxes.forExercise(key).catch(() => null) }),
    [maxes, key],
  )
  return result && result.key === key ? result.rows : undefined
}

/** Alternativas que se hicieron en lugar del ejercicio `name`, con cuántas veces. */
export function useDoneInstead(name: string | undefined): Array<{ name: string; count: number }> | undefined {
  const { history } = useRepos()
  return useLiveQuery(async () => (name === undefined ? [] : history.doneInstead(name)), [history, name])
}

/** Cuánto hay hoy en el teléfono. `undefined` mientras carga. */
export function useDataCounts(): DataCounts | undefined {
  return useLiveQuery(() => countData(), [])
}

/**
 * El archivo del respaldo, armado de antemano y vuelto a armar cada vez que cambian los datos, para poder
 * compartirlo en el mismo toque. `undefined` mientras se prepara; `null` si no se pudo armar.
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
  /** Hay una cuenta activa. */
  connected: boolean
  syncing: boolean
  /** Cambios anotados que todavía no subieron. */
  pending: number
  /** Cambios que el servidor no aceptó. */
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

/** Si la base local ya recibió los datos de la cuenta: `waiting` mientras todavía puede llegar la primera vez. */
export type FirstSync = 'waiting' | 'failed' | 'done'

const GRACE_MS = 10_000 // desde que cargó la página: `performance.now()` cuenta desde ahí

/** `arrived` en false: hubo una sincronización pero todavía no trajo lo que se espera (ver `useDietSync`). */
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
  // aunque se esté reintentando; salvo que falte algo que ese intento puede estar trayendo
  if (status.problem && (arrived || !status.syncing)) return 'failed'
  return status.syncing || inGrace ? 'waiting' : 'failed'
}

const STALE_AFTER_MS = 24 * 60 * 60 * 1000

/** Con cuenta y con algún cambio anotado hace más de un día (por la hora real en que se anotó). */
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
 * La última copia de antes de sumar los datos, como archivo armado de antemano (ver `useBackupFile`). `null` si no hay.
 */
export function useSnapshotFile(): File | null | undefined {
  const { db } = useCloudContext()
  return useLiveQuery(async () => {
    // Entrar también la busca, y con la base ilegible tiene que mostrar el formulario igual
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

/** Las carreras, la más reciente primero. */
export function useRuns(): Run[] | undefined {
  const { runs } = useRepos()
  return useLiveQuery(() => runs.list(), [runs])
}

export type BodyData = { weights: BodyWeight[]; of: BodyResolver }

/** El peso corporal y qué ejercicios lo cuentan. Si no se puede leer, los RM que cuentan el cuerpo quedan sin calcular. */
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
    // `today` cambia el peso actual aunque no cambie nada guardado
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stored, today],
  )
}

/** Las lesiones, también las que no se preguntan. Si no se pueden leer, ninguna: se puede cerrar igual. */
export function useInjuries(): InjuryEntry[] | undefined {
  const { profile } = useRepos()
  return useLiveQuery(async () => profile.injuries().catch(() => []), [profile])
}

/** Los análisis por fecha de extracción, el más nuevo primero. */
export function useLabReports(): LabReport[] | undefined {
  const { labs } = useRepos()
  return useLiveQuery(() => labs.list(), [labs])
}

/** Un análisis; `null` si no está (o se borró con la pantalla a la vista). Al cambiar el `id` no devuelve el anterior. */
export function useLabReport(id: string | undefined): LabReport | null | undefined {
  const { labs } = useRepos()
  const result = useLiveQuery(
    async () => ({ id, report: id === undefined ? null : ((await labs.get(id)) ?? null) }),
    [labs, id],
  )
  return result && result.id === id ? result.report : undefined
}

/** La carga sin terminar, o `null`. */
export function useLabDraft(): LabDraftState | null | undefined {
  const { labs } = useRepos()
  return useLiveQuery(async () => (await labs.draft()) ?? null, [labs])
}

/** Los análisis que el servidor rechazó: lo último que se cargó está solo en este teléfono. */
export function useBlockedLabReports(): ReadonlySet<string> | undefined {
  const { labs } = useRepos()
  return useLiveQuery(async () => new Set(await labs.blockedIds()), [labs])
}
