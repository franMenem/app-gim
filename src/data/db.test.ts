import Dexie from 'dexie'
import { beforeEach, describe, expect, test } from 'vitest'
import { GymDb } from './db'
import { syncNow } from './sync/engine'
import { createFakeServer } from './sync/fakeServer'
import { clearDevice, connect, createDevice } from './sync/testDevices'
import { CURSOR_KEY, SYNCED_TABLES } from './sync/track'

const NAME = 'actualizacion'
/** The schemas already installed on the phones: do not touch. */
const V1 = {
  routines: 'id, isActive', routineDays: 'id, routineId', routineItems: 'id, dayId',
  sessions: 'id, finishedAt, dayId', setLogs: 'id, sessionId, [exerciseKey+doneAt]', meta: 'key',
}
const V2 = { outbox: 'key', snapshots: 'id' }
const V3 = { exerciseMaxes: 'id, exerciseKey' }
const V4 = { reminders: 'id', reminderLogs: 'id, day' }
const V5 = { foodEntries: 'id, day', customFoods: 'id', calorieGoals: 'id' }
const V6 = { exerciseAliases: 'id' }
const V10 = { dietDays: 'id', dietNotes: 'id', foodMarks: 'id, day' }
/** Where each version kept its cursor. */
const CURSORS = {
  1: 'syncCursor',
  2: 'syncCursor',
  3: 'syncCursor:exerciseMaxes,routineDays,routineItems,routines,sessions,setLogs',
  4: 'syncCursor:exerciseMaxes,reminderLogs,reminders,routineDays,routineItems,routines,sessions,setLogs',
  5: 'syncCursor:calorieGoals,customFoods,exerciseMaxes,foodEntries,reminderLogs,reminders,routineDays,routineItems,routines,sessions,setLogs',
  6: 'syncCursor:calorieGoals,customFoods,exerciseAliases,exerciseMaxes,foodEntries,reminderLogs,reminders,routineDays,routineItems,routines,sessions,setLogs',
}
type Version = keyof typeof CURSORS

const stamp = { createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z' }
const LAST = '2026-10-03T10:00:00.000Z'
const ROUTINE = { id: 'r1', ...stamp, name: 'R', formatVersion: 1, isActive: true }
const SESSION = { id: 's1', ...stamp, routineId: 'r1', dayId: 'd1', startedAt: stamp.createdAt, overrides: { swaps: {}, joins: [] } }
const SET = { id: 's1:i1:1', ...stamp, sessionId: 's1', itemId: 'i1', exerciseName: 'Remo', exerciseKey: 'remo', setNumber: 1, weightKg: 35, reps: 8, doneAt: stamp.createdAt }
const MAX = { id: 'm1', ...stamp, exerciseName: 'Remo', exerciseKey: 'remo', weightKg: 40, source: 'manual', setAt: stamp.createdAt }
const REMINDER = { id: 'a1', ...stamp, name: 'Creatina', timeOfDay: '09:00', days: [1, 3], isActive: true }
const TAKEN = { id: 'a1:2026-10-01', ...stamp, reminderId: 'a1', name: 'Creatina', day: '2026-10-01', takenAt: stamp.createdAt }
const FOOD = { id: 'f1', ...stamp, day: '2026-10-01', meal: 'lunch', foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g' }
const ALIAS = { id: 'sentadila', ...stamp, fromName: 'Sentadila', toName: 'Sentadilla', renamedAt: stamp.createdAt }
const COPY = { id: 'copia', createdAt: stamp.createdAt, json: '{}' }

/** The rows of each table, with the version that added it. */
const ROWS: Array<[table: string, since: Version, row: { id: string; updatedAt: string }]> = [
  ['routines', 1, ROUTINE], ['sessions', 1, SESSION], ['setLogs', 1, SET],
  ['exerciseMaxes', 3, MAX], ['reminders', 4, REMINDER], ['reminderLogs', 4, TAKEN], ['foodEntries', 5, FOOD], ['exerciseAliases', 6, ALIAS],
]
const rowsAt = (version: Version) => ROWS.filter(([, since]) => since <= version)

const note = (table: string, id: string, op: 'put' | 'delete', extra: object = {}) =>
  ({ key: `${table}:${id}`, table, id, op, updatedAt: stamp.updatedAt, queuedAt: stamp.updatedAt, token: `t-${table}-${id}`, ...extra })
/** Everything not uploaded, plus one deletion in each table and one that the server rejected. */
const notesAt = (version: Version) => [
  ...rowsAt(version).flatMap(([table, , { id }]) => [note(table, id, 'put'), note(table, 'borrada', 'delete')]),
  note('routineItems', 'i9', 'put', { blocked: 'dato inválido' }),
]
const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : 1)

/** A phone left on that version, with data and (from 2 on) changes not uploaded. */
async function install(version: Version): Promise<void> {
  const old = new Dexie(NAME)
  old.version(1).stores(V1)
  if (version > 1) old.version(2).stores(V2)
  if (version > 2) old.version(3).stores(V3)
  if (version > 3) old.version(4).stores(V4)
  if (version > 4) old.version(5).stores(V5)
  if (version > 5) old.version(6).stores(V6)
  await old.open()
  for (const [table, , row] of rowsAt(version)) await old.table(table).add(row)
  await old.table('meta').bulkAdd([
    { key: CURSORS[version], value: '57' }, { key: 'serverId', value: 'srv' }, { key: 'cloudConnectedAt', value: stamp.createdAt },
    { key: 'lastStamp', value: LAST },
  ])
  if (version > 1) {
    await old.table('outbox').bulkAdd(notesAt(version))
    await old.table('snapshots').add(COPY)
  }
  old.close()
}

const MARK = { id: 'k1', ...stamp, day: '2026-10-01', meal: 'lunch', name: 'Fruta', itemId: 'x' }

/** The version released before runs. Returns the connection, already closed. */
async function installTen(): Promise<Dexie> {
  await install(6)
  const old = new Dexie(NAME)
  old.version(1).stores(V1)
  old.version(2).stores(V2)
  old.version(3).stores(V3)
  old.version(4).stores(V4)
  old.version(5).stores(V5)
  old.version(6).stores(V6)
  old.version(10).stores(V10)
  await old.open()
  await old.table('outbox').clear()
  await old.table('foodMarks').add(MARK)
  await old.table('outbox').add(note('foodMarks', MARK.id, 'put'))
  old.close()
  return old
}

beforeEach(() => Dexie.delete(NAME))

describe('actualización a la versión 12', () => {
  test.each([1, 2, 3, 4, 5, 6] as const)('desde la %i: conserva los datos y lo pendiente, suma las tablas y se vuelve a bajar todo', async version => {
    await install(version)
    const db = new GymDb(NAME)
    await db.open()
    try {
      expect(db.verno).toBe(12)
      const there = new Map(rowsAt(version).map(([table, , row]) => [table, [row]]))
      for (const table of SYNCED_TABLES) expect(await db.table(table).toArray(), table).toEqual(there.get(table) ?? [])
      // version 1 did not record changes: going through 2 records what was there. The others keep theirs as is
      const notes = (await db.outbox.toArray()).sort(byKey)
      if (version === 1) expect(notes.map(o => [o.key, o.op])).toEqual([['routines:r1', 'put'], ['sessions:s1', 'put'], ['setLogs:s1:i1:1', 'put']])
      else expect(notes).toEqual(notesAt(version).sort(byKey))
      expect(await db.snapshots.toArray()).toEqual(version === 1 ? [] : [COPY])
      // the cursor of a version with fewer tables skipped rows: it is not used
      expect(await db.meta.get(CURSOR_KEY)).toBeUndefined()
      expect((await db.meta.get('serverId'))?.value).toBe('srv')
      expect((await db.meta.get('cloudConnectedAt'))?.value).toBe(stamp.createdAt)
      if (version > 1) expect((await db.meta.get('lastStamp'))?.value).toBe(LAST)
      // the new indexes work
      expect(await db.exerciseMaxes.where('exerciseKey').equals('remo').count()).toBe(version > 2 ? 1 : 0)
      expect(await db.reminderLogs.where('day').equals('2026-10-01').count()).toBe(version > 3 ? 1 : 0)
      expect(await db.foodEntries.where('day').equals('2026-10-01').count()).toBe(version > 4 ? 1 : 0)
      expect(await db.exerciseAliases.count()).toBe(version > 5 ? 1 : 0)
      expect([await db.injuries.count(), await db.bodyWeights.count(), await db.bodyweightExercises.count()]).toEqual([0, 0, 0])
      expect(await db.waterLogs.where('day').equals('2026-10-01').count()).toBe(0)
      expect(await db.waterGoals.count()).toBe(0)
      expect(await db.stockEvents.where('reminderId').equals('a1').count()).toBe(0)
      expect(await db.foodMarks.where('day').equals('2026-10-01').count()).toBe(0)
      expect(await db.runs.where('day').equals('2026-10-01').count()).toBe(0)
    } finally {
      db.close()
    }
  })

  test.each([2, 3, 4, 5, 6] as const)('desde la %i: la primera sincronización sube lo pendiente y baja lo que la versión anterior salteó', async version => {
    await install(version)
    const server = createFakeServer()
    const other = createDevice(`${NAME}-otro`, server)
    const mine = createDevice(NAME, server)
    try {
      await clearDevice(other)
      await connect(other)
      const max = await other.maxes.add({ exerciseName: 'Sentadilla', weightKg: 80, source: 'manual' })
      const reminder = await other.reminders.create({ name: 'Zinc', timeOfDay: '10:00', days: [2] })
      const entry = await other.food.addEntry({ foodId: 'arroz', name: 'Arroz', grams: 100, kcalPer100: 130, measure: 'g', day: '2026-12-28', meal: 'lunch' })
      expect(await syncNow(other.db, other.api)).toBe('ok')
      await mine.db.meta.put({ key: 'serverId', value: server.id })
      await mine.db.meta.put({ key: CURSORS[version], value: String(Math.max(...[...server.rows.values()].map(s => s.rev))) })

      expect(await syncNow(mine.db, mine.api)).toBe('ok')

      for (const [table, , row] of rowsAt(version)) {
        expect(server.rows.get(`${table}:${row.id}`)?.row, table).toEqual(row)
        expect(await mine.db.table(table).get(row.id), table).toEqual(row)
      }
      expect(await mine.db.exerciseMaxes.get(max.id)).toEqual(max)
      expect(await mine.db.reminders.get(reminder.id)).toEqual(reminder)
      expect(await mine.db.foodEntries.get(entry.id)).toEqual(entry)
      // only what the server had rejected remains
      expect((await mine.db.outbox.toArray()).map(o => o.key)).toEqual(['routineItems:i9'])
    } finally {
      mine.db.close()
      other.db.close()
    }
  })

  test('una app anterior abierta mientras sube la versión sigue leyendo y escribiendo', async () => {
    const old = new Dexie(NAME)
    old.version(1).stores(V1)
    for (const [index, stores] of [V2, V3, V4, V5, V6].entries()) old.version(index + 2).stores(stores)
    await old.open()
    await old.table('reminders').add({ id: 'a1', ...stamp, name: 'Zinc', timeOfDay: '09:00', days: [1], isActive: true })
    const db = new GymDb(NAME)
    await db.open()
    expect(await db.reminderPlans.count()).toBe(0)
    expect(await old.table('reminders').count()).toBe(1)
    await old.table('reminders').update('a1', { name: 'Magnesio' })
    expect((await db.reminders.get('a1'))?.name).toBe('Magnesio')
    old.close()
    db.close()
  })

  test('desde la 10: conserva lo que había y suma las carreras', async () => {
    await installTen()
    const db = new GymDb(NAME)
    await db.open()
    try {
      expect(db.verno).toBe(12)
      expect(await db.foodMarks.toArray()).toEqual([MARK])
      expect(await db.routines.toArray()).toEqual([ROUTINE])
      expect((await db.outbox.toArray()).map(o => o.key)).toEqual(['foodMarks:k1'])
      expect(await db.runs.where('day').equals('2026-10-01').count()).toBe(0)
    } finally {
      db.close()
    }
  })

  test('desde la 11: suma los análisis sin tocar lo que había', async () => {
    const old = await installTen()
    old.version(11).stores({ runs: 'id, day' })
    await old.open()
    const run = { id: 'c', ...stamp, day: '2026-10-01', name: 'Ronda lunar', distanceMeters: 1000 }
    await old.table('runs').add(run)
    old.close()
    const db = new GymDb(NAME)
    await db.open()
    try {
      expect(db.verno).toBe(12)
      expect(await db.runs.toArray()).toEqual([run])
      expect((await db.outbox.toArray()).map(o => o.key)).toEqual(['foodMarks:k1'])
      expect(await db.labReports.where('day').equals('2026-10-01').count()).toBe(0)
    } finally {
      db.close()
    }
  })

  test('una página vieja que quedó abierta sigue leyendo y escribiendo con la base ya en 12', async () => {
    const old = await installTen()
    await old.open()
    const db = new GymDb(NAME)
    try {
      await db.open()
      await old.table('routines').put({ ...ROUTINE, name: 'Desde la vieja' })
      expect(await old.table('routines').get('r1')).toMatchObject({ name: 'Desde la vieja' })
      expect(await db.routines.get('r1')).toMatchObject({ name: 'Desde la vieja' })
      await db.runs.add({ id: 'c', ...stamp, day: '2026-10-01', name: 'Ronda lunar', distanceMeters: 1000 })
      expect(await db.runs.count()).toBe(1)
    } finally {
      old.close()
      db.close()
    }
  })

  test('una base nueva nace completa y sin nada anotado', async () => {
    const db = new GymDb(NAME)
    await db.open()
    try {
      expect(db.verno).toBe(12)
      expect(db.tables.map(t => t.name)).toEqual(expect.arrayContaining([...SYNCED_TABLES, 'meta', 'outbox', 'snapshots']))
      expect(SYNCED_TABLES).toHaveLength(24)
      expect(await db.meta.count()).toBe(0)
      expect(await db.outbox.count()).toBe(0)
    } finally {
      db.close()
    }
  })
})

describe('la app publicada, que declara hasta la versión 5, sobre una base ya en la 8', () => {
  test('abre, lee y escribe sin tocar lo nuevo', async () => {
    const upgraded = new GymDb(NAME)
    await upgraded.open()
    const water = { id: 'w1', ...stamp, day: '2026-10-01', ml: 250 }
    await upgraded.waterLogs.add(water)
    upgraded.close()

    const old = new Dexie(NAME)
    old.version(1).stores(V1)
    old.version(2).stores(V2)
    old.version(3).stores(V3)
    old.version(4).stores(V4)
    old.version(5).stores(V5)
    try {
      await old.open()
      await old.table('foodEntries').add(FOOD)
      expect(await old.table('foodEntries').toArray()).toEqual([FOOD])
    } finally {
      old.close()
    }

    const again = new GymDb(NAME)
    await again.open()
    try {
      expect(await again.waterLogs.toArray()).toEqual([water])
      expect(await again.foodEntries.toArray()).toEqual([FOOD])
    } finally {
      again.close()
    }
  })
})
