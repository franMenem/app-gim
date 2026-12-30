/** Dos dispositivos de prueba, cada uno con su base, contra el mismo servidor falso. */
import { GymDb } from '../db'
import { createAliasRepo } from '../dexie/aliases'
import { createDietRepo } from '../dexie/diet'
import { createFoodRepo } from '../dexie/food'
import { createLabRepo } from '../dexie/labs'
import { createMaxRepo } from '../dexie/maxes'
import { createMetaRepo } from '../dexie/meta'
import { createProfileRepo } from '../dexie/profile'
import { createReminderRepo } from '../dexie/reminders'
import { createRoutineRepo } from '../dexie/routines'
import { createRunRepo } from '../dexie/runs'
import { createSessionRepo } from '../dexie/sessions'
import { createWaterRepo } from '../dexie/water'
import { sampleDraft } from '../testFixtures'
import type { SetLog } from '../../domain/types'
import { markConnected } from './cloud'
import { syncNow } from './engine'
import type { FakeServer } from './fakeServer'
import { CLOUD_META_KEYS, SYNCED_TABLES, type SyncedTable } from './track'

export function createDevice(name: string, server: FakeServer) {
  const db = new GymDb(name)
  return {
    db,
    api: server.api(),
    aliases: createAliasRepo(db),
    routines: createRoutineRepo(db),
    sessions: createSessionRepo(db),
    maxes: createMaxRepo(db),
    reminders: createReminderRepo(db),
    food: createFoodRepo(db),
    water: createWaterRepo(db),
    diet: createDietRepo(db),
    runs: createRunRepo(db),
    meta: createMetaRepo(db),
    profile: createProfileRepo(db),
    labs: createLabRepo(db),
  }
}
export type Device = ReturnType<typeof createDevice>

/** Entra a la cuenta y corre la primera sincronización (cómo sale se ve en el estado). */
export async function connect(device: Device): Promise<void> {
  device.api.access = true
  await markConnected(device.db)
  await syncNow(device.db, device.api).catch(() => undefined)
}

/**
 * Deja de sincronizar sin borrar datos ni pendientes. `lastStamp` se queda, porque las fechas siguientes tienen que
 * seguir por encima, y `serverId` también: si al volver la base del servidor es otra, hay que subir todo.
 */
export async function disconnect(device: Device): Promise<void> {
  await device.db.meta.bulkDelete(CLOUD_META_KEYS.filter(key => key !== 'lastStamp' && !key.startsWith('serverId')))
  device.api.access = false
}

/** Vacía las tablas sin cerrar la base. */
export async function clearDevice(device: Device): Promise<void> {
  await device.db.open()
  await Promise.all(device.db.tables.map(table => table.clear()))
}

type AnyRow = { id: string; updatedAt: string } & Record<string, unknown>

const sorted = (row: object) => Object.fromEntries(Object.entries(row).sort(([a], [b]) => (a < b ? -1 : 1)))
export const normalized = (rows: object[]) =>
  (rows as AnyRow[]).map(sorted).sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))

/** Las tablas que se sincronizan, en un orden estable para poder compararlas. */
export async function snapshot(device: Device): Promise<Record<SyncedTable, object[]>> {
  const entries = await Promise.all(SYNCED_TABLES.map(async t => [t, normalized(await device.db.table(t).toArray())] as const))
  return Object.fromEntries(entries) as Record<SyncedTable, object[]>
}

/** Una rutina activa con una sesión abierta en `device`. */
export async function startWorkout(device: Device, name = 'Rutina') {
  const routine = await device.routines.importDraft(sampleDraft(), name)
  const tree = (await device.routines.getTree(routine.id))!
  const session = await device.sessions.start(routine.id, tree.days[0].id)
  return { routine, tree, session }
}

export function tick(device: Device, sessionId: string, itemId: string, setNumber: number, values: Partial<SetLog> = {}): Promise<SetLog> {
  return device.sessions.logSet({
    sessionId, itemId, exerciseName: 'Back Squat', setNumber, reps: 5, doneAt: new Date().toISOString(), ...values,
  })
}
