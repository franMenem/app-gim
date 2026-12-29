/** Lecturas que comparten los repositorios y la sincronización. */
import type { GymDb } from '../db'
import type { RoutineDay, RoutineTree, Session } from '../../domain/types'

/** Dos filas pueden quedar con la misma `position` (cambios de dos dispositivos): desempata el `id`. */
export const bySortedPosition = <T extends { position: number; id: string }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

export async function readTree(db: GymDb, routineId: string): Promise<RoutineTree | undefined> {
  const routine = await db.routines.get(routineId)
  if (!routine) return undefined
  const days: RoutineDay[] = bySortedPosition(await db.routineDays.where('routineId').equals(routineId).toArray())
  const items = await db.routineItems.where('dayId').anyOf(days.map(d => d.id)).toArray()
  return { routine, days: days.map(day => ({ ...day, items: bySortedPosition(items.filter(i => i.dayId === day.id)) })) }
}

/** Las sesiones terminadas y con series, la más reciente primero. */
export async function readFinished(db: GymDb, routineId?: string): Promise<Session[]> {
  const withSets = new Set((await db.setLogs.orderBy('sessionId').uniqueKeys()) as string[])
  const finished = (await db.sessions.where('finishedAt').aboveOrEqual('').reverse().toArray()).filter(s => withSets.has(s.id))
  return routineId === undefined ? finished : finished.filter(s => s.routineId === routineId)
}
