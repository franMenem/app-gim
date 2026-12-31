import { db as appDb, findOpenSession, type GymDb } from './db'
import { readNotes } from './sync/outbox'
import { createMetaRepo } from './dexie/meta'
import type { BackupV1 } from '../domain/backup'
import { dietWritten } from '../domain/food/diet'
import { forgetLabReports, LAB_DRAFT_KEY } from './labs/local'
import { isKeptMetaKey, nextStamp, sawStamp, SYNCED_TABLES, trackDelete, trackPut, type SyncedTable } from './sync/track'

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** The backup file format, with whatever rows are passed to it. */
export function backupOf(tables: Pick<BackupV1, SyncedTable>): BackupV1 {
  return { app: 'app-gimnasio', version: 1, exportedAt: new Date().toISOString(), ...tables }
}

/** Reads all the app's tables in a single read transaction (a consistent snapshot). */
export async function exportBackup(db: GymDb = appDb): Promise<BackupV1> {
  return db.transaction('r', SYNCED_TABLES.map(t => db.table(t)), async () => backupOf({
    routines: await db.routines.toArray(),
    routineDays: await db.routineDays.toArray(),
    routineItems: await db.routineItems.toArray(),
    sessions: await db.sessions.toArray(),
    setLogs: await db.setLogs.toArray(),
    exerciseMaxes: await db.exerciseMaxes.toArray(),
    reminders: await db.reminders.toArray(),
    reminderLogs: await db.reminderLogs.toArray(),
    foodEntries: await db.foodEntries.toArray(),
    customFoods: await db.customFoods.toArray(),
    calorieGoals: await db.calorieGoals.toArray(),
    exerciseAliases: await db.exerciseAliases.toArray(),
    reminderPlans: await db.reminderPlans.toArray(),
    stockEvents: await db.stockEvents.toArray(),
    waterLogs: await db.waterLogs.toArray(),
    waterGoals: await db.waterGoals.toArray(),
    dietDays: await db.dietDays.toArray(),
    dietNotes: await db.dietNotes.toArray(),
    foodMarks: await db.foodMarks.toArray(),
    runs: await db.runs.toArray(),
    injuries: await db.injuries.toArray(),
    bodyWeights: await db.bodyWeights.toArray(),
    bodyweightExercises: await db.bodyweightExercises.toArray(),
    labReports: await db.labReports.toArray(),
  }))
}

/** You cannot restore with a session in progress: it would be lost. */
export class OpenSessionError extends Error {
  constructor() {
    super('Hay una sesión abierta')
    this.name = 'OpenSessionError'
  }
}

/**
 * What has to be reported about a restore: whether it discarded an unfinished lab report draft and how many lab
 * reports it skipped.
 */
export type RestoreResult = { draftDiscarded: boolean; labsSkipped: number }

/**
 * Replaces all data (and `meta`, except the account keys and those of a half-done transfer) with the backup's,
 * in a single transaction: if something fails, nothing is left half done. The safety copies are not emptied. After
 * importing, the last backup becomes the moment of the import. Expects a backup already validated with
 * `validateBackup`.
 *
 * A table the backup does not bring (it is from before the table existed) is not touched: neither its rows nor its
 * notes.
 *
 * With an account, restoring counts as a new change: what comes in carries a new date and what disappears
 * is recorded as deleted, so it reaches the other devices.
 *
 * Without an account only this device changes: each row keeps the file's date and nothing is recorded as deleted. On
 * signing in it is merged with the account's (newest wins and what is missing comes back): an old backup never
 * overwrites or deletes.
 *
 * Only the owner account stores lab reports: without `isOwner` those in the file are skipped and the ones here stay.
 * Restoring always discards the unfinished lab report draft.
 */
export async function importBackup(b: BackupV1, db: GymDb = appDb, { isOwner = false } = {}): Promise<RestoreResult> {
  return db.transaction('rw', db.tables, async () => {
    // checked in here: sync may have brought one while it was being confirmed
    if (await findOpenSession(db)) throw new OpenSessionError()
    const connected = (await db.meta.get('cloudConnectedAt')) !== undefined
    const metaKeys = (await db.meta.toCollection().primaryKeys()) as string[]
    const draftDiscarded = metaKeys.includes(LAB_DRAFT_KEY)
    const labsSkipped = isOwner ? 0 : (b.labReports?.length ?? 0)
    await db.meta.bulkDelete(metaKeys.filter(key => !isKeptMetaKey(key)))
    // the file's dates are also seen dates: later changes have to stay above them
    const brought = SYNCED_TABLES.filter(table => b[table] !== undefined && (isOwner || table !== 'labReports'))
    for (const table of brought) for (const row of b[table]!) await sawStamp(db, row.updatedAt)
    const stamp = connected ? await nextStamp(db) : undefined
    const restored = new Set<string>()
    for (const table of brought) {
      const store = db.table<{ id: string; updatedAt: string }, string>(table)
      const found: Array<{ id: string; updatedAt: string }> = b[table]!
      const rows = stamp === undefined ? found : found.map(row => ({ ...row, updatedAt: stamp }))
      const kept = new Set(rows.map(row => row.id))
      const gone = (await store.toCollection().primaryKeys()).filter(id => !kept.has(id))
      await store.clear()
      await store.bulkAdd(rows)
      if (stamp !== undefined) await trackDelete(db, table, gone.map(id => ({ id, updatedAt: stamp })))
      await trackPut(db, table, rows)
      if (table === 'labReports') await forgetLabReports(db, new Set(gone))
      for (const id of kept) restored.add(`${table}:${id}`)
    }
    // without an account, what was recorded about a row that no longer exists would travel as a deletion: it is
    // discarded
    if (!connected) {
      const gone = (await readNotes(db, brought)).filter(o => !restored.has(o.key)).map(o => o.key)
      await db.outbox.bulkDelete(gone)
    }
    await db.meta.put({ key: 'lastBackupAt', value: new Date().toISOString() })
    return { draftDiscarded, labsSkipped }
  })
}

export async function markBackupDone(now: Date, db: GymDb = appDb): Promise<void> {
  await createMetaRepo(db).set('lastBackupAt', now.toISOString())
}

/**
 * A reminder is due if 7 days passed since the last backup (or there never was one) and since then there were
 * finished sessions, food logged (with or without quantity), water logged, runs or changes in injuries, bodyweight or
 * lab reports. With an account and synced in the last week, the data is already safe and there is no reminder.
 */
export async function backupReminderDue(now: Date, db: GymDb = appDb): Promise<boolean> {
  const meta = createMetaRepo(db)
  const lastSyncAt = await meta.get('lastSyncAt')
  if ((await meta.get('cloudConnectedAt')) !== undefined && lastSyncAt !== undefined && now.getTime() - Date.parse(lastSyncAt) < WEEK_MS) return false
  const lastBackupAt = await meta.get('lastBackupAt')
  const last = lastBackupAt === undefined ? undefined : new Date(lastBackupAt)
  if (last !== undefined && now.getTime() - last.getTime() < WEEK_MS) return false
  // finished sessions without any set do not count: there is nothing to back up
  const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
  const finished = await db.sessions.where('finishedAt').aboveOrEqual('').toArray()
  if (finished.some(s => withSets.has(s.id) && (last === undefined || new Date(s.finishedAt!) > last))) return true
  // by when it was logged, not by the day: you can log on earlier days
  if ((await db.runs.filter(r => last === undefined || new Date(r.createdAt) > last).limit(1).count()) > 0) return true
  if ((await db.foodEntries.filter(e => last === undefined || new Date(e.createdAt) > last).limit(1).count()) > 0) return true
  if ((await db.foodMarks.filter(m => last === undefined || new Date(m.createdAt) > last).limit(1).count()) > 0) return true
  if ((await db.waterLogs.filter(l => last === undefined || new Date(l.createdAt) > last).limit(1).count()) > 0) return true
  const changed = (row: { updatedAt: string }) => last === undefined || new Date(row.updatedAt) > last
  if ((await db.labReports.filter(changed).limit(1).count()) > 0) return true
  return (await db.injuries.filter(changed).limit(1).count()) > 0 || (await db.bodyWeights.filter(changed).limit(1).count()) > 0
}

export type DataCounts = { routines: number; sessions: number; sets: number; entries: number; /** Reminders and doses. */ reminders: number; /** Glasses, bottles, goals and sizes. */ water: number; injuries: number; weights: number; /** Diet, guidelines and entries without a quantity; absent if there are none. */ diet?: number; /** Absent if there are none. */ runs?: number; /** Lab reports; absent if there are none. */ labs?: number }

/** How much is on the phone today (what a restore would replace). */
export async function countData(db: GymDb = appDb): Promise<DataCounts> {
  return db.transaction('r', [db.routines, db.sessions, db.setLogs, db.foodEntries, db.reminders, db.reminderLogs, db.waterLogs, db.waterGoals, db.dietDays, db.dietNotes, db.foodMarks, db.runs, db.injuries, db.bodyWeights, db.labReports], async () => {
    const diet = dietWritten(await db.dietDays.toArray(), await db.dietNotes.toArray()) + (await db.foodMarks.count())
    const runs = await db.runs.count()
    const labs = await db.labReports.count()
    return {
      routines: await db.routines.count(),
      sessions: await db.sessions.count(),
      sets: await db.setLogs.count(),
      entries: await db.foodEntries.count(),
      reminders: (await db.reminders.count()) + (await db.reminderLogs.count()),
      water: (await db.waterLogs.count()) + (await db.waterGoals.count()),
      injuries: await db.injuries.count(),
      weights: await db.bodyWeights.count(),
      ...(diet > 0 && { diet }),
      ...(runs > 0 && { runs }),
      ...(labs > 0 && { labs }),
    }
  })
}
