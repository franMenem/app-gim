import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { db, GymDb } from './db'
import { createRepos } from './createRepos'
import { sampleDraft } from './testFixtures'
import { validateBackup, type BackupV1, validateBackupText } from '../domain/backup'
import mainBackup from '../domain/fixtures/main-backup.json'
import { CURSOR_KEY, SERVER_KEY, SYNCED_TABLES } from './sync/track'
import { exerciseKey } from '../domain/text'
import { backupReminderDue, countData, exportBackup, importBackup, markBackupDone, OpenSessionError } from './backupService'

const { routines, sessions, maxes, meta, reminders, food } = createRepos()
const DAY = 24 * 60 * 60 * 1000
const at = (iso: string) => new Date(iso)

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => vi.useRealTimers())

function freezeAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

/** Routine with two sessions (one finished with changes and one open) and sets of all types. */
async function seed() {
  freezeAt('2026-10-20T10:00:00.000Z')
  const routine = await routines.importDraft(sampleDraft(), 'Rutina 5 días', 6)
  const tree = (await routines.getTree(routine.id))!
  const [squat, jump] = tree.days[0].items
  const s1 = await sessions.start(routine.id, tree.days[0].id)
  await sessions.setOverrides(s1.id, { swaps: { [squat.id]: 'Front Squat' }, joins: [[jump.id, tree.days[0].items[2].id]] })
  await sessions.logSet({ sessionId: s1.id, itemId: squat.id, exerciseName: 'Front Squat', setNumber: 1, weightKg: 72.5, reps: 5, doneAt: '2026-10-20T10:05:00.000Z' })
  await sessions.logSet({ sessionId: s1.id, itemId: jump.id, exerciseName: 'Box Jump', setNumber: 1, reps: 3, doneAt: '2026-10-20T10:08:00.000Z' })
  freezeAt('2026-10-20T11:00:00.000Z')
  await sessions.finish(s1.id, { heelPain: 3, kneePain: 1, notes: 'Bien' })
  freezeAt('2026-10-22T10:00:00.000Z')
  const s2 = await sessions.start(routine.id, tree.days[1].id)
  await sessions.logSet({ sessionId: s2.id, exerciseName: 'Plancha', setNumber: 1, durationSeconds: 30, doneAt: '2026-10-22T10:05:00.000Z' })
  return { routine, tree, s1, s2 }
}

/** You cannot restore with an open session: the tests that import finish it first. */
async function finishOpen() {
  const open = await sessions.getOpen()
  if (open) await sessions.finish(open.id, {})
}

const withoutDate = ({ exportedAt: _ignored, ...rest }: BackupV1) => rest

/** Restoring is a new change: the rows come back identical except `updatedAt`, and in any order. */
const withoutStamps = (backup: BackupV1) => {
  const clean = (rows: Array<{ id: string; updatedAt: string }>) =>
    rows.map(({ updatedAt: _ignored, ...row }) => row).sort((a, b) => a.id.localeCompare(b.id))
  return {
    routines: clean(backup.routines), routineDays: clean(backup.routineDays), routineItems: clean(backup.routineItems),
    sessions: clean(backup.sessions), setLogs: clean(backup.setLogs), exerciseMaxes: clean(backup.exerciseMaxes ?? []),
    reminders: clean(backup.reminders ?? []), reminderLogs: clean(backup.reminderLogs ?? []),
    foodEntries: clean(backup.foodEntries ?? []), customFoods: clean(backup.customFoods ?? []),
    calorieGoals: clean(backup.calorieGoals ?? []), exerciseAliases: clean(backup.exerciseAliases ?? []),
    waterLogs: clean(backup.waterLogs ?? []), waterGoals: clean(backup.waterGoals ?? []), runs: clean(backup.runs ?? []), labReports: clean(backup.labReports ?? []),
  }
}

describe('exportBackup / importBackup', () => {
  test('exporting and importing returns the same data', async () => {
    await seed()
    freezeAt('2026-10-23T09:00:00.000Z')
    const exported = await exportBackup()
    expect(exported).toMatchObject({ app: 'app-gimnasio', version: 1, exportedAt: '2026-10-23T09:00:00.000Z' })
    expect(exported.routines).toHaveLength(1)
    expect(exported.routineDays).toHaveLength(2)
    expect(exported.routineItems).toHaveLength(5)
    expect(exported.sessions).toHaveLength(2)
    expect(exported.setLogs).toHaveLength(3)

    // goes through the real file: JSON and validation
    const validated = validateBackup(JSON.parse(JSON.stringify(exported)))
    if (!validated.ok) throw new Error(validated.message)
    expect(validated.counts).toEqual({ routines: 1, sessions: 2, sets: 3 })

    await db.delete()
    await db.open()
    await importBackup(validated.backup)

    const again = await exportBackup()
    expect(withoutStamps(again)).toEqual(withoutStamps(exported))
    expect(await routines.getActiveTree()).toBeDefined()
    expect((await sessions.getOpen())?.dayId).toBe(exported.routineDays.find(d => d.name === 'Martes')!.id)
  })

  test("the chosen week, the cutoff and each workout's week go and come back in the backup", async () => {
    const { routine, s1 } = await seed()
    await finishOpen()
    await routines.setWeek(routine.id, 3, '2026-10-21T00:00:00.000Z')
    const text = JSON.stringify(await exportBackup())
    await db.delete()
    await db.open()

    const result = validateBackupText(text)
    if (!result.ok) throw new Error(result.message)
    await importBackup(result.backup)
    expect(await db.routines.get(routine.id)).toMatchObject({ currentWeek: 3, weekCutAt: '2026-10-21T00:00:00.000Z' })
    expect((await db.sessions.get(s1.id))?.week).toBe(1)
  })

  test('importing replaces: what was there and is not in the backup disappears', async () => {
    const { routine } = await seed()
    const snapshot = await exportBackup()

    // after the backup another routine is added with a session, a set and a meta value
    const extra = await routines.importDraft(sampleDraft(), 'Rutina nueva')
    await sessions.finish((await sessions.getOpen())!.id, {})
    const extraTree = (await routines.getTree(extra.id))!
    const s3 = await sessions.start(extra.id, extraTree.days[0].id)
    await sessions.logSet({ sessionId: s3.id, exerciseName: 'Remo', setNumber: 1, reps: 10, doneAt: '2026-10-23T10:00:00.000Z' })
    await meta.set('restEndAt', '2026-10-23T10:03:00.000Z')

    await finishOpen()
    await importBackup(snapshot)

    expect((await routines.list()).map(r => r.id)).toEqual([routine.id])
    expect(await db.routineDays.count()).toBe(2)
    expect(await db.routineItems.count()).toBe(5)
    expect(await db.sessions.get(s3.id)).toBeUndefined()
    expect(await db.sessions.count()).toBe(2)
    expect(await db.setLogs.count()).toBe(3)
    expect(await meta.get('restEndAt')).toBeUndefined()
  })

  test('importing writes lastBackupAt with the time of the import', async () => {
    await seed()
    await finishOpen()
    const snapshot = await exportBackup()
    await meta.set('lastBackupAt', '2026-01-01T00:00:00.000Z')
    await meta.set('restEndAt', '2026-10-25T11:00:00.000Z')
    freezeAt('2026-10-25T12:00:00.000Z')

    await importBackup(snapshot)

    expect(await meta.get('lastBackupAt')).toBe('2026-10-25T12:00:00.000Z')
    expect(await meta.get('restEndAt')).toBeUndefined()
    expect((await db.meta.toCollection().primaryKeys()).sort()).toEqual(['lastBackupAt', 'lastStamp'])
  })

  test('if something fails in the middle of the import, the transaction leaves no half data', async () => {
    const { routine } = await seed()
    await finishOpen()
    await meta.set('lastBackupAt', '2026-10-21T00:00:00.000Z')
    const before = await exportBackup()

    // backup with a repeated set: it fails while loading the last tables, when everything was deleted and almost all
    // loaded
    const broken = structuredClone(before)
    broken.routines = [{ ...broken.routines[0], name: 'No debería quedar' }]
    broken.setLogs = [broken.setLogs[0], broken.setLogs[0]]

    await db.outbox.clear()

    await expect(importBackup(broken)).rejects.toThrow(/setLogs\.bulkAdd\(\).*ConstraintError/)

    expect(await db.outbox.count()).toBe(0)

    expect(withoutDate(await exportBackup())).toEqual(withoutDate(before))
    expect((await routines.getTree(routine.id))?.routine.name).toBe('Rutina 5 días')
    expect(await meta.get('lastBackupAt')).toBe('2026-10-21T00:00:00.000Z')
  })

  test('an invalid backup does not touch the current data', async () => {
    await seed()
    const before = await exportBackup()
    const broken = JSON.parse(JSON.stringify(before))
    delete broken.sessions[0].id

    const result = validateBackup(broken)
    expect(result.ok).toBe(false)
    if (result.ok) await importBackup(result.backup) // the screen flow does not get here

    expect(withoutDate(await exportBackup())).toEqual(withoutDate(before))
  })
})

describe('restore as a new change', () => {
  test('with an open session it imports nothing, even if it has just been opened', async () => {
    await seed()
    const snapshot = await exportBackup()
    snapshot.routines[0].name = 'No debería quedar'
    const before = await exportBackup()
    await db.outbox.clear()
    await expect(importBackup(snapshot)).rejects.toBeInstanceOf(OpenSessionError)
    expect(withoutDate(await exportBackup())).toEqual(withoutDate(before))
    expect(await db.outbox.count()).toBe(0)
  })

  test('connected: what disappears is recorded as deleted and what comes in as put, with a date later than everything', async () => {
    const { routine } = await seed()
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await finishOpen()
    const snapshot = await exportBackup()
    freezeAt('2026-10-23T10:00:00.000Z')
    const extra = await routines.importDraft(sampleDraft(), 'Rutina nueva')
    const before = (await db.meta.get('lastStamp'))!.value
    await db.outbox.clear()
    freezeAt('2026-10-01T00:00:00.000Z') // even if the clock runs behind

    await importBackup(snapshot)

    const outbox = await db.outbox.toArray()
    const byOp = (op: string) => outbox.filter(o => o.op === op)
    expect(byOp('put')).toHaveLength(1 + 2 + 5 + 2 + 3)
    expect(byOp('delete')).toHaveLength(1 + 2 + 5)
    expect(byOp('delete').map(o => o.id)).toContain(extra.id)
    expect(outbox.every(o => o.updatedAt > before)).toBe(true)
    expect((await db.routines.get(routine.id))!.updatedAt).toBe(outbox[0].updatedAt)
  })

  test("connected: the file's dates count as seen and the restore lands above them", async () => {
    await seed()
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await finishOpen()
    const snapshot = await exportBackup()
    snapshot.routines[0].updatedAt = '2030-01-01T00:00:00.000Z'
    await importBackup(snapshot)
    expect((await db.routines.get(snapshot.routines[0].id))!.updatedAt > '2030-01-01T00:00:00.000Z').toBe(true)
  })

  test('not connected: each row keeps its date and is recorded as put with it; nothing is recorded as deleted', async () => {
    const { routine } = await seed()
    await finishOpen()
    const snapshot = await exportBackup()
    freezeAt('2026-10-23T10:00:00.000Z')
    const extra = await routines.importDraft(sampleDraft(), 'Rutina nueva')
    const gone = (await db.setLogs.toCollection().first())!
    await sessions.removeSet(gone.id) // a deletion stays recorded for a row that the backup brings
    const seen = (await db.meta.get('lastStamp'))!.value
    // a pending deletion of a row that is not in the backup: it must not travel either
    await db.outbox.put({ key: 'sessions:ya-borrada', table: 'sessions', id: 'ya-borrada', op: 'delete', updatedAt: seen, queuedAt: seen, token: 't' })

    await importBackup(snapshot)

    const rows = SYNCED_TABLES.flatMap(table => snapshot[table]!.map(row => ({ table, row })))
    for (const { table, row } of rows) expect((await db.table(table).get(row.id)).updatedAt, table).toBe(row.updatedAt)
    const outbox = await db.outbox.toArray()
    expect(outbox.map(o => [o.key, o.op, o.updatedAt]).sort()).toEqual(rows.map(({ table, row }) => [`${table}:${row.id}`, 'put', row.updatedAt]).sort())
    expect(outbox.map(o => o.id)).not.toContain(extra.id)
    expect((await db.routines.get(routine.id))?.isActive).toBe(true)
    // what is written afterwards still stays above everything seen
    expect((await db.meta.get('lastStamp'))!.value >= seen).toBe(true)
  })

  test('does not empty what is pending or the copies, and keeps the cloud keys', async () => {
    await seed()
    await finishOpen()
    const snapshot = await exportBackup()
    await db.outbox.put({ key: 'sessions:ya-borrada', table: 'sessions', id: 'ya-borrada', op: 'delete', updatedAt: '2026-10-22T11:00:00.000Z', queuedAt: '2026-10-22T11:00:00.000Z', token: 't' })
    await db.snapshots.put({ id: 'antes-de-la-nube', createdAt: '2026-10-22T11:00:00.000Z', json: '{}' })
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await meta.set(CURSOR_KEY, '42')
    await meta.set(SERVER_KEY, 'servidor-1')
    await meta.set('lastSyncAt', '2026-10-22T12:00:00.000Z')
    await meta.set('syncProblem', 'offline')

    await importBackup(snapshot) // connected: what is pending for rows that no longer exist is still to be uploaded

    expect(await db.outbox.get('sessions:ya-borrada')).toBeDefined()
    expect(await db.snapshots.count()).toBe(1)
    expect(await meta.get('cloudConnectedAt')).toBe('2026-10-22T11:00:00.000Z')
    expect(await meta.get(CURSOR_KEY)).toBe('42')
    expect(await meta.get(SERVER_KEY)).toBe('servidor-1')
    expect(await meta.get('lastSyncAt')).toBe('2026-10-22T12:00:00.000Z')
    expect(await meta.get('syncProblem')).toBe('offline')
  })

  test('keeps the markers of a half-done transfer', async () => {
    await seed()
    await finishOpen()
    const snapshot = await exportBackup()
    await meta.set('transfer:ana', '{"at":"x","rows":[]}')
    await meta.set('transferFrom', '{"name":"app-gimnasio","at":"x"}')

    await importBackup(snapshot)

    expect(await meta.get('transfer:ana')).toBe('{"at":"x","rows":[]}')
    expect(await meta.get('transferFrom')).toBe('{"name":"app-gimnasio","at":"x"}')
  })

  test('the functions work on the database passed to them', async () => {
    await seed()
    const snapshot = await exportBackup()
    const other = new GymDb('otro-dispositivo')
    try {
      await importBackup(snapshot, other)
      expect(withoutStamps(await exportBackup(other))).toEqual(withoutStamps(snapshot))
      expect(await countData(other)).toEqual({ routines: 1, sessions: 2, sets: 3, entries: 0, reminders: 0, water: 0, injuries: 0, weights: 0 })
      await markBackupDone(at('2026-10-01T00:00:00.000Z'), other)
      expect(await backupReminderDue(at('2026-10-30T00:00:00.000Z'), other)).toBe(true)
      expect(await meta.get('lastBackupAt')).toBeUndefined()
    } finally {
      await other.delete()
    }
  })
})

describe('restoring a file from each era', () => {
  const FOOD = ['foodEntries', 'customFoods', 'calorieGoals'] as const
  const REMINDERS = ['reminders', 'reminderLogs', 'reminderPlans', 'stockEvents'] as const
  const WATER = ['waterLogs', 'waterGoals'] as const
  const DIET = ['dietDays', 'dietNotes', 'foodMarks'] as const
  const PROFILE = ['injuries', 'bodyWeights', 'bodyweightExercises'] as const
  const ADDED = ['exerciseMaxes', ...REMINDERS, ...FOOD, 'exerciseAliases', ...WATER, ...DIET, 'runs', ...PROFILE, 'labReports'] as const

  /** Something in each of the tables. */
  async function addOfEach(name: string) {
    await maxes.add({ exerciseName: name, weightKg: 61, source: 'manual' })
    const reminder = await reminders.create({ name, timeOfDay: '09:00', days: [1] })
    await reminders.markTaken(reminder.id, '2026-10-19')
    const written = { createdAt: '2026-10-19T12:00:00.000Z', updatedAt: '2026-10-19T12:00:00.000Z' }
    await db.reminderPlans.put({ id: reminder.id, ...written, mainSlot: '', mainTime: '09:00', moreTimes: [{ slot: 'b', time: '21:00' }] })
    await db.stockEvents.put({ id: `${reminder.id}:e1`, ...written, reminderId: reminder.id, kind: 'count', amount: 30, unit: 'g', day: '2026-10-19', happenedAt: written.createdAt })
    await food.addEntry({ foodId: 'arroz', name, grams: 100, kcalPer100: 130, measure: 'g', day: '2026-10-19', meal: 'lunch' })
    await food.saveCustomFood({ name, basis: 'hundred', kcal: 100, measure: 'g' })
    await food.setGoal('2026-10-19', name === 'Antes' ? 2000 : 2500)
    const at = '2026-10-19T12:00:00.000Z'
    await db.exerciseAliases.put({ id: exerciseKey(name), fromName: name, toName: `${name} nuevo`, renamedAt: at, createdAt: at, updatedAt: at })
    await db.waterLogs.add({ id: `agua-${name}`, day: '2026-10-19', ml: 250, createdAt: at, updatedAt: at })
    await db.waterGoals.put({ id: '2026-10-19', day: '2026-10-19', ml: name === 'Antes' ? 2000 : 2500, createdAt: at, updatedAt: at })
    await db.dietDays.put({ id: name, name, position: 0, weekdays: [], meals: {}, createdAt: at, updatedAt: at })
    await db.dietNotes.put({ id: 'pautas', text: name, createdAt: at, updatedAt: at })
    await db.foodMarks.put({ id: name, day: '2026-10-19', meal: 'lunch', name, itemId: 'x', createdAt: at, updatedAt: at })
    await db.runs.put({ id: name, day: '2026-10-19', name, distanceMeters: 1000, createdAt: at, updatedAt: at })
    await db.injuries.put({ id: exerciseKey(name), name, isActive: true, createdAt: at, updatedAt: at })
    await db.bodyWeights.put({ id: '2026-10-19', day: '2026-10-19', kg: name === 'Antes' ? 80 : 81, createdAt: at, updatedAt: at })
    await db.bodyweightExercises.put({ id: exerciseKey(name), exerciseName: name, createdAt: at, updatedAt: at })
    await db.labReports.put({ id: name, day: '2026-10-19', source: 'manual', results: [{ id: 'r', name, sample: 'sangre', valueText: '1' }], createdAt: at, updatedAt: at })
  }

  test.each([
    ['without 1RMs, reminders, food, previous names, water, diet, runs, profile or lab reports', [...ADDED]],
    ['without reminders, food, previous names, water, diet, runs or profile', [...REMINDERS, ...FOOD, 'exerciseAliases' as const, ...WATER, ...DIET, 'runs' as const, ...PROFILE, 'labReports' as const]],
    ['without food, previous names, water, diet, runs or profile', [...FOOD, 'exerciseAliases' as const, ...WATER, ...DIET, 'runs' as const, ...PROFILE, 'labReports' as const]],
    ['without previous names, water, diet, runs or profile', ['exerciseAliases' as const, ...WATER, ...DIET, 'runs' as const, ...PROFILE, 'labReports' as const]],
    ['without water, diet, runs or profile', [...WATER, ...DIET, 'runs' as const, ...PROFILE, 'labReports' as const]],
    ['without diet, runs or profile', [...DIET, 'runs' as const, ...PROFILE, 'labReports' as const]],
    ['without runs or profile', ['runs' as const, ...PROFILE, 'labReports' as const]],
    ['without profile', [...PROFILE, 'labReports' as const]],
    ['without lab reports', ['labReports' as const]],
    ['with everything', []],
  ])('%s: what it brings is replaced and what it does not bring stays the same', async (_, missing: Array<(typeof ADDED)[number]>) => {
    await seed()
    await finishOpen()
    await addOfEach('Antes')
    const file = JSON.parse(JSON.stringify(await exportBackup()))
    for (const table of missing) delete file[table]
    await routines.importDraft(sampleDraft(), 'Rutina nueva')
    await addOfEach('Después')
    const now = await exportBackup()
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await db.outbox.clear()

    const validated = validateBackup(file)
    if (!validated.ok) throw new Error(validated.message)
    await importBackup(validated.backup, db, { isOwner: true })

    const after = await exportBackup()
    // what was left did not change, not even in its date; what was restored does carry a new one
    for (const table of missing) expect(after[table], table).toEqual(now[table])
    const kept = Object.fromEntries(missing.map(table => [table, now[table]]))
    expect(withoutStamps(after)).toEqual(withoutStamps({ ...file, ...kept }))
    // and only what is in the tables the file brings travels
    const sent = new Set((await db.outbox.toArray()).map(o => o.table))
    expect([...sent].sort()).toEqual(SYNCED_TABLES.filter(table => !missing.some(m => m === table)).sort())
  })
})

describe('backup and 1RM', () => {
  const add = (weightKg: number) => maxes.add({ exerciseName: 'Back Squat', weightKg, source: 'manual' })
  const oldBackup = () => {
    const result = validateBackup(JSON.parse(JSON.stringify(mainBackup)))
    if (!result.ok) throw new Error(result.message)
    return result.backup
  }

  test('exporting includes the 1RMs and restoring brings them back, replacing the current ones', async () => {
    const saved = await add(61)
    const exported = await exportBackup()
    expect(exported.exerciseMaxes).toEqual([saved])
    const validated = validateBackup(JSON.parse(JSON.stringify(exported)))
    if (!validated.ok) throw new Error(validated.message)

    await add(90)
    await importBackup(validated.backup)

    expect(await maxes.list()).toEqual([saved])
    expect((await db.outbox.toArray()).map(o => o.key)).toEqual([`exerciseMaxes:${saved.id}`])
  })

  test('without 1RMs the backup carries the empty table, and restoring it deletes them', async () => {
    const empty = await exportBackup()
    expect(empty.exerciseMaxes).toEqual([])
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    const saved = await add(61)
    await importBackup(empty)
    expect(await maxes.list()).toEqual([])
    expect((await db.outbox.toArray()).map(o => [o.key, o.op])).toEqual([[`exerciseMaxes:${saved.id}`, 'delete']])
  })

  test.each([
    ['with an account', true],
    ['as a guest', false],
  ])('a backup older than 1RMs, %s, touches neither their rows nor their pending records', async (_name, connected) => {
    if (connected) await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await add(61)
    const gone = await add(64)
    await maxes.remove(gone.id) // a pending deletion remains
    const rows = await maxes.list()
    const notes = await db.outbox.toArray()

    await importBackup(oldBackup())

    expect(await maxes.list()).toEqual(rows)
    expect((await db.outbox.toArray()).filter(o => o.table === 'exerciseMaxes')).toEqual(notes)
    expect(await db.setLogs.count()).toBe(mainBackup.setLogs.length)
  })
})

const RICE = { foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' as const }
const eat = (day = '2026-12-28') => food.addEntry({ ...RICE, day, meal: 'lunch' })
const FOOD_TABLES = ['foodEntries', 'customFoods', 'calorieGoals'] as const

/** One row in each food table. */
async function seedFood() {
  const own = await food.saveCustomFood({ name: 'Barrita', basis: 'portion', kcal: 132, portionGrams: 30, measure: 'g' })
  const entry = await eat()
  await food.setGoal('2026-12-28', 2200)
  return { own, entry }
}
const foodRows = async () => Promise.all(FOOD_TABLES.map(t => db.table(t).toArray()))
const foodNotes = async () => (await db.outbox.toArray()).filter(o => (FOOD_TABLES as readonly string[]).includes(o.table))

describe('backup and food', () => {
  const oldBackup = () => {
    const result = validateBackup(JSON.parse(JSON.stringify(mainBackup)))
    if (!result.ok) throw new Error(result.message)
    return result.backup
  }

  test('exporting includes the food and restoring brings it back, replacing the current one', async () => {
    const { own, entry } = await seedFood()
    const exported = await exportBackup()
    expect(exported.foodEntries).toEqual([entry])
    expect(exported.customFoods).toEqual([own])
    expect(exported.calorieGoals).toMatchObject([{ id: '2026-12-28', kcal: 2200 }])
    const validated = validateBackup(JSON.parse(JSON.stringify(exported)))
    if (!validated.ok) throw new Error(validated.message)

    await eat('2026-12-27')
    await food.removeCustomFood(own.id)
    await food.setGoal('2026-12-28')
    await importBackup(validated.backup)

    expect(withoutStamps(await exportBackup())).toEqual(withoutStamps(exported))
    expect((await foodNotes()).map(o => [o.table, o.op]).sort()).toEqual(
      [['calorieGoals', 'put'], ['customFoods', 'put'], ['foodEntries', 'put']])
  })

  test('without food the backup carries the lists empty, and restoring it deletes it and syncs the deletion', async () => {
    const empty = await exportBackup()
    for (const table of FOOD_TABLES) expect(empty[table]).toEqual([])
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    const { own, entry } = await seedFood()

    await importBackup(empty)

    expect(await foodRows()).toEqual([[], [], []])
    expect((await foodNotes()).map(o => [o.key, o.op]).sort()).toEqual([
      ['calorieGoals:2026-12-28', 'delete'], [`customFoods:${own.id}`, 'delete'], [`foodEntries:${entry.id}`, 'delete'],
    ])
  })

  test.each([
    ['with an account', true],
    ['as a guest', false],
  ])('a backup without the keys, %s, touches neither the rows nor what is pending', async (_name, connected) => {
    if (connected) await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await seedFood()
    const gone = await eat()
    await food.removeEntry(gone.id) // a pending deletion remains
    const rows = await foodRows()
    const notes = await foodNotes()

    await importBackup(oldBackup())

    expect(await foodRows()).toEqual(rows)
    expect(await foodNotes()).toEqual(notes)
    expect(await db.setLogs.count()).toBe(mainBackup.setLogs.length)
  })

  test.each(FOOD_TABLES)('each table goes separately: without the key %s it stays as it is and the others are replaced', async missing => {
    const empty = await exportBackup()
    delete empty[missing]
    await seedFood()
    await importBackup(empty)
    for (const table of FOOD_TABLES) expect(await db.table(table).count(), table).toBe(table === missing ? 1 : 0)
  })
})

describe('backup reminder', () => {
  async function finishedSessionAt(finishedAtIso: string) {
    freezeAt(finishedAtIso)
    const routine = (await routines.getActiveTree())?.routine ?? (await routines.importDraft(sampleDraft(), 'R'))
    const tree = (await routines.getTree(routine.id))!
    const s = await sessions.start(routine.id, tree.days[0].id)
    await sessions.logSet({ sessionId: s.id, exerciseName: 'Back Squat', setNumber: 1, reps: 5, doneAt: finishedAtIso })
    await sessions.finish(s.id, {})
  }

  test('never done and with finished sessions → true', async () => {
    await finishedSessionAt('2026-10-20T11:00:00.000Z')
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(true)
  })

  test('never done and without sessions → false', async () => {
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(false)
  })

  test('never done and only an open session → false', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(false)
  })

  test('done 3 days ago → false, even with new sessions', async () => {
    await finishedSessionAt('2026-10-18T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 3 * DAY))
    await finishedSessionAt('2026-10-20T11:00:00.000Z')
    expect(await backupReminderDue(now)).toBe(false)
  })

  test('done 8 days ago with no new sessions → false', async () => {
    await finishedSessionAt('2026-10-10T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 8 * DAY))
    expect(await backupReminderDue(now)).toBe(false)
  })

  test('done 8 days ago and with a session finished afterwards → true', async () => {
    await finishedSessionAt('2026-10-10T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 8 * DAY))
    await finishedSessionAt('2026-10-19T11:00:00.000Z')
    expect(await backupReminderDue(now)).toBe(true)
  })

  test('the threshold is exactly 7 days', async () => {
    await finishedSessionAt('2026-10-10T11:00:00.000Z')
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 7 * DAY + 1000))
    await finishedSessionAt('2026-10-19T11:00:00.000Z')
    expect(await backupReminderDue(now)).toBe(false)
    expect(await backupReminderDue(new Date(now.getTime() + 1000))).toBe(true)
  })

  test('a finished session without any set does not count as a new session', async () => {
    const routine = await routines.importDraft(sampleDraft(), 'R')
    const s = await sessions.start(routine.id, (await routines.getTree(routine.id))!.days[0].id)
    await sessions.finish(s.id, {})
    expect(await backupReminderDue(new Date(Date.now() + DAY))).toBe(false)
  })

  test('never done and with food logged → true, even without sessions', async () => {
    await eat()
    expect(await backupReminderDue(new Date(Date.now() + DAY))).toBe(true)
  })

  test('food only: what was logged after the last backup counts, by the time it was logged', async () => {
    freezeAt('2026-10-10T11:00:00.000Z')
    await eat()
    const now = at('2026-10-21T12:00:00.000Z')
    await markBackupDone(new Date(now.getTime() - 8 * DAY))
    expect(await backupReminderDue(now)).toBe(false)
    freezeAt('2026-10-19T11:00:00.000Z')
    await eat('2026-10-01') // from a day before the backup, logged afterwards
    expect(await backupReminderDue(now)).toBe(true)
  })

  test('what was logged without a quantity is also data not backed up', async () => {
    await food.addNoted([{ day: '2026-12-28', meal: 'lunch', name: 'Fruta', itemId: 'x' }])
    expect(await backupReminderDue(new Date(Date.now() + DAY))).toBe(true)
    expect((await countData()).diet).toBe(1)
  })

  test('a diet without foods and empty guidelines do not count as data', async () => {
    const at = '2026-12-28T10:00:00.000Z'
    await db.dietDays.put({ id: 'd', name: 'Mi dieta', position: 0, weekdays: [], meals: {}, createdAt: at, updatedAt: at })
    await db.dietNotes.put({ id: 'pautas', text: ' ', createdAt: at, updatedAt: at })
    expect((await countData()).diet).toBeUndefined()
  })

  test('a custom food or a goal alone do not trigger it', async () => {
    await food.saveCustomFood({ name: 'Barrita', basis: 'hundred', kcal: 400, measure: 'g' })
    await food.setGoal('2026-12-28', 2200)
    expect(await backupReminderDue(new Date(Date.now() + DAY))).toBe(false)
  })

  test('markBackupDone saves lastBackupAt', async () => {
    await markBackupDone(at('2026-10-21T12:00:00.000Z'))
    expect(await meta.get('lastBackupAt')).toBe('2026-10-21T12:00:00.000Z')
  })
})

describe('reminders in the backup', () => {
  const DAY_OF = '2026-12-28'
  async function taken(name: string) {
    const reminder = await reminders.create({ name, timeOfDay: '09:00', days: [1] })
    await reminders.markTaken(reminder.id, DAY_OF)
    return reminder
  }
  const names = async () => (await db.reminders.toArray()).map(r => r.name).sort()
  const logNames = async () => (await db.reminderLogs.toArray()).map(l => l.name).sort()
  const connect = () => meta.set('cloudConnectedAt', '2026-12-01T00:00:00.000Z')
  /** Like one saved by a version from before reminders. */
  const old = ({ reminders: _r, reminderLogs: _l, ...rest }: BackupV1): BackupV1 => rest

  test('round trip: exporting includes them and restoring replaces them', async () => {
    await taken('Creatina')
    const file = JSON.parse(JSON.stringify(await exportBackup()))
    expect([file.version, file.reminders.length, file.reminderLogs.length]).toEqual([1, 1, 1])
    const validated = validateBackup(file)
    if (!validated.ok) throw new Error(validated.message)

    await db.delete()
    await db.open()
    await connect()
    await taken('Sobra')
    await db.outbox.clear()
    await importBackup(validated.backup)
    expect(await names()).toEqual(['Creatina'])
    expect(await logNames()).toEqual(['Creatina'])
    const ops = (await db.outbox.toArray()).map(o => [o.table, o.op]).sort()
    expect(ops).toEqual([['reminderLogs', 'delete'], ['reminderLogs', 'put'], ['reminders', 'delete'], ['reminders', 'put']])
  })

  test.each([true, false])('restoring an old one does not touch reminders, their taken log or their pending uploads (connected: %s)', async connected => {
    await routines.importDraft(sampleDraft(), 'Del archivo')
    const file = old(await exportBackup())
    if (connected) await connect()
    const reminder = await taken('Creatina')
    await reminders.remove((await taken('Borrado')).id)
    const rows = async () => [await db.reminders.toArray(), await db.reminderLogs.toArray()]
    const notes = () => db.outbox.where('key').startsWith('reminder').toArray()
    const [before, pending] = [await rows(), await notes()]
    expect(validateBackup(JSON.parse(JSON.stringify(file))).ok).toBe(true)

    await importBackup(file)
    expect(await rows()).toEqual(before)
    expect(await notes()).toEqual(pending)
    expect(await reminders.get(reminder.id)).toBeDefined()
    expect((await db.routines.toArray()).map(r => r.name)).toEqual(['Del archivo'])
  })

  test('with empty lists it does delete them', async () => {
    await taken('Creatina')
    await importBackup({ ...(await exportBackup()), reminders: [], reminderLogs: [] })
    expect([await names(), await logNames()]).toEqual([[], []])
  })
})

describe('water and the backup', () => {
  const stamp = '2026-10-20T12:00:00.000Z'
  const glass = () => db.waterLogs.add({ id: 'w1', day: '2026-10-20', ml: 250, createdAt: stamp, updatedAt: stamp })

  test('a glass after the last backup triggers the reminder, and it is counted', async () => {
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(false)
    await glass()
    expect(await backupReminderDue(at('2026-10-21T08:00:00.000Z'))).toBe(true)
    expect((await countData()).water).toBe(1)
    await markBackupDone(at('2026-10-21T08:00:00.000Z'))
    expect(await backupReminderDue(at('2026-10-30T08:00:00.000Z'))).toBe(false)
  })

  test('round trip: restoring brings it back and an empty list does replace', async () => {
    const empty = await exportBackup()
    await glass()
    await db.waterGoals.put({ id: '2026-10-20', day: '2026-10-20', ml: 2000, createdAt: stamp, updatedAt: stamp })
    const file = validateBackup(JSON.parse(JSON.stringify(await exportBackup())))
    if (!file.ok) throw new Error(file.message)
    await db.waterLogs.clear()
    await importBackup(file.backup)
    expect((await db.waterLogs.toArray()).map(l => l.ml)).toEqual([250])
    expect((await db.waterGoals.toArray()).map(g => g.ml)).toEqual([2000])

    await importBackup(empty)
    expect([await db.waterLogs.count(), await db.waterGoals.count()]).toEqual([0, 0])
  })
})

describe('backup and runs', () => {
  const RUN = {
    id: 'c1', day: '2026-12-28', name: 'Ronda lunar', intervals: [{ distanceMeters: 400, durationSeconds: 105 }, {}], restSeconds: 90,
    createdAt: '2026-12-28T10:00:00.000Z', updatedAt: '2026-12-28T10:00:00.000Z',
  }
  const notes = async () => (await db.outbox.toArray()).filter((o) => o.table === 'runs').map((o) => [o.key, o.op])

  test('exporting includes them and restoring brings them back; the extra one goes as a deletion', async () => {
    await db.runs.add(RUN)
    const exported = await exportBackup()
    expect(exported.runs).toEqual([RUN])
    const validated = validateBackup(JSON.parse(JSON.stringify(exported)))
    if (!validated.ok) throw new Error(validated.message)
    await meta.set('cloudConnectedAt', '2026-10-22T11:00:00.000Z')
    await db.runs.clear()
    await db.runs.add({ ...RUN, id: 'c2' })

    await importBackup(validated.backup)

    expect((await db.runs.toArray()).map(({ updatedAt: _u, ...row }) => row)).toEqual([(({ updatedAt: _u, ...row }) => row)(RUN)])
    expect((await notes()).sort()).toEqual([['runs:c1', 'put'], ['runs:c2', 'delete']])
  })

  test('a backup that does not bring them does not touch them', async () => {
    const old = await exportBackup()
    delete old.runs
    await db.runs.add(RUN)

    await importBackup(old)

    expect(await db.runs.toArray()).toEqual([RUN])
  })

  test("they count among the phone's data and for the reminder", async () => {
    expect(await countData()).not.toHaveProperty('runs')
    expect(await backupReminderDue(at('2026-12-29T08:00:00.000Z'))).toBe(false)
    await db.runs.add(RUN)
    expect((await countData()).runs).toBe(1)
    expect(await backupReminderDue(at('2026-12-29T08:00:00.000Z'))).toBe(true)
    await markBackupDone(at('2026-12-28T11:00:00.000Z'))
    expect(await backupReminderDue(at('2027-01-10T08:00:00.000Z'))).toBe(false)
  })
})

describe('backup reminder: the profile', () => {
  test.each([
    ['an injury', () => createRepos().profile.addInjury('Codo')],
    ['a weight', () => createRepos().profile.setWeight('2026-10-20', 80)],
  ])('%s added after the last backup asks for it', async (_, add) => {
    freezeAt('2026-10-01T10:00:00.000Z')
    await markBackupDone(new Date())
    freezeAt('2026-10-20T10:00:00.000Z')
    expect(await backupReminderDue(new Date())).toBe(false)
    await add()
    expect(await backupReminderDue(new Date())).toBe(true)
  })
})
