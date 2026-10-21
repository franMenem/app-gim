import Dexie, { type Table } from 'dexie'
import type { Routine, RoutineDay, RoutineItem, Session, SetLog } from '../domain/types'

export type MetaRow = { key: string; value: string }

/**
 * Base local de la app. Esquema de la sección 7 del spec.
 * Nota: IndexedDB no admite booleanos ni `undefined` como claves de índice, así que los registros con
 * `isActive` o con `finishedAt` vacío no entran en esos índices; las consultas por "activa" o "abierta"
 * se resuelven filtrando (hay pocas filas).
 */
export class GymDb extends Dexie {
  routines!: Table<Routine, string>
  routineDays!: Table<RoutineDay, string>
  routineItems!: Table<RoutineItem, string>
  sessions!: Table<Session, string>
  setLogs!: Table<SetLog, string>
  meta!: Table<MetaRow, string>

  constructor(name = 'app-gimnasio') {
    super(name)
    this.version(1).stores({
      routines: 'id, isActive',
      routineDays: 'id, routineId',
      routineItems: 'id, dayId',
      sessions: 'id, finishedAt, dayId',
      setLogs: 'id, sessionId, [exerciseKey+doneAt]',
      meta: 'key',
    })
  }
}

export const db = new GymDb()
