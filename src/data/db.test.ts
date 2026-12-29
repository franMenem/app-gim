import Dexie from 'dexie'
import { beforeEach, describe, expect, test } from 'vitest'
import { GymDb } from './db'
import { CURSOR_KEY, SYNCED_TABLES } from './sync/track'

const NAME = 'actualizacion-a-4'
/** Los esquemas que ya están instalados en los teléfonos: no tocar. */
const V1 = {
  routines: 'id, isActive', routineDays: 'id, routineId', routineItems: 'id, dayId',
  sessions: 'id, finishedAt, dayId', setLogs: 'id, sessionId, [exerciseKey+doneAt]', meta: 'key',
}
const V2 = { outbox: 'key', snapshots: 'id' }
const V3 = { exerciseMaxes: 'id, exerciseKey' }
/** Donde guarda su cursor la versión con RM y sin avisos. */
const V3_CURSOR = 'syncCursor:exerciseMaxes,routineDays,routineItems,routines,sessions,setLogs'
const stamp = { createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z' }
const ROUTINE = { id: 'r1', ...stamp, name: 'R', formatVersion: 1, isActive: true }
const MAX = { id: 'm1', ...stamp, exerciseName: 'Remo', exerciseKey: 'remo', weightKg: 40, source: 'manual', setAt: stamp.createdAt }
const NEW_TABLES = ['reminders', 'reminderLogs']

async function install(version: 1 | 2 | 3): Promise<void> {
  const old = new Dexie(NAME)
  old.version(1).stores(V1)
  if (version > 1) old.version(2).stores(V2)
  if (version > 2) old.version(3).stores(V3)
  await old.open()
  await old.table('routines').add(ROUTINE)
  await old.table('meta').bulkAdd([{ key: version > 2 ? V3_CURSOR : 'syncCursor', value: '57' }, { key: 'serverId', value: 's1' }])
  if (version > 1) await old.table('outbox').add({ key: 'routines:r1', table: 'routines', id: 'r1', op: 'put', updatedAt: stamp.updatedAt, queuedAt: stamp.updatedAt, token: 't' })
  if (version > 2) await old.table('exerciseMaxes').add(MAX)
  old.close()
}

beforeEach(() => Dexie.delete(NAME))

describe('actualización a la versión 4', () => {
  test.each([1, 2, 3] as const)('desde la %i: conserva los datos, suma las tablas y se vuelve a bajar todo', async version => {
    await install(version)
    const db = new GymDb(NAME)
    await db.open()
    try {
      expect(db.verno).toBe(4)
      expect(await db.routines.toArray()).toEqual([ROUTINE])
      expect((await db.outbox.toArray()).map(o => o.key)).toEqual(['routines:r1'])
      expect(await db.exerciseMaxes.toArray()).toEqual(version > 2 ? [MAX] : [])
      // el cursor de una versión sin avisos salteó esas filas: no se usa
      expect(await db.meta.get(CURSOR_KEY)).toBeUndefined()
      expect((await db.meta.get('serverId'))?.value).toBe('s1')
      for (const table of NEW_TABLES) expect(await db.table(table).count()).toBe(0)
      expect(await db.reminderLogs.where('day').equals('2026-12-28').count()).toBe(0)
    } finally {
      db.close()
    }
  })

  test('una base nueva nace completa y sin nada anotado', async () => {
    const db = new GymDb(NAME)
    await db.open()
    try {
      expect(db.verno).toBe(4)
      expect(db.tables.map(t => t.name)).toEqual(expect.arrayContaining([...SYNCED_TABLES, 'meta', 'outbox', 'snapshots']))
      expect(SYNCED_TABLES).toEqual(expect.arrayContaining(NEW_TABLES))
      expect(await db.meta.count()).toBe(0)
      expect(await db.outbox.count()).toBe(0)
    } finally {
      db.close()
    }
  })
})
