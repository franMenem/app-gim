import type { GymDb } from '../db'
import { routineWeek, type RoutineWeek } from '../../domain/schedule'
import { readFinished, readTree } from './read'

/**
 * The week shown for a routine, read from the database: the one that gets written when a session is finished.
 * `undefined` if it does not use weeks or does not exist. Inside a transaction it has to include `routines`,
 * `routineDays`, `routineItems`, `sessions` and `setLogs`.
 */
export async function readRoutineWeek(db: GymDb, routineId: string): Promise<RoutineWeek | undefined> {
  const tree = await readTree(db, routineId)
  if (!tree) return undefined
  return routineWeek(tree, (await readFinished(db, routineId)).length > 0, new Date())
}
