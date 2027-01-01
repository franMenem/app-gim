/** A sync run: uploads what is pending, downloads what is new and applies it in one go. */
import { readNotes } from './outbox'
import { checkForUpdate } from '../../lib/pwa'
import type { GymDb } from '../db'
import { applyRemote, changeKey, type Sent } from './apply'
import { ApiError, type SyncApi } from './client'
import { inLine, syncTurn } from './lock'
import type { Change, Row, SyncOutcome } from './protocol'
import {
  CURSOR_KEY, CURSOR_PREFIX, SERVER_KEY, SERVER_PREFIX, SYNCED_TABLES, trackPut, trackUntracked, type OutboxRow, type SyncedTable,
} from './track'

export type { SyncOutcome } from './protocol'

const BATCH_SIZE = 200

type Pending = { key: string; token: string; change: Change }

/**
 * A split send can be cut halfway, so the order takes care that the server never ends up with something half done:
 * - first the set deletions: no device sees a session deleted before its sets;
 * - then the routine ones: nobody sees a routine without its days and starts recovering them;
 * - in creations, children before the routine (a routine never arrives without days) and the session before its sets.
 */
const PUT_ORDER: Record<SyncedTable, number> = {
  // the equivalence uploads before the exercises: nobody sees the new name without its history
  exerciseAliases: 2.5, routineItems: 3, routineDays: 4, routines: 5, sessions: 6, setLogs: 7, exerciseMaxes: 8, reminderPlans: 8.5, reminders: 9, stockEvents: 9.5, reminderLogs: 10,
  foodEntries: 11, customFoods: 12, calorieGoals: 13,
  waterLogs: 14, waterGoals: 15, dietDays: 16, dietNotes: 17, foodMarks: 18,
  runs: 19,
  labReports: 20,
  // the injury before the session that answers it; the weight and the mark before the 1RM that counts the body
  injuries: 5.5, bodyWeights: 7.3, bodyweightExercises: 7.6,
}
const rank = (o: OutboxRow) => (o.op === 'put' ? PUT_ORDER[o.table] : o.table === 'setLogs' ? 0 : o.table === 'routines' ? 1 : 2)

/** What is recorded that has not traveled in this run yet (nor is set aside), built with the row as it is now. */
async function nextBatch(db: GymDb, sent: Sent, size: number): Promise<Pending[]> {
  return db.transaction('r', [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta], async () => {
    const waiting = (await readNotes(db))
      .filter(o => o.blocked === undefined && sent.get(o.key)?.token !== o.token)
      .sort((a, b) => rank(a) - rank(b) || a.queuedAt.localeCompare(b.queuedAt))
      .slice(0, size)
    return Promise.all(waiting.map(async o => {
      const row = await db.table<Row, string>(o.table).get(o.id)
      const change: Change = row ? { table: o.table, op: 'put', row } : { table: o.table, op: 'delete', id: o.id, updatedAt: o.updatedAt }
      return { key: o.key, token: o.token, change }
    }))
  })
}

/**
 * The server database is another one or went back: cursor to 0 and everything here recorded for upload, with its dates
 * (newest wins). It is saved right away: if the run is cut, the next one sends everything recorded again from the
 * start and nothing is applied until one reaches the end (there is no partial progress).
 */
async function startOver(db: GymDb, connectedAt: string, serverId: string): Promise<void> {
  await db.transaction('rw', [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta], async () => {
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    for (const table of SYNCED_TABLES) await trackPut(db, table, await db.table<Row, string>(table).toArray())
    // without a full download there is no cursor yet and it is not created: `useDietSync` takes its presence to
    // mean "the diet has arrived"
    if (await db.meta.get(CURSOR_KEY)) await db.meta.put({ key: CURSOR_KEY, value: '0' })
    await db.meta.put({ key: SERVER_KEY, value: serverId })
  })
}

/**
 * Records for upload the rows that have no record. Does not rewrite those that already have one: a new `token` is a
 * change for `scheduler.ts`, which would sync again without waiting, and while it failed the run would never end.
 */
async function queueUntracked(db: GymDb, connectedAt: string): Promise<void> {
  await db.transaction('rw', [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta], async () => {
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    for (const table of SYNCED_TABLES) await trackUntracked(db, table)
  })
}

/**
 * Downloading from 0 hides that this device had received more than the server has, and that is the only thing that
 * gives away a database restored with the same identifier. So, before that, each saved cursor is shown to the server
 * along with the identifier of the one that delivered it; nothing of the response is used. Since the identifier goes
 * along, repeating the query (lost response, cut run) does not change it again: it no longer matches.
 */
async function showOldCursors(db: GymDb, api: SyncApi, connectedAt: string): Promise<void> {
  for (const { key, value } of await db.meta.where('key').startsWith(CURSOR_PREFIX).toArray()) {
    // the mark of the same version as the cursor; versions before per-version marks used the common one
    const mark = (await db.meta.get(SERVER_PREFIX + key.slice(CURSOR_PREFIX.length))) ?? (await db.meta.get(SERVER_PREFIX))
    const cursor = Number(value) || 0
    if (mark === undefined || cursor === 0) continue
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    await api.sync({ schema: 1, cursor, changes: [], serverId: mark.value })
  }
}

/**
 * Records are not deleted until the updates are applied: if something is cut before, the next run sends them
 * again (repeating duplicates nothing) and so receives again the server's version of what had arrived stale.
 */
async function exchange(db: GymDb, api: SyncApi, connectedAt: string, batchSize: number): Promise<void> {
  let serverId = (await db.meta.get(SERVER_KEY))?.value
  // without this version's mark it is unknown what the server has (see `SERVER_KEY`): until a run finishes well,
  // everything here stays recorded and it downloads from 0, ignoring the saved cursor
  const unmarked = serverId === undefined
  if (unmarked) {
    await queueUntracked(db, connectedAt)
    await showOldCursors(db, api, connectedAt)
  }
  let cursor = unmarked ? 0 : Number((await db.meta.get(CURSOR_KEY))?.value) || 0
  let restarted = false
  const sent: Sent = new Map()
  const news = new Map<string, Change>() // the last version received of each row
  let hasMore: boolean
  do {
    // if it disconnected midway nothing else goes out (what is pending stays for when it connects again)
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    const batch = await nextBatch(db, sent, batchSize)
    const response = await api.sync({ schema: 1, cursor, changes: batch.map(p => p.change), ...(serverId === undefined ? {} : { serverId }) })
    serverId = response.serverId
    if (response.reset) {
      // only once per run: a server that insists does not leave it going in circles
      if (restarted) throw new ApiError('server_error')
      restarted = true
      await startOver(db, connectedAt, serverId)
      cursor = 0
      sent.clear()
      news.clear()
      hasMore = true
      continue
    }
    for (const { key, token } of batch) sent.set(key, { token })
    for (const { table, id, reason } of response.rejected) {
      const flight = sent.get(`${table}:${id}`)
      if (flight) flight.rejected = reason
    }
    for (const change of response.changes) {
      const key = changeKey(change)
      news.set(key, change)
      const flight = sent.get(key)
      if (flight) flight.seen = true
    }
    cursor = response.cursor
    hasMore = response.hasMore
  } while (hasMore || (await nextBatch(db, sent, 1)).length > 0)
  await applyRemote(db, [...news.values()], cursor, { sent, connectedAt, serverId })
}

/** Records how the run turned out, unless it disconnected in the meantime. */
async function record(db: GymDb, connectedAt: string, outcome: SyncOutcome): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    if ((await db.meta.get('cloudConnectedAt'))?.value !== connectedAt) return
    if (outcome !== 'ok') {
      // with no response from the server access is still expired: if overwritten, "Cuenta" would stop warning about
      // it on sign-out
      const unanswered = outcome === 'offline' || outcome === 'server_error'
      if (unanswered && (await db.meta.get('syncProblem'))?.value === 'no_access') return
      await db.meta.put({ key: 'syncProblem', value: outcome })
    } else {
      await db.meta.delete('syncProblem')
      await db.meta.put({ key: 'lastSyncAt', value: new Date().toISOString() })
    }
  })
}

async function syncOnce(db: GymDb, api: SyncApi, batchSize: number): Promise<SyncOutcome> {
  const connectedAt = (await db.meta.get('cloudConnectedAt'))?.value
  if (connectedAt === undefined) return 'not_connected'
  let outcome: SyncOutcome = 'ok'
  try {
    await exchange(db, api, connectedAt, batchSize)
  } catch (error) {
    outcome = error instanceof ApiError ? error.kind : 'server_error'
  }
  await record(db, connectedAt, outcome)
  return outcome
}

/** Across tabs, one at a time (where the browser allows it; otherwise, within this page). */
const locked = <T>(db: GymDb, run: () => Promise<T>, gaveUp: () => T): Promise<T> => inLine(syncTurn(db.name), run, gaveUp)

/** Waits for the run in progress and takes its turn: while `run` runs no other one starts. */
export function whileIdle<T>(db: GymDb, run: () => Promise<T>): Promise<T> {
  return locked(db, run, () => {
    throw new Error('la sincronización no terminó a tiempo')
  })
}

const running = new Map<GymDb, { again: boolean; done: Promise<SyncOutcome> }>()
const listeners = new Set<() => void>()
const notify = () => listeners.forEach(listener => listener())

export const isSyncing = (db: GymDb): boolean => running.has(db)

/** Notifies when a run starts or ends. */
export function subscribeSyncing(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Only one run at a time: a request during a run makes it repeat on finishing.
 * `batchSize` is shrunk by the tests to split the sends; the server does not accept more than 200.
 */
export function syncNow(db: GymDb, api: SyncApi, { batchSize = BATCH_SIZE }: { batchSize?: number } = {}): Promise<SyncOutcome> {
  const current = running.get(db)
  if (current) {
    current.again = true
    return current.done
  }
  const run = { again: false } as { again: boolean; done: Promise<SyncOutcome> }
  running.set(db, run)
  run.done = (async () => {
    try {
      let outcome: SyncOutcome
      do {
        run.again = false
        // without a turn in time it counts as no connection
        outcome = await locked<SyncOutcome>(db, () => syncOnce(db, api, batchSize), () => 'offline')
      } while (run.again)
      // all syncs go through here: the automatic one, the button's and restoring a backup's
      if (outcome === 'update_required') void checkForUpdate()
      return outcome
    } finally {
      running.delete(db)
      notify()
    }
  })()
  notify()
  return run.done
}
