/**
 * Recording of local changes, to sync them later.
 *
 * All these functions read and write `outbox` and `meta`, so they are called INSIDE the transaction that writes
 * the data: if something fails, neither the data nor the record remains. The dates that come out of here are only for
 * `updatedAt` and the records; the times of events (`startedAt`, `finishedAt`, etc.) use the real clock, because
 * `nextStamp` can run ahead.
 */
import type { Transaction } from 'dexie'
import type { GymDb } from '../db'
import { newId } from '../../lib/id'

export const SYNCED_TABLES = [
  'routines', 'routineDays', 'routineItems', 'sessions', 'setLogs', 'exerciseMaxes', 'reminders', 'reminderLogs',
  'foodEntries', 'customFoods', 'calorieGoals', 'exerciseAliases',
  'reminderPlans', 'stockEvents',
  'waterLogs', 'waterGoals',
  'injuries', 'bodyWeights', 'bodyweightExercises',
  'dietDays', 'dietNotes', 'foodMarks',
  'runs',
  'labReports',
] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

export type OutboxRow = {
  key: string /* `${table}:${id}` */; table: SyncedTable; id: string; op: 'put' | 'delete'
  updatedAt: string; queuedAt: string /* real time; kept when recording again */; token: string /* newId() on each record */; blocked?: string
}
export type SnapshotRow = { id: string; createdAt: string; json: string }

/** The keys of all cursors start with this, also those of earlier versions of the app. */
export const CURSOR_PREFIX = 'syncCursor'
/**
 * Where the download position is saved. The key carries the synced tables: an app that knew fewer ignores
 * the rows of the rest but advances its cursor, and can keep writing it (an old page left open) after
 * updating. That way that cursor is never used and, on adding a table, everything is downloaded again once.
 */
const VERSION_SUFFIX = [...SYNCED_TABLES].sort().join()
export const CURSOR_KEY = `${CURSOR_PREFIX}:${VERSION_SUFFIX}`

/**
 * Server marks start with this. On its own it is the one earlier versions shared: it is no longer written,
 * and only the query about old cursors (`showOldCursors`) reads it.
 */
export const SERVER_PREFIX = 'serverId'
/**
 * The server against which `CURSOR_KEY` is valid: it carries the same tables. If missing (first run of this version) it
 * is unknown what the server has and everything is uploaded and downloaded again; adding a table needs nothing else.
 */
export const SERVER_KEY = `${SERVER_PREFIX}:${VERSION_SUFFIX}`

/** `meta` keys that belong to sync. */
export const CLOUD_META_KEYS = ['cloudConnectedAt', CURSOR_KEY, 'lastSyncAt', 'syncProblem', 'lastStamp', SERVER_PREFIX, SERVER_KEY] as const

/**
 * Transfer between databases (see `accounts/transfer.ts`): each account's reserve in the source, and the source in
 * the destination.
 */
export const TRANSFER_PREFIX = 'transfer:'
export const TRANSFER_FROM = 'transferFrom'

/** `meta` keys that restoring a backup does not touch: the cloud ones and those of a half-done transfer. */
export const isKeptMetaKey = (key: string): boolean =>
  (CLOUD_META_KEYS as readonly string[]).includes(key) || key === TRANSFER_FROM || key.startsWith(TRANSFER_PREFIX)

const LAST_STAMP = 'lastStamp'
const STEP_MS = 2

type Stamped = { id: string; updatedAt: string }

async function lastStampMs(db: GymDb): Promise<number> {
  const stored = await db.meta.get(LAST_STAMP)
  const ms = stored === undefined ? NaN : Date.parse(stored.value)
  return Number.isNaN(ms) ? 0 : ms
}

/**
 * A date later than every date this device has seen, even if its clock is slow. The margin is 2 ms and not
 * 1 because the automatic fixes of `apply.ts` use the row's date + 1 ms: a real change has to
 * beat them, and with the same date the server keeps the first one that arrives.
 */
export async function nextStamp(db: GymDb): Promise<string> {
  const stamp = new Date(Math.max(Date.now(), (await lastStampMs(db)) + STEP_MS)).toISOString()
  await db.meta.put({ key: LAST_STAMP, value: stamp })
  return stamp
}

/** Registers a received date, so that the following changes stay above it. */
export async function sawStamp(db: GymDb, updatedAt: string): Promise<void> {
  const seen = Date.parse(updatedAt)
  if (seen > (await lastStampMs(db))) await db.meta.put({ key: LAST_STAMP, value: new Date(seen).toISOString() })
}

const keyOf = (table: SyncedTable, id: string) => `${table}:${id}`

const entry = (table: SyncedTable, row: Stamped, op: OutboxRow['op'], queuedAt: string): OutboxRow =>
  ({ key: keyOf(table, row.id), table, id: row.id, op, updatedAt: row.updatedAt, queuedAt, token: newId() })

/** A single record per row: the new one overwrites the previous one (and with that unblocks a rejected one). */
async function annotate(db: GymDb, table: SyncedTable, rows: Stamped[], op: OutboxRow['op']): Promise<void> {
  if (rows.length === 0) return
  const existing = await db.outbox.bulkGet(rows.map(r => keyOf(table, r.id)))
  const now = new Date().toISOString()
  await db.outbox.bulkPut(rows.map((row, i) => entry(table, row, op, existing[i]?.queuedAt ?? now)))
}

export function trackPut(db: GymDb, table: SyncedTable, rows: Stamped[]): Promise<void> {
  return annotate(db, table, rows, 'put')
}

/** Each row's `updatedAt` is the date of the deletion, not the one it had saved. */
export function trackDelete(db: GymDb, table: SyncedTable, rows: Stamped[]): Promise<void> {
  return annotate(db, table, rows, 'delete')
}

/** Records as `put` the rows of `table` with no record. The pending, deleted or set aside ones stay as they are. */
export async function trackUntracked(db: GymDb, table: SyncedTable): Promise<void> {
  const queued = new Set(await db.outbox.where('key').startsWith(`${table}:`).primaryKeys())
  const store = db.table<Stamped, string>(table)
  const missing = (await store.toCollection().primaryKeys()).filter(id => !queued.has(keyOf(table, id)))
  if (missing.length > 0) await trackPut(db, table, (await store.bulkGet(missing)) as Stamped[])
}

/** A set's identifier comes from what it is: ticking it on two devices gives a single record. */
export function setLogId(sessionId: string, itemId: string, setNumber: number): string {
  return `${sessionId}:${itemId}:${setNumber}`
}

/** Those that exist in version 2: the ones added later are not there yet when its upgrade runs. */
const V2_TABLES = ['routines', 'routineDays', 'routineItems', 'sessions', 'setLogs'] as const

/**
 * Upgrade to version 2: records as `put` everything already saved and leaves `lastStamp` at the latest
 * date. Runs inside the upgrade transaction: if it fails, the database stays as it was on version 1.
 */
export async function annotateExisting(tx: Transaction): Promise<void> {
  const now = new Date().toISOString()
  let newest = 0
  for (const table of V2_TABLES) {
    const rows: Stamped[] = await tx.table(table).toArray()
    for (const row of rows) newest = Math.max(newest, Date.parse(row.updatedAt) || 0)
    await tx.table('outbox').bulkPut(rows.map(row => entry(table, row, 'put', now)))
  }
  if (newest > 0) await tx.table('meta').put({ key: LAST_STAMP, value: new Date(newest).toISOString() })
}
