/** When to sync. None of this blocks a screen: runs go in the background. */
import { readNotes } from './outbox'
import { liveQuery } from 'dexie'
import type { GymDb } from '../db'
import type { SyncOutcome } from './protocol'
import type { SyncedTable } from './track'

const AFTER_CHANGE_MS = 5_000
const RETRY_MS = [10_000, 30_000, 120_000, 300_000]
/** Their changes do not wait, deletions included. */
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
      if (retry !== undefined) return // there is already one waiting
      retry = setTimeout(() => {
        retry = undefined
        // while hidden it does not retry: on becoming visible again it syncs anyway
        if (document.visibilityState !== 'hidden') void run()
      }, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)])
      failures++
    } else {
      // it worked, or someone needs to do something (the password, updating the app): it does not insist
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

  // What is new to upload: each record has its own `token`. What is set aside does not count.
  let seen: Set<string> | undefined
  const subscription = liveQuery(async () => {
    const waiting = (await readNotes(db)).filter(o => o.blocked === undefined)
    const sessions = await db.sessions.bulkGet(waiting.filter(o => o.table === 'sessions').map(o => o.id))
    const finished = new Set(sessions.filter(s => s?.finishedAt).map(s => s!.id))
    // a finished session, reminders and food: the phone is usually locked right after, and that is when iOS
    // throttles the app
    return waiting.map(o => ({ token: o.token, urgent: URGENT.has(o.table) || (o.table === 'sessions' && finished.has(o.id)) }))
  }).subscribe({
    next: waiting => {
      const before = seen
      seen = new Set(waiting.map(o => o.token))
      // the startup run goes out only here: that way nothing recorded before looking is left not uploaded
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
