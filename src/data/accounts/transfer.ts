/**
 * Transfer of the data of one database on the device (the guest space, or the database of an account that was created
 * again) to the database of an account. It does not decide when to run. The steps go in this order: `reserve` on the
 * source, `copyInto` to the destination, activate the account and `finishTransfer`. If `copyInto` fails, run
 * `restoreReserve` with what `reserve` returned.
 *
 * Source and destination are different databases, with no common transaction: the app can close between two steps.
 * So the source records which rows belong to whom (`transfer:<cuenta>`) and the destination where they came from
 * (`transferFrom`). Any step can be repeated.
 */
import { readNotes } from '../sync/outbox'
import { backupOf, OpenSessionError } from '../backupService'
import { findOpenSession, type GymDb } from '../db'
import type { BackupV1 } from '../../domain/backup'
import { dietWritten } from '../../domain/food/diet'
import type { DietDay, DietNote } from '../../domain/types'
import { forgetLabReports } from '../labs/local'
import { settleConflicts } from '../sync/apply'
import type { Row } from '../sync/protocol'
import { nextStamp, sawStamp, SYNCED_TABLES, TRANSFER_FROM, TRANSFER_PREFIX, trackPut, type SyncedTable } from '../sync/track'

/**
 * `diet`: there is a diet or guidelines; `marks`: entries without calories; `runs`: runs; `profile`: injuries,
 * bodyweights and marked exercises; `labs`: lab reports. Absent if there are none.
 */
type Counts = { routines: number; sessions: number; sets: number; diet?: boolean; marks?: number; runs?: number; profile?: number; labs?: number }
/** `reserved`: there is a half-done transfer for this account. `free`: what nobody reserved. */
export type Offer = { reserved: boolean; free: Counts | null }
/** `at` identifies this version of the list: it changes with it. */
export type Reserve = { at: string; rows: Array<[SyncedTable, string, string]> } // table, id, updatedAt

type From = { name: string; at: string }
type Rows = Record<SyncedTable, Row[]>

const reserveKey = (accountId: string) => `${TRANSFER_PREFIX}${accountId}`
const rowKey = (table: SyncedTable, id: string) => `${table}:${id}`
const synced = (db: GymDb) => SYNCED_TABLES.map(t => db.table<Row, string>(t))

async function readReserve(db: GymDb, accountId: string): Promise<Reserve | undefined> {
  const stored = await db.meta.get(reserveKey(accountId))
  return stored && (JSON.parse(stored.value) as Reserve)
}

/** Which row each one hangs from: it goes from the routine downwards, so the chain is resolved in one pass. */
const HANGS_FROM = [
  ['routineDays', 'routines', 'routineId'],
  ['routineItems', 'routineDays', 'dayId'],
  ['setLogs', 'sessions', 'sessionId'],
  ['reminderLogs', 'reminders', 'reminderId'],
  ['reminderPlans', 'reminders', 'id'],
  ['stockEvents', 'reminders', 'reminderId'],
] as const

/**
 * Which account each taken row belongs to: one listed in a reserve belongs to that one, and one not listed that
 * hangs from a taken one (entered later) belongs to the same. A session does not hang from its routine. Runs inside
 * a transaction.
 */
async function takenRows(db: GymDb): Promise<Map<string, string>> {
  const owners = new Map<string, string>()
  for (const { key, value } of await db.meta.where('key').startsWith(TRANSFER_PREFIX).toArray()) {
    const accountId = key.slice(TRANSFER_PREFIX.length)
    for (const [table, id] of (JSON.parse(value) as Reserve).rows) owners.set(rowKey(table, id), accountId)
  }
  for (const [table, parent, field] of HANGS_FROM) {
    for (const row of await db.table<Row & Record<string, unknown>, string>(table).toArray()) {
      const owner = owners.get(rowKey(parent, row[field] as string))
      if (owner !== undefined && !owners.has(rowKey(table, row.id))) owners.set(rowKey(table, row.id), owner)
    }
  }
  return owners
}

export async function offerFor(source: GymDb, accountId: string, isOwner = false): Promise<Offer> {
  return source.transaction('r', [...synced(source), source.meta], async () => {
    const taken = await takenRows(source)
    const count = async (table: SyncedTable) =>
      ((await source.table(table).toCollection().primaryKeys()) as string[]).filter(id => !taken.has(rowKey(table, id))).length
    const loose = async <T extends { id: string }>(table: 'dietDays' | 'dietNotes') =>
      ((await source.table(table).toArray()) as T[]).filter(row => !taken.has(rowKey(table, row.id)))
    const diet = dietWritten(await loose<DietDay>('dietDays'), await loose<DietNote>('dietNotes'))
    const marks = await count('foodMarks')
    const runs = await count('runs')
    const profile = await count('injuries') + await count('bodyWeights') + await count('bodyweightExercises')
    // lab reports only go to the owner account
    const labs = isOwner ? await count('labReports') : 0
    const free: Counts = {
      routines: await count('routines'), sessions: await count('sessions'), sets: await count('setLogs'),
      ...(diet > 0 && { diet: true as const }), ...(marks > 0 && { marks }), ...(runs > 0 && { runs }), ...(profile > 0 && { profile }), ...(labs > 0 && { labs }),
    }
    return {
      reserved: (await source.meta.get(reserveKey(accountId))) !== undefined,
      free: free.routines + free.sessions + free.sets + diet + marks + runs + profile + labs > 0 ? free : null,
    }
  })
}

/**
 * Step 1. The reserve only grows: it keeps everything it already had (with the current dates), adds what hangs from
 * that and, with `own+free`, what nobody took. Returns the previous one. Lab reports only go into the owner account's:
 * for any other account they are not taken, copied or deleted from the source.
 */
export async function reserve(source: GymDb, accountId: string, what: 'own' | 'own+free', isOwner = false): Promise<Reserve | undefined> {
  return source.transaction('rw', [...synced(source), source.meta], async () => {
    // inside here: the session may have been opened while being asked
    if (await findOpenSession(source)) throw new OpenSessionError()
    const previous = await readReserve(source, accountId)
    const rows: Reserve['rows'] = [...(previous?.rows ?? [])]
    for (const table of SYNCED_TABLES) {
      const own = rows.flatMap((row, i) => (row[0] === table ? [i] : []))
      const found = await source.table<Row, string>(table).bulkGet(own.map(i => rows[i][1]))
      // one that is gone keeps its place and its date: it can come back on restoring a backup
      own.forEach((i, n) => {
        const now = found[n]
        if (now) rows[i] = [table, now.id, now.updatedAt]
      })
    }
    const taken = await takenRows(source)
    const listed = new Set(rows.map(([table, id]) => rowKey(table, id)))
    for (const table of SYNCED_TABLES) {
      if (table === 'labReports' && !isOwner) continue
      for (const row of await source.table<Row, string>(table).toArray()) {
        const key = rowKey(table, row.id)
        const owner = taken.get(key)
        const joins = owner === accountId || (owner === undefined && what === 'own+free')
        if (joins && !listed.has(key)) rows.push([table, row.id, row.updatedAt])
      }
    }
    if (rows.length > 0 && JSON.stringify(rows) !== JSON.stringify(previous?.rows)) {
      // `nextStamp` never repeats, not even in the same millisecond or after deleting a reserve
      const next: Reserve = { at: await nextStamp(source), rows }
      await source.meta.put({ key: reserveKey(accountId), value: JSON.stringify(next) })
    }
    return previous
  })
}

/** The reserved rows that exist in the source today. */
async function reservedRows(source: GymDb, reserved: Reserve): Promise<Rows> {
  const entries = []
  for (const table of SYNCED_TABLES) {
    const ids = reserved.rows.filter(([t]) => t === table).map(([, id]) => id)
    const found = await source.table<Row, string>(table).bulkGet(ids)
    entries.push([table, found.filter(row => row !== undefined)] as const)
  }
  return Object.fromEntries(entries) as Rows
}

/** Writes and records the rows that beat what is in the destination; on a tie the destination's stays. */
async function merge(target: GymDb, table: SyncedTable, rows: Row[]): Promise<void> {
  const store = target.table<Row, string>(table)
  const local = await store.bulkGet(rows.map(r => r.id))
  const notes = new Map((await readNotes(target, [table])).map(note => [note.id, note]))
  const wins = rows.filter((row, i) => {
    const note = notes.get(row.id)
    const kept = local[i]?.updatedAt ?? (note?.op === 'delete' ? note.updatedAt : undefined)
    return kept === undefined || Date.parse(row.updatedAt) > Date.parse(kept)
  })
  await store.bulkPut(wins)
  await trackPut(target, table, wins)
}

/** Step 2. All in a single destination transaction: either it all stays or nothing does. */
export async function copyInto(source: GymDb, target: GymDb, accountId: string): Promise<void> {
  // the source is read first: inside the destination transaction you cannot wait on another database
  const read = await source.transaction('r', [...synced(source), source.meta], async () => {
    const reserved = await readReserve(source, accountId)
    return reserved && { at: reserved.at, rows: await reservedRows(source, reserved) }
  })
  if (!read) return
  const { at, rows } = read
  const backup = backupOf(rows as unknown as Pick<BackupV1, SyncedTable>) // in the database `Row`s are the whole rows
  // with the table empty, restoring the copy would delete whatever lab reports there are at that moment
  if (backup.labReports?.length === 0) delete backup.labReports
  const snapshot = { id: `traspaso:${at}`, createdAt: backup.exportedAt, json: JSON.stringify(backup) }
  const from: From = { name: source.name, at }
  const newest = SYNCED_TABLES.flatMap(t => rows[t]).reduce((max, r) => Math.max(max, Date.parse(r.updatedAt)), 0)

  await target.transaction('rw', [...synced(target), target.outbox, target.meta, target.snapshots], async () => {
    if (!(await target.snapshots.get(snapshot.id))) await target.snapshots.add(snapshot)
    for (const table of SYNCED_TABLES) await merge(target, table, rows[table])
    await sawStamp(target, new Date(newest).toISOString())
    await settleConflicts(target)
    await target.meta.put({ key: TRANSFER_FROM, value: JSON.stringify(from) })
  })
}

/** If step 2 failed: the reserve goes back to what it was (it never releases what may have reached the account). */
export async function restoreReserve(source: GymDb, accountId: string, previous: Reserve | undefined): Promise<void> {
  if (previous) await source.meta.put({ key: reserveKey(accountId), value: JSON.stringify(previous) })
  else await source.meta.delete(reserveKey(accountId))
}

/** Deletes the reserved rows that did not change, and the reserve. With `onlyAt`, only if the reserve is that one. */
async function clearReserved(source: GymDb, accountId: string, onlyAt?: string): Promise<void> {
  await source.transaction('rw', [...synced(source), source.outbox, source.meta, source.snapshots], async () => {
    const reserved = await readReserve(source, accountId)
    if (!reserved || (onlyAt !== undefined && reserved.at !== onlyAt)) return
    const stamps = new Map(reserved.rows.map(([table, id, updatedAt]) => [rowKey(table, id), updatedAt]))
    const rows = await reservedRows(source, reserved)
    for (const table of SYNCED_TABLES) {
      const gone = rows[table].filter(r => r.updatedAt === stamps.get(rowKey(table, r.id))).map(r => r.id)
      const store = source.table<Row, string>(table)
      // normally the whole table goes: clearing it in one go is much faster than row by row with indexes
      if (gone.length === (await store.count())) await store.clear()
      else await store.bulkDelete(gone)
      await source.outbox.bulkDelete(gone.map(id => rowKey(table, id)))
      // in a copy of the source they would remain where deleting the lab report no longer reaches
      if (table === 'labReports') await forgetLabReports(source, new Set(gone))
    }
    await source.meta.delete(reserveKey(accountId))
  })
}

/**
 * Step 4, on activating the account and on startup on its database: if the source was left unemptied, it is emptied. If
 * the reserve changed after the copy it has rows that did not arrive, so it is left alone: they are copied on
 * signing in again.
 */
export async function finishTransfer(db: GymDb, accountId: string, openDb: (name: string) => GymDb): Promise<void> {
  const stored = await db.meta.get(TRANSFER_FROM)
  if (!stored) return
  const { name, at } = JSON.parse(stored.value) as From
  const source = openDb(name)
  try {
    await clearReserved(source, accountId, at)
  } finally {
    source.close()
  }
  await db.meta.delete(TRANSFER_FROM)
}
