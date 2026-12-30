/** Cuándo sincronizar. Nada de esto bloquea una pantalla: las corridas van por detrás. */
import { readNotes } from './outbox'
import { liveQuery } from 'dexie'
import type { GymDb } from '../db'
import type { SyncOutcome } from './protocol'
import type { SyncedTable } from './track'

const AFTER_CHANGE_MS = 5_000
const RETRY_MS = [10_000, 30_000, 120_000, 300_000]
/** Sus cambios no esperan, tampoco los borrados. */
const URGENT: ReadonlySet<SyncedTable> = new Set([
  'reminders', 'reminderLogs', 'reminderPlans', 'stockEvents', 'foodEntries', 'customFoods', 'calorieGoals', 'waterLogs', 'waterGoals',
  'dietDays', 'dietNotes', 'foodMarks', 'runs', 'injuries', 'bodyWeights', 'bodyweightExercises', 'labReports',
])

export function startScheduler(sync: () => Promise<SyncOutcome>, db: GymDb): () => void {
  let stopped = false
  let failures = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let debounce: ReturnType<typeof setTimeout> | undefined

  function cancelRetry() {
    clearTimeout(retry)
    retry = undefined
  }

  async function run() {
    if (stopped) return
    let outcome: SyncOutcome
    try {
      outcome = await sync()
    } catch {
      outcome = 'server_error'
    }
    if (stopped) return
    if (outcome === 'offline' || outcome === 'server_error') {
      if (retry !== undefined) return // ya hay uno en espera
      retry = setTimeout(() => {
        retry = undefined
        // escondida no reintenta: al volver a verse sincroniza igual
        if (document.visibilityState !== 'hidden') void run()
      }, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)])
      failures++
    } else {
      // salió bien, o hace falta que alguien haga algo (la contraseña, actualizar la app): no se insiste
      cancelRetry()
      failures = 0
    }
  }

  const onVisibility = () => {
    if (document.visibilityState === 'visible') void run()
  }
  const onOnline = () => {
    cancelRetry()
    failures = 0
    void run()
  }

  // Lo nuevo por subir: cada anotación tiene un `token` propio. Lo apartado no cuenta.
  let seen: Set<string> | undefined
  const subscription = liveQuery(async () => {
    const waiting = (await readNotes(db)).filter(o => o.blocked === undefined)
    const sessions = await db.sessions.bulkGet(waiting.filter(o => o.table === 'sessions').map(o => o.id))
    const finished = new Set(sessions.filter(s => s?.finishedAt).map(s => s!.id))
    // una sesión terminada, los avisos y la comida: se suele bloquear el teléfono enseguida, y ahí iOS frena la app
    return waiting.map(o => ({ token: o.token, urgent: URGENT.has(o.table) || (o.table === 'sessions' && finished.has(o.id)) }))
  }).subscribe({
    next: waiting => {
      const before = seen
      seen = new Set(waiting.map(o => o.token))
      // la corrida del arranque sale recién acá: así nada anotado antes de mirar queda sin subir
      if (!before) return void run()
      const fresh = waiting.filter(o => !before.has(o.token))
      if (fresh.length === 0) return
      clearTimeout(debounce)
      if (fresh.some(o => o.urgent)) void run()
      else debounce = setTimeout(() => void run(), AFTER_CHANGE_MS)
    },
    error: () => void run(),
  })

  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('online', onOnline)

  return () => {
    stopped = true
    subscription.unsubscribe()
    cancelRetry()
    clearTimeout(debounce)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onOnline)
  }
}
