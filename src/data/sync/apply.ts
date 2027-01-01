/** Applies to the local database what the server sent and sorts out conflicts between devices. */
import { findOpenSession, type GymDb } from '../db'
import { readRoutineWeek } from '../dexie/week'
import { forgetRemoteLabDeletes } from '../labs/local'
import type { Routine, RoutineDay, RoutineItem, Session, SetLog } from '../../domain/types'
import { readNote } from './outbox'
import type { Change, Row } from './protocol'
import { CURSOR_KEY, sawStamp, SERVER_KEY, SYNCED_TABLES, trackPut, type SyncedTable } from './track'

/** A record that traveled in this run. */
export type Flight = {
  /** The `token` it went out with: if it changed, there was an edit during the send. */
  token: string
  /** The response to that send (or a later one) brought this row: that is what was left on the server. */
  seen?: boolean
  rejected?: string
}
export type Sent = Map<string, Flight> // by `${table}:${id}`

export type ApplyOptions = {
  sent?: Sent
  /** If on applying this is no longer the connection (disconnected midway), nothing is touched. */
  connectedAt?: string
  /** That of the server that responded; saved along with the cursor. */
  serverId?: string
}

type Known = Change & { table: SyncedTable }

/**
 * The routine rows that this batch deleted from here, as they were and with `updatedAt` = the deletion date: in case
 * any is still in use.
 */
type Removed = { routines: Map<string, Routine>; routineDays: Map<string, RoutineDay>; routineItems: Map<string, RoutineItem> }

const isRoutineTable = (table: SyncedTable): table is keyof Removed =>
  table === 'routines' || table === 'routineDays' || table === 'routineItems'

export const changeId = (change: Change): string => (change.op === 'put' ? change.row.id : change.id)
export const changeKey = (change: Change): string => `${change.table}:${changeId(change)}`
const changeStamp = (change: Change): string => (change.op === 'put' ? change.row.updatedAt : change.updatedAt)

const time = (stamp: string | undefined): number => (stamp === undefined ? 0 : Date.parse(stamp) || 0)
/** Newest first by `field`; on a tie, the greater `id`. */
const newestFirst = <T extends { id: string }>(field: (row: T) => string | undefined) => (a: T, b: T) =>
  time(field(b)) - time(field(a)) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

/**
 * All in a single transaction, along with the cursor: either it is applied whole or nothing remains and it is
 * requested again. What is applied is not recorded; conflict fixes are.
 */
export async function applyRemote(db: GymDb, changes: Change[], cursor: number, options: ApplyOptions = {}): Promise<void> {
  const sent: Sent = options.sent ?? new Map()
  const tables = [...SYNCED_TABLES.map(t => db.table(t)), db.outbox, db.meta, db.snapshots]
  await db.transaction('rw', tables, async () => {
    if (options.connectedAt !== undefined && (await db.meta.get('cloudConnectedAt'))?.value !== options.connectedAt) return

    const openBefore = await openSessionIds(db)
    const known = changes.filter((c): c is Known => (SYNCED_TABLES as readonly string[]).includes(c.table))
    const deletedSessions = new Map<string, Session>()
    const removed: Removed = { routines: new Map(), routineDays: new Map(), routineItems: new Map() }

    let newest = ''
    for (const change of known) if (time(changeStamp(change)) > time(newest)) newest = changeStamp(change)
    if (newest !== '') await sawStamp(db, newest)

    for (const change of known) {
      const key = changeKey(change)
      const annotation = await readNote(db, key)
      if (annotation) {
        const flight = sent.get(key)
        // if it already traveled and the server answered after receiving it, there is nothing local left to defend
        const answered = flight !== undefined && flight.token === annotation.token && flight.seen === true && flight.rejected === undefined
        // with the same date, one's own creation beats someone else's deletion (as on the server)
        const ahead = time(annotation.updatedAt) - time(changeStamp(change))
        if (!answered && (ahead > 0 || (ahead === 0 && annotation.op === 'put' && change.op === 'delete'))) continue
        await db.outbox.delete(key)
      }
      const table = db.table<Row, string>(change.table)
      if (change.table === 'sessions') {
        if (change.op === 'delete') {
          const local = await db.sessions.get(change.id)
          if (local) deletedSessions.set(change.id, { ...local, updatedAt: change.updatedAt })
        } else deletedSessions.delete(change.row.id)
      } else if (isRoutineTable(change.table) && change.op === 'delete') {
        const local = await table.get(change.id)
        if (local) (removed[change.table] as Map<string, Row>).set(change.id, { ...local, updatedAt: change.updatedAt })
      }
      if (change.op === 'put') await table.put(change.row)
      else await table.delete(change.id)
    }

    await forgetRemoteLabDeletes(db, known)

    // what traveled and did not change meanwhile stops being pending; what was rejected is set aside
    for (const [key, flight] of sent) {
      const annotation = await readNote(db, key)
      if (annotation?.token !== flight.token) continue
      if (flight.rejected === undefined) await db.outbox.delete(key)
      else await db.outbox.put({ ...annotation, blocked: flight.rejected })
    }

    await reviveSessionsWithSets(db, deletedSessions)
    await keepOneOpenSession(db)
    await keepRoutinesInUse(db, removed)
    await keepOneActiveRoutine(db) // at the end: a just-recovered routine may come in active

    if ((await openSessionIds(db)) !== openBefore) await db.meta.bulkDelete(['restEndAt', 'restFor'])
    await db.meta.put({ key: CURSOR_KEY, value: String(cursor) })
    if (options.serverId !== undefined) await db.meta.put({ key: SERVER_KEY, value: options.serverId })
  })
}

/**
 * A single open session and a single active routine, also after a transfer between databases. Runs inside a
 * transaction with `routines`, `routineDays`, `routineItems`, `sessions`, `setLogs`, `outbox` and `meta`.
 */
export async function settleConflicts(db: GymDb): Promise<void> {
  await keepOneOpenSession(db)
  await keepOneActiveRoutine(db)
}

async function openSessionIds(db: GymDb): Promise<string> {
  return (await db.sessions.filter(s => !s.finishedAt).primaryKeys()).sort().join()
}

/** A session that arrived deleted but with sets here comes back: there are never sets left without a session. */
async function reviveSessionsWithSets(db: GymDb, deleted: Map<string, Session>): Promise<void> {
  for (const session of deleted.values()) {
    if ((await db.setLogs.where('sessionId').equals(session.id).count()) === 0) continue
    await restore(db, 'sessions', [session])
  }
}

/**
 * A routine deletion does not leave it half done nor take it away from a session in progress:
 * - if the routine is still here (it had a change newer than the deletion, one's own or someone else's) and the batch
 *   deleted days from it, those days and their exercises stay;
 * - the open session's routine stays whole, even if it arrived deleted. What stays is recorded with a date just
 *   after its deletion, so it reappears on the others. Days are only deleted along with their routine; of the
 *   exercises, those deleted in the same operation (same date) come back: one that had been deleted on its own
 *   earlier stays deleted.
 */
async function keepRoutinesInUse(db: GymDb, removed: Removed): Promise<void> {
  const inUse = new Set<string>()
  const days = [...removed.routineDays.values()]
  for (const day of days) if (await db.routines.get(day.routineId)) inUse.add(day.routineId)
  const open = await findOpenSession(db)
  if (open && (removed.routines.has(open.routineId) || days.some(d => d.routineId === open.routineId))) inUse.add(open.routineId)

  for (const routineId of inUse) {
    const routine = removed.routines.get(routineId)
    if (routine) await restore(db, 'routines', [routine])
    if (!(await db.routines.get(routineId))) continue
    await restore(db, 'routineDays', days.filter(d => d.routineId === routineId))
    const dayIds = new Set((await db.routineDays.where('routineId').equals(routineId).primaryKeys()) as string[])
    // deleting a routine (or restoring) deletes everything with the same date
    const together = new Set([...(routine ? [routine] : []), ...days.filter(d => d.routineId === routineId)].map(r => r.updatedAt))
    await restore(db, 'routineItems', [...removed.routineItems.values()].filter(i => dayIds.has(i.dayId) && together.has(i.updatedAt)))
  }
}

/*
 * Everything that follows are automatic fixes: their date is just after that of the row (or the deletion) they
 * correct, so any real change made on another device (and not yet uploaded) beats them.
 */

/** Each row's `updatedAt` is the date of the deletion being undone. */
async function restore(db: GymDb, table: SyncedTable, rows: Row[]): Promise<void> {
  for (const row of rows) await fix(db, table, row, {})
}

async function fix<T extends Row>(db: GymDb, table: SyncedTable, row: T, changes: Partial<T>): Promise<void> {
  const fixed = { ...row, ...changes, updatedAt: new Date(time(row.updatedAt) + 1).toISOString() }
  await db.table<T, string>(table).put(fixed)
  await sawStamp(db, fixed.updatedAt)
  await trackPut(db, table, [fixed])
}

/**
 * The last one activated stays active. `activatedAt` is not touched: from it come this order and, with no week
 * chosen, the week that is proposed.
 */
async function keepOneActiveRoutine(db: GymDb): Promise<void> {
  const routines = (await db.routines.toArray()).sort(newestFirst<Routine>(r => r.activatedAt))
  if (routines.length === 0) return
  const [, ...extra] = routines.filter(r => r.isActive)
  for (const routine of extra) await fix(db, 'routines', routine, { isActive: false })
  if (!routines.some(r => r.isActive)) await fix(db, 'routines', routines[0], { isActive: true })
}

/**
 * The session started latest stays open; the others finish with the time of their last set and with the week of their
 * routine that is being shown.
 */
async function keepOneOpenSession(db: GymDb): Promise<void> {
  const open = await db.sessions.filter(s => !s.finishedAt).toArray()
  const [, ...older] = open.sort(newestFirst<Session>(s => s.startedAt))
  // before closing any: the proposed week depends on whether there were already sessions done
  const weeks = new Map<string, number | undefined>()
  for (const { routineId } of older) weeks.set(routineId, (await readRoutineWeek(db, routineId))?.week)
  for (const session of older) {
    const logs: SetLog[] = await db.setLogs.where('sessionId').equals(session.id).toArray()
    const last = logs.reduce<string | undefined>((max, l) => (max === undefined || time(l.doneAt) > time(max) ? l.doneAt : max), undefined)
    const week = weeks.get(session.routineId)
    await fix(db, 'sessions', session, { finishedAt: last ?? session.startedAt, ...(week !== undefined ? { week } : {}) })
  }
}
